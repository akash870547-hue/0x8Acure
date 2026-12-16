import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

export function requireState(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), { httpStatus: status });
}
export function supabaseAdmin() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  requireState(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY, 503, "Sign-in is unavailable.");
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function authenticatedUser(req) {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  requireState(token, 401, "Sign in to continue.");
  const { data, error } = await supabaseAdmin().auth.getUser(token);
  requireState(!error && data.user?.id && data.user.email_confirmed_at, 401, "Verify your Supabase account.");
  return data.user;
}
export async function linkUser(db, identity) {
  const id = z.string().uuid().parse(identity.id);
  const email = z.string().email().parse(identity.email).toLowerCase();
  const linked = await db.user.findUnique({ where: { supabaseUserId: id } });
  if (linked) return linked;
  const existing = await db.user.findMany({
    where: { OR: [{ id }, { email: { equals: email, mode: "insensitive" } }] },
  });
  requireState(
    existing.every((row) => row.id === id && row.email.toLowerCase() === email && !row.supabaseUserId),
    409,
    "Account link requires review.",
  );
  return db.user.upsert({
    where: { id },
    create: { id, supabaseUserId: id, email, username: "buyer-" + id },
    update: { supabaseUserId: id },
  });
}
function validSignature(body, signature, key) {
  if (!key || !body || !/^[a-f0-9]{64}$/i.test(signature || "")) return false;
  return timingSafeEqual(createHmac("sha256", key).update(body).digest(), Buffer.from(signature, "hex"));
}
/** @typedef {ReturnType<typeof razorpay>} PaymentProvider */
export function razorpay(config = process.env) {
  const {
    RAZORPAY_KEY_ID: keyId,
    RAZORPAY_KEY_SECRET: key,
    RAZORPAY_WEBHOOK_SECRET: webhook,
    RAZORPAY_PRO_PLAN_ID: planId,
  } = config;
  const ready = () => requireState(keyId && key && webhook, 503, "Razorpay is not configured.");
  async function call(path, body) {
    ready();
    const response = await fetch("https://api.razorpay.com/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Basic " + Buffer.from(keyId + ":" + key).toString("base64"),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    requireState(response.ok, 502, "Razorpay request failed. Try again later.");
    return response.json();
  }
  return {
    name: "razorpay",
    keyId,
    planId,
    ready,
    webhook(raw, signature) {
      ready();
      requireState(
        Buffer.isBuffer(raw) && validSignature(raw, signature, webhook),
        401,
        "Invalid webhook signature.",
      );
    },
    verify(id, payment, signature, monthly) {
      ready();
      requireState(
        validSignature(monthly ? payment + "|" + id : id + "|" + payment, signature, key),
        400,
        "Invalid checkout signature.",
      );
    },
    payment: (id) => call("payments/" + encodeURIComponent(id)),
    invoices: (id) => call("invoices?subscription_id=" + encodeURIComponent(id) + "&count=100"),
    subscription: (id) => call("subscriptions/" + encodeURIComponent(id)),
    createOrder: (product, user) =>
      call("orders", {
        amount: product.amount,
        currency: product.currency,
        receipt: randomUUID(),
        notes: { user_id: user, service_type: product.code },
      }),
    async createSubscription(product, user) {
      requireState(planId, 503, "AssetPulse plan missing.");
      const plan = await call("plans/" + encodeURIComponent(planId));
      requireState(
        plan.period === "monthly" &&
          plan.interval === 1 &&
          plan.item.amount === product.amount &&
          plan.item.currency === product.currency,
        409,
        "AssetPulse price or billing interval mismatch.",
      );
      return call("subscriptions", {
        plan_id: planId,
        total_count: 120,
        quantity: 1,
        customer_notify: 1,
        notes: { assetpulse_user_id: user, plan_tier: "pro" },
      });
    },
  };
}
