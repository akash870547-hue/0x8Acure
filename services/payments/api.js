import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { getPrisma } from "../../lib/prisma.js";
import { razorpay, authenticatedUser, linkUser, requireState, supabaseAdmin } from "./razorpay.js";
import { providerId, capture, processEvent, assetPlan, syncPlans } from "./ledger.js";
import { purchase, reportRoutes } from "./reports.js";

const demo = () => process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_UNLOCK === "true";
const signature = z.string().regex(/^[a-f0-9]{64}$/i);
const callback = z.object({ razorpay_payment_id: providerId, razorpay_signature: signature });
function wrap(action) {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await action(req, res);
    } catch (error) {
      if (error instanceof z.ZodError)
        return res.status(400).json({ error: "Invalid payment or report details." });
      if (error.httpStatus) return res.status(error.httpStatus).json({ error: error.message });
      console.error("Billing request failed", req.path, error.code || error.name);
      res.status(503).json({ error: "Billing unavailable. Try again or check your purchases." });
    }
  };
}
async function legacyPlan(uid) {
  const { data, error } = await supabaseAdmin()
    .from("subscriptions")
    .select("status,plan_tier")
    .eq("user_id", uid)
    .maybeSingle();
  if (error) throw error;
  return data?.status === "active" ? data.plan_tier : null;
}
export function billingApi({
  legacy = legacyPlan,
  db = getPrisma,
  authenticate = authenticatedUser,
  gateway = razorpay(),
  sync = syncPlans,
} = {}) {
  const router = Router();
  const handle = (action) =>
    wrap(async (req, res) => {
      const identity = await authenticate(req);
      const user = await linkUser(db(), identity);
      await action(req, res, user);
    });
  router.get(
    "/billing/products",
    wrap(async (req, res) => {
      const products = await db().productSku.findMany({ where: { active: true }, orderBy: { code: "asc" } });
      res.json({ products, demo: demo() });
    }),
  );
  router.post(
    ["/payments/razorpay/webhook", "/asset-monitor/razorpay/webhook"],
    wrap(async (req, res) => {
      gateway.webhook(req.rawBody, req.get("x-razorpay-signature"));
      const eventId = req.get("x-razorpay-event-id");
      const id =
        "hook:" +
        (eventId ? providerId.parse(eventId) : createHash("sha256").update(req.rawBody).digest("hex"));
      const event = JSON.parse(req.rawBody.toString("utf8"));
      await processEvent(db(), gateway, event, id);
      if (event.event.startsWith("subscription.") || event.event.includes("refund")) await sync(db());
      res.json({ ok: true });
    }),
  );
  router.use(
    ["/billing", "/create-order", "/verify-payment", "/asset-monitor/subscriptions"],
    rateLimit({ windowMs: 60000, limit: 60, legacyHeaders: false, standardHeaders: "draft-8" }),
  );
  router.post(
    ["/create-order", "/billing/demo"],
    handle(async (req, res, user) => {
      const simulation = req.path === "/billing/demo";
      if (simulation) requireState(demo(), 403, "Demo checkout is disabled.");
      else gateway.ready();
      const { service_type: sku, scope, input } = purchase.parse(req.body);
      const product = await db().productSku.findFirst({ where: { code: sku, active: true, monthly: false } });
      requireState(product, 404, "Product not available.");
      const remote = simulation
        ? { id: "demo_" + randomUUID() }
        : await gateway.createOrder(product, user.supabaseUserId);
      const orderId = providerId.parse(remote.id);
      const { amount, currency, name } = product;
      await db().order.create({
        data: {
          userId: user.id,
          sku,
          scope,
          input,
          amount,
          currency,
          providerOrderId: orderId,
          provider: simulation ? "demo" : gateway.name,
        },
      });
      if (simulation) {
        const id = "demo_" + randomUUID();
        await capture(
          db(),
          {
            order_id: orderId,
            id,
            status: "captured",
            amount,
            currency,
            created_at: Math.floor(Date.now() / 1000),
          },
          id,
          null,
          user.id,
        );
        return res.json({ ok: true });
      }
      res.status(201).json({ orderId, amount, currency, name, keyId: gateway.keyId });
    }),
  );
  router.post(
    "/verify-payment",
    handle(async (req, res, user) => {
      const {
        razorpay_order_id: id,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig,
      } = callback.extend({ razorpay_order_id: providerId }).strict().parse(req.body);
      gateway.verify(id, paymentId, sig, false);
      const order = await db().order.findFirst({
        where: { providerOrderId: id, userId: user.id, subscriptionId: null, provider: gateway.name },
      });
      requireState(order, 404, "Order unavailable.");
      const payment = await gateway.payment(paymentId);
      requireState(payment.id === paymentId && payment.order_id === id, 409, "Payment mismatch.");
      await capture(db(), payment, "checkout:" + paymentId, null, user.id);
      const paid = await db().order.findFirst({ where: { id: order.id, status: "paid", paymentId } });
      requireState(paid, 409, "Payment not confirmed.");
      res.json({ ok: true, status: "paid", service_type: order.sku });
    }),
  );
  router.post(
    "/asset-monitor/subscriptions",
    handle(async (req, res, user) => {
      gateway.ready();
      const sku = "assetpulse_pro";
      const product = await db().productSku.findFirst({ where: { code: sku, monthly: true, active: true } });
      requireState(product, 404, "AssetPulse Pro unavailable.");
      const existing = await db().subscription.findFirst({
        where: {
          userId: user.id,
          sku,
          status: { in: ["created", "authenticated", "active", "pending", "halted", "paused"] },
        },
      });
      requireState(!existing || existing.status === "created", 409, "A subscription already exists.");
      if (!existing) {
        const prior = await assetPlan(db(), user.supabaseUserId);
        requireState(
          prior?.plan_tier !== "pro" &&
            (prior || !["agency", "pro"].includes(await legacy(user.supabaseUserId))),
          409,
          "Existing access is still active.",
        );
      }
      const sub =
        existing ||
        (await db().subscription.create({
          data: {
            userId: user.id,
            sku,
            status: "created",
            providerId: providerId.parse((await gateway.createSubscription(product, user.supabaseUserId)).id),
          },
        }));
      res.json({ subscriptionId: sub.providerId, keyId: gateway.keyId });
    }),
  );
  router.post(
    "/asset-monitor/subscriptions/verify",
    handle(async (req, res, user) => {
      const {
        razorpay_subscription_id: id,
        razorpay_payment_id: paymentId,
        razorpay_signature: sig,
      } = callback.extend({ razorpay_subscription_id: providerId }).parse(req.body);
      gateway.verify(id, paymentId, sig, true);
      requireState(
        await db().subscription.findFirst({ where: { providerId: id, userId: user.id } }),
        404,
        "Subscription unavailable.",
      );
      res.json({ ok: true, subscription: await assetPlan(db(), user.supabaseUserId) });
    }),
  );
  reportRoutes(router, db, handle);
  return router;
}
export function startBillingSync() {
  if (!process.env.DATABASE_URL || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)
    return;
  const run = () => syncPlans(getPrisma()).catch(() => console.error("Subscription sync pending. Retrying."));
  run();
  setInterval(run, 60000).unref();
}
