import { z } from "zod";
import { requireState, supabaseAdmin } from "./razorpay.js";

export const day = 86400000;
export const active = (now = new Date()) => ({
  startsAt: { lte: now },
  expiresAt: { gt: now },
  revokedAt: null,
});
export const providerId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const paymentSchema = z.object({
  id: providerId,
  order_id: providerId.nullish(),
  amount: z.number().int().positive(),
  currency: z.literal("INR"),
  status: z.string(),
  created_at: z.number().int().positive(),
  amount_refunded: z.number().int().nonnegative().optional(),
});
const period = z.object({
  id: providerId,
  plan_id: providerId,
  current_start: z.number().int().positive(),
  current_end: z.number().int().positive(),
  status: z.string(),
});
const ended = ["cancelled", "expired", "completed"];
const date = (seconds) => new Date(seconds * 1000);

// Serialize callbacks, webhooks and refunds for the same payment across processes.
async function once(db, event, apply) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${event.paymentId || event.id},0))`;
    if (await tx.paymentEvent.findUnique({ where: { id: event.id } })) return;
    const status = await apply(tx);
    await tx.paymentEvent.create({ data: { ...event, status } });
  });
}
async function dirty(tx, id) {
  if (id) await tx.subscription.update({ where: { id }, data: { syncedAt: null } });
}
export async function capture(db, raw, eventId, subscription = null, owner = null) {
  const payment = paymentSchema.parse(raw);
  requireState(
    payment.status === "captured" && (subscription || payment.order_id),
    409,
    "Waiting for a captured payment.",
  );
  await once(db, { id: eventId, kind: "captured", paymentId: payment.id }, async (tx) => {
    let order;
    if (subscription) {
      const cycle = period.parse(subscription);
      const sub = await tx.subscription.findUnique({
        where: { providerId: cycle.id },
        include: { product: true },
      });
      requireState(sub && cycle.current_end > cycle.current_start, 409, "Unmatched subscription period.");
      const end = date(cycle.current_end);
      order = await tx.order.upsert({
        where: { paymentId: payment.id },
        update: {},
        create: {
          userId: sub.userId,
          subscriptionId: sub.id,
          providerOrderId: payment.order_id ?? null,
          paymentId: payment.id,
          sku: sub.sku,
          scope: sub.providerId,
          amount: sub.product.amount,
          currency: sub.product.currency,
        },
      });
      requireState(order.subscriptionId === sub.id, 409, "Subscription mismatch.");
      await tx.subscription.updateMany({
        where: { id: sub.id, OR: [{ periodEnd: null }, { periodEnd: { lt: end } }] },
        data: { periodEnd: end, syncedAt: null },
      });
      await tx.subscription.updateMany({
        where: { id: sub.id, status: { notIn: ended } },
        data: { status: "active", syncedAt: null },
      });
    } else {
      order = await tx.order.findUnique({ where: { providerOrderId: payment.order_id } });
      // Razorpay also sends generic capture notifications for subscription charges.
      if (!order && !owner) return "unmatched";
      requireState(
        order && !order.subscriptionId && (!owner || order.userId === owner),
        409,
        "Order mismatch.",
      );
    }
    requireState(
      order.providerOrderId === (payment.order_id ?? null) &&
        order.amount === payment.amount &&
        order.currency === payment.currency &&
        (!order.paymentId || order.paymentId === payment.id),
      409,
      "Payment does not match this order.",
    );
    if (order.status === "refunded") return;
    const refunded =
      payment.amount_refunded >= payment.amount ||
      (await tx.paymentEvent.findFirst({ where: { paymentId: payment.id, kind: "full_refund" } }));
    if (refunded) {
      await revoke(tx, order, payment.id);
      return;
    }
    if (order.status === "paid") return;
    const paidAt = date(payment.created_at);
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: "created" },
      data: { status: "paid", paymentId: payment.id, paidAt },
    });
    requireState(updated.count === 1, 409, "Order already settled.");
    await tx.userEntitlement.create({
      data: {
        orderId: order.id,
        startsAt: subscription ? date(subscription.current_start) : paidAt,
        expiresAt: subscription ? date(subscription.current_end) : new Date(+paidAt + 90 * day),
        ...(order.input ? { artifact: { create: { payload: order.input } } } : {}),
      },
    });
  });
}
async function revoke(tx, order, paymentId) {
  await tx.order.update({ where: { id: order.id }, data: { status: "refunded", paymentId } });
  await tx.userEntitlement.updateMany({
    where: { orderId: order.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await dirty(tx, order.subscriptionId);
}
export async function processEvent(db, gateway, event, id) {
  const { payload, event: kind } = event;
  const payment = payload?.payment?.entity,
    sub = payload?.subscription?.entity;
  if (kind === "payment.captured" || kind === "order.paid") {
    // Subscription charges are granted only by subscription.charged.
    if (
      payment?.order_id &&
      (await db.order.findFirst({ where: { providerOrderId: payment.order_id, subscriptionId: null } }))
    )
      await capture(db, payment, id);
  } else if (kind === "subscription.charged") {
    requireState(gateway.planId && sub?.plan_id === gateway.planId, 409, "Unexpected subscription plan.");
    await capture(db, payment, id, sub);
  } else if (["subscription.cancelled", "subscription.expired", "subscription.completed"].includes(kind)) {
    const providerIdValue = providerId.parse(sub?.id);
    await once(db, { id, kind }, async (tx) => {
      await tx.subscription.update({
        where: { providerId: providerIdValue },
        data: { status: kind.split(".")[1], syncedAt: null },
      });
    });
  } else if (kind === "refund.processed" || kind === "payment.refunded") {
    const refund = payload?.refund?.entity;
    const paymentId = providerId.parse(refund?.payment_id || payment?.id);
    const known = await db.order.findUnique({ where: { paymentId } });
    const confirmed = kind === "refund.processed" && known && refund?.amount === known.amount;
    const current = confirmed
      ? { id: paymentId, status: "refunded" }
      : paymentSchema.parse(await gateway.payment(paymentId));
    requireState(current.id === paymentId, 409, "Refund mismatch.");
    const full =
      current.status === "refunded" ||
      current.amount_refunded === current.amount ||
      refund?.amount === current.amount;
    await once(db, { id, kind: full ? "full_refund" : "partial_refund", paymentId }, async (tx) => {
      if (!full) return "manual_review";
      const order = await tx.order.findUnique({ where: { paymentId } });
      if (order) await revoke(tx, order, paymentId);
      // Keep a tombstone even when the refund arrived before the capture.
    });
  }
}
export async function assetPlan(db, uid) {
  const user = await db.user.findUnique({ where: { supabaseUserId: uid }, select: { id: true } });
  if (!user) return null;
  const subscription = await db.subscription.findFirst({
    where: { userId: user.id, status: { not: "created" } },
    orderBy: { updatedAt: "desc" },
  });
  if (!subscription) return null;
  const access = await db.userEntitlement.findFirst({
    where: { ...active(), order: { userId: user.id, sku: "assetpulse_pro", status: "paid" } },
    include: { order: { include: { subscription: true } } },
  });
  return {
    plan_tier: access ? "pro" : "free",
    max_domains: access ? 15 : 2,
    status: access ? "active" : "cancelled",
    razorpay_subscription_id: access?.order.subscription?.providerId || subscription.providerId,
  };
}
// Dirty records remain retryable until the Supabase projection is acknowledged.
export async function syncPlans(db, client = supabaseAdmin()) {
  let failed = false;
  const pending = await db.subscription.findMany({
    where: {
      OR: [
        { syncedAt: null, status: { not: "created" } },
        { periodEnd: { lte: new Date() }, syncedAt: { lt: db.subscription.fields.periodEnd } },
      ],
    },
    include: { user: true },
    take: 100,
  });
  for (const sub of pending) {
    try {
      const uid = sub.user.supabaseUserId;
      const plan = await assetPlan(db, uid);
      const { error } = await client
        .from("subscriptions")
        .upsert({ ...plan, user_id: uid, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw error;
      await db.subscription.updateMany({
        where: { id: sub.id, updatedAt: sub.updatedAt },
        data: { syncedAt: new Date() },
      });
    } catch {
      failed = true;
    }
  }
  if (failed) throw Error("Subscription projection requires retry.");
}
