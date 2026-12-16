import { linkUser, requireState } from "./razorpay.js";
import { capture } from "./ledger.js";

async function pages(client, table, columns) {
  const rows = [];
  for (let offset = 0; ;) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .order("id")
      .range(offset, offset + 499);
    if (error) throw error;
    if (!data.length) return rows;
    rows.push(...data);
    offset += data.length;
  }
}
// Dry runs perform reads only, including gateway reconciliation. No automatic links by email.
export async function backfill(db, client, gateway, apply = false) {
  const transactions = await pages(
    client,
    "transactions",
    "id,user_id,order_id,payment_id,amount,currency,status,service_type,created_at",
  );
  const profiles = await pages(client, "user_profiles", "id,plan_tier");
  const subscriptions = await pages(
    client,
    "subscriptions",
    "id,user_id,plan_tier,status,razorpay_subscription_id",
  );
  const review = [],
    verifiedPro = new Set(),
    identities = new Map();
  let matched = 0;
  async function identity(uid) {
    if (identities.has(uid)) return identities.get(uid);
    const { data, error } = await client.auth.admin.getUserById(uid);
    requireState(!error && data.user?.id === uid && data.user.email_confirmed_at, 409, "Unverified identity");
    const user = data.user;
    const existing = await db.user.findMany({
      where: {
        OR: [{ supabaseUserId: uid }, { id: uid }, { email: { equals: user.email, mode: "insensitive" } }],
      },
    });
    requireState(
      existing.length <= 1 &&
        existing.every(
          (row) =>
            row.supabaseUserId === uid ||
            (!row.supabaseUserId && row.id === uid && row.email.toLowerCase() === user.email.toLowerCase()),
        ),
      409,
      "Ambiguous identity",
    );
    identities.set(uid, user);
    return user;
  }
  for (const t of transactions) {
    try {
      const who = await identity(t.user_id);
      const existing = await db.order.findFirst({
        where: {
          OR: [{ providerOrderId: t.order_id }, ...(t.payment_id ? [{ paymentId: t.payment_id }] : [])],
        },
        include: { user: true },
      });
      requireState(
        !existing ||
          (existing.user.supabaseUserId === t.user_id &&
            existing.providerOrderId === t.order_id &&
            existing.sku === t.service_type &&
            existing.amount === t.amount &&
            (!existing.paymentId || existing.paymentId === t.payment_id)),
        409,
        "Conflicting order",
      );
      const sku = await db.productSku.findUnique({ where: { code: t.service_type } });
      requireState(sku && sku.currency === t.currency && t.amount > 0, 409, "Unknown legacy product");
      let status = t.status,
        payment;
      if (t.payment_id) {
        payment = await gateway.payment(t.payment_id);
        requireState(
          payment.id === t.payment_id &&
            payment.order_id === t.order_id &&
            payment.amount === t.amount &&
            payment.currency === t.currency,
          409,
          "Payment mismatch",
        );
        if (payment.status === "refunded" || payment.amount_refunded === payment.amount) status = "refunded";
        else if (payment.status === "captured" && t.status !== "refunded") {
          status = "paid";
          if (payment.amount_refunded) review.push({ id: t.id, reason: "Partial refund" });
        } else
          requireState(
            status === "failed" && payment.status === "failed",
            409,
            "Unsettled or conflicting payment",
          );
      } else requireState(!["paid", "refunded"].includes(status), 409, "Missing payment reference");
      if (apply) {
        const user = await linkUser(db, who);
        const order = await db.order.upsert({
          where: { providerOrderId: t.order_id },
          update: {},
          create: {
            providerOrderId: t.order_id,
            userId: user.id,
            sku: t.service_type,
            scope: "Legacy purchase",
            amount: t.amount,
            currency: t.currency,
            createdAt: new Date(t.created_at),
            status: status === "paid" ? "created" : status,
            paymentId: t.payment_id,
          },
        });
        if (status === "paid") await capture(db, payment, "legacy:" + payment.id, null, user.id);
        if (status === "refunded")
          await db.$transaction([
            db.order.update({
              where: { id: order.id },
              data: { status: "refunded", paymentId: t.payment_id },
            }),
            db.userEntitlement.updateMany({
              where: { orderId: order.id, revokedAt: null },
              data: { revokedAt: new Date() },
            }),
          ]);
      }
      if (status === "paid" && t.service_type === "pro_dpdp_pack") verifiedPro.add(t.user_id);
      if (status === "paid")
        review.push({
          id: t.id,
          reason: "Legacy purchase has no original report payload. Preserve existing delivery.",
        });
      matched++;
    } catch (e) {
      if (!e.httpStatus) throw e;
      review.push({ id: t.id, reason: e.message });
    }
  }
  for (const row of subscriptions) {
    if (row.plan_tier === "free" && !row.razorpay_subscription_id) continue;
    try {
      requireState(
        row.plan_tier === "pro" && row.razorpay_subscription_id && row.status === "active",
        409,
        "Review legacy subscription",
      );
      const who = await identity(row.user_id);
      const sub = await gateway.subscription(row.razorpay_subscription_id);
      requireState(
        sub.id === row.razorpay_subscription_id &&
          sub.plan_id === gateway.planId &&
          sub.notes?.assetpulse_user_id === who.id &&
          sub.status === "active" &&
          sub.current_start &&
          sub.current_end * 1000 > Date.now(),
        409,
        "Review subscription identity or period",
      );
      const invoices = await gateway.invoices(sub.id);
      const invoice = invoices.items.find(
        (i) =>
          i.subscription_id === sub.id &&
          i.status === "paid" &&
          i.payment_id &&
          i.paid_at >= sub.current_start &&
          i.paid_at < sub.current_end,
      );
      requireState(invoice, 409, "Missing paid invoice for current period");
      const payment = await gateway.payment(invoice.payment_id);
      const product = await db.productSku.findUnique({ where: { code: "assetpulse_pro" } });
      requireState(
        payment.id === invoice.payment_id &&
          payment.status === "captured" &&
          payment.amount === product.amount &&
          payment.currency === product.currency &&
          !payment.amount_refunded,
        409,
        "Review subscription charge",
      );
      const existing = await db.subscription.findFirst({
        where: { OR: [{ providerId: sub.id }, { user: { supabaseUserId: who.id }, status: "active" }] },
        include: { user: true },
      });
      requireState(
        !existing || (existing.providerId === sub.id && existing.user.supabaseUserId === who.id),
        409,
        "Subscription already linked elsewhere",
      );
      if (apply) {
        const user = await linkUser(db, who);
        await db.subscription.upsert({
          where: { providerId: sub.id },
          create: { userId: user.id, providerId: sub.id, sku: product.code, status: "created" },
          update: {},
        });
        await capture(db, payment, "legacy:" + payment.id, sub);
      }
      matched++;
    } catch (e) {
      if (!e.httpStatus) throw e;
      review.push({ id: row.id, reason: e.message });
    }
  }
  for (const p of profiles)
    if (p.plan_tier !== "free" && !(p.plan_tier === "pro" && verifiedPro.has(p.id)))
      review.push({ id: p.id, reason: "Review existing profile grant" });
  return {
    mode: apply ? "apply" : "dry-run",
    transactions: transactions.length,
    subscriptions: subscriptions.length,
    profiles: profiles.length,
    matched,
    review,
  };
}
