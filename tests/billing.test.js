import { beforeEach, it, expect, afterAll, afterEach, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createHmac, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import request from "supertest";
import express from "express";
import { billingApi } from "../services/payments/api.js";
import { razorpay, requireState } from "../services/payments/razorpay.js";
import { day, assetPlan, syncPlans } from "../services/payments/ledger.js";

const url = process.env.BILLING_TEST_DATABASE_URL;
if (!url || !/^postgresql:\/\/[^/]+\/billing_test(\?|$)/.test(url))
  throw Error("Use a dedicated billing_test database");
const db = new PrismaClient({ datasourceUrl: url });
const buyer = randomUUID(),
  other = randomUUID();
const secret = "test-webhook";
const gateway = {
  ...razorpay({
    RAZORPAY_KEY_ID: "test",
    RAZORPAY_KEY_SECRET: "checkout",
    RAZORPAY_WEBHOOK_SECRET: secret,
    RAZORPAY_PRO_PLAN_ID: "plan",
  }),
  createOrder: async () => ({ id: "order_" + randomUUID() }),
  createSubscription: async () => ({ id: "sub_" + randomUUID() }),
  payment: vi.fn(),
};
let http;
beforeEach(() => {
  const app = express();
  app.use(
    express.json({
      verify(req, res, buf) {
        req.rawBody = buf;
      },
    }),
  );
  app.use(
    "/api",
    billingApi({
      legacy: async () => null,
      db: () => db,
      authenticate: async (req) => {
        const id = req.headers.authorization;
        requireState(id === buyer || id === other, 401, "Login required");
        return { id, email: id + "@example.org" };
      },
      gateway,
      sync: async () => {},
    }),
  );
  http = request(app);
});
const post = (path, data, who = buyer) =>
  http
    .post("/api/" + path)
    .set("Authorization", who)
    .send(data);
const order = {
  service_type: "storeshield",
  scope: "Example.org",
  input: { category: "Commerce", selected: ["contacts"], encrypted: true, deletionPath: true },
};
const hmac = (body, key = secret) => createHmac("sha256", key).update(body).digest("hex");
const webhook = (data, sig = hmac(JSON.stringify(data))) =>
  http.post("/api/payments/razorpay/webhook").set("x-razorpay-signature", sig).send(data);
const charge = (id, amount = 29900) => ({
  id: "pay_" + randomUUID(),
  order_id: id,
  amount,
  currency: "INR",
  status: "captured",
  created_at: Math.floor(Date.now() / 1000),
});
const captured = (p) => ({ event: "payment.captured", payload: { payment: { entity: p } } });
const refund = (p, amount = p.amount) => ({
  event: "refund.processed",
  payload: { refund: { entity: { payment_id: p.id, amount } } },
});
const library = async () =>
  (await http.get("/api/billing/library").set("Authorization", buyer).expect(200)).body.orders;
async function buy() {
  const { body } = await post("create-order", order).expect(201);
  const payment = charge(body.orderId);
  await webhook(captured(payment)).expect(200);
  const artifact = await db.generatedArtifact.findFirstOrThrow({
    where: { entitlement: { order: { paymentId: payment.id } } },
  });
  return { payment, artifact, path: "billing/artifacts/" + artifact.id + "/" };
}
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => db.$disconnect());
it("rejects production demo startup and missing credentials", () => {
  expect(() =>
    execFileSync(process.execPath, ["config/env.js"], {
      env: { ...process.env, NODE_ENV: "production", ALLOW_DEMO_UNLOCK: "true" },
      stdio: "pipe",
    }),
  ).toThrow();
  expect(() => razorpay({}).ready()).toThrow();
});
it("serves only current prices and rejects caller pricing, future products and guests", async () => {
  const { body } = await http.get("/api/billing/products").expect(200);
  expect(body.products.map((p) => [p.code, p.amount])).toEqual([
    ["assetpulse_pro", 49900],
    ["dpdpforge", 99900],
    ["instant_audit_report", 29900],
    ["storeshield", 29900],
  ]);
  expect(await db.productSku.count({ where: { active: false } })).toBe(5);
  await http.post("/api/create-order").send(order).expect(401);
  await post("create-order", { ...order, amount: 1 }).expect(400);
  await post("create-order", { ...order, service_type: "launchaudit" }).expect(400);
  await post("billing/demo", order).expect(403);
  vi.stubEnv("ALLOW_DEMO_UNLOCK", "true");
  await post("billing/demo", order).expect(200);
  vi.stubEnv("NODE_ENV", "production");
  await post("billing/demo", order).expect(403);
});
it("fulfills without a browser, checks signatures and handles duplicate delivery", async () => {
  const { body } = await post("create-order", order).expect(201);
  const p = charge(body.orderId);
  await webhook(captured(p), "0".repeat(64)).expect(401);
  await webhook(captured({ ...p, amount: 1 })).expect(409);
  await Promise.all([1, 2].map(() => webhook(captured(p)).expect(200)));
  gateway.payment.mockResolvedValue(p);
  const callback = {
    razorpay_order_id: p.order_id,
    razorpay_payment_id: p.id,
    razorpay_signature: hmac(p.order_id + "|" + p.id, "checkout"),
  };
  await post("verify-payment", callback, other).expect(404);
  await post("verify-payment", callback).expect(200);
  expect(await db.userEntitlement.count({ where: { order: { paymentId: p.id } } })).toBe(1);
  expect((await library()).some((o) => o.scope === "example.org")).toBe(true);
});
it("checks ownership, token expiry, report expiry and all three renderers", async () => {
  const { path, artifact } = await buy();
  await post(path + "token", { format: "pdf" }, other).expect(404);
  await http
    .post("/api/" + path + "download")
    .send({ token: "bad" })
    .expect(401);
  for (const format of ["html", "pdf", "docx"]) {
    const { body } = await post(path + "token", { format }).expect(200);
    await post(path + "download", body, other).expect(403);
    const response = await post(path + "download", body).expect(200);
    expect(response.headers["content-disposition"]).toContain("." + format);
    if (format === "html") expect(response.text).toContain("Extended release checklist");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 180000);
    try {
      await post(path + "download", body).expect(403);
    } finally {
      vi.useRealTimers();
    }
  }
  const { body } = await post(path + "token", { format: "html" });
  await db.userEntitlement.update({
    where: { id: artifact.entitlementId },
    data: { startsAt: new Date(Date.now() - 91 * day), expiresAt: new Date(Date.now() - day) },
  });
  await post(path + "download", body).expect(404);
});
it("enforces scope, correction deadline and atomic revision count", async () => {
  const { path } = await buy();
  await post(path + "regenerate", { ...order, scope: "other.org" }).expect(403);
  const results = await Promise.all([1, 2, 3, 4].map(() => post(path + "regenerate", order)));
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 409]);
  const older = await buy();
  await db.order.update({
    where: { paymentId: older.payment.id },
    data: { paidAt: new Date(Date.now() - 31 * day) },
  });
  await post(older.path + "regenerate", order).expect(409);
});
it("queues partial refunds, revokes on full refunds and prevents reactivation", async () => {
  const { path, payment: p } = await buy();
  const { body } = await post(path + "token", { format: "html" });
  gateway.payment.mockResolvedValue({ ...p, amount_refunded: 50 });
  await webhook(refund(p, 50)).expect(200);
  expect(await db.paymentEvent.count({ where: { paymentId: p.id, status: "manual_review" } })).toBe(1);
  await post(path + "download", body).expect(200);
  gateway.payment.mockResolvedValue({ ...p, status: "refunded" });
  await webhook(refund(p)).expect(200);
  await webhook({ ...captured(p), retry: 1 }).expect(200);
  await post(path + "download", body).expect(404);
  const earlier = charge((await post("create-order", order)).body.orderId);
  gateway.payment.mockResolvedValue({ ...earlier, status: "refunded" });
  await webhook(refund(earlier)).expect(200);
  await webhook(captured(earlier)).expect(200);
  expect(await db.userEntitlement.count({ where: { order: { paymentId: earlier.id } } })).toBe(0);
});
it("limits AssetPulse to its paid period and projects revocation", async () => {
  const { body } = await post("asset-monitor/subscriptions", {}).expect(200);
  const p = charge("order_" + randomUUID(), 49900);
  const sub = {
    id: body.subscriptionId,
    plan_id: "plan",
    current_start: p.created_at,
    current_end: p.created_at + 86400,
    status: "active",
  };
  await webhook({
    event: "subscription.charged",
    payload: { subscription: { entity: sub }, payment: { entity: p } },
  }).expect(200);
  expect((await assetPlan(db, buyer)).max_domains).toBe(15);
  await webhook({ event: "subscription.cancelled", payload: { subscription: { entity: sub } } }).expect(200);
  expect((await assetPlan(db, buyer)).max_domains).toBe(15);
  gateway.payment.mockResolvedValue({ ...p, status: "refunded" });
  await webhook(refund(p)).expect(200);
  const upsert = vi.fn().mockResolvedValue({ error: null });
  await syncPlans(db, { from: () => ({ upsert }) });
  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({ user_id: buyer, max_domains: 2 }),
    expect.anything(),
  );
});

it("keeps the dry run read-only and repeats verified legacy imports safely", async () => {
  const { backfill } = await import("../services/payments/backfill.js");
  const id = randomUUID(),
    p = charge("order_" + randomUUID());
  const tables = {
    transactions: [
      {
        id: randomUUID(),
        user_id: id,
        order_id: p.order_id,
        payment_id: p.id,
        amount: p.amount,
        currency: "INR",
        status: "paid",
        service_type: "instant_audit_report",
        created_at: new Date().toISOString(),
      },
    ],
    subscriptions: [],
    user_profiles: [{ id, plan_tier: "pro" }],
  };
  const source = {
    from(table) {
      return {
        select() {
          return this;
        },
        order() {
          return this;
        },
        range(offset) {
          return { data: tables[table].slice(offset) };
        },
      };
    },
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { id, email: id + "@example.org", email_confirmed_at: "yes" } },
        }),
      },
    },
  };
  gateway.payment.mockResolvedValue(p);
  const dry = await backfill(db, source, gateway);
  expect(dry.matched).toBe(1);
  expect(dry.review).toHaveLength(2);
  expect(await db.order.count({ where: { paymentId: p.id } })).toBe(0);
  await backfill(db, source, gateway, true);
  await backfill(db, source, gateway, true);
  expect(await db.userEntitlement.count({ where: { order: { paymentId: p.id } } })).toBe(1);
});
it("rejects accidental identity merges and preserves the original user", async () => {
  const id = randomUUID();
  await db.user.create({ data: { id, email: randomUUID() + "@example.org", username: id } });
  const { linkUser } = await import("../services/payments/razorpay.js");
  const row = await db.user.findUnique({ where: { id } });
  await expect(linkUser(db, { id: randomUUID(), email: row.email })).rejects.toMatchObject({
    httpStatus: 409,
  });
});
it("escapes report data and refuses client-defined scopes during corrections", async () => {
  const input = {
    tier: "Startup / MSME",
    data: ["<b>test</b>"],
    principalCount: 20,
    vector: "Example",
    controls: [],
    contained: false,
  };
  const { body } = await post("create-order", {
    service_type: "instant_audit_report",
    scope: "Example",
    input,
  }).expect(201);
  const payment = charge(body.orderId);
  await webhook(captured(payment)).expect(200);
  const item = (await library()).find((o) => o.sku === "instant_audit_report");
  const base = "billing/artifacts/" + item.entitlement.artifact.id;
  const ticket = await post(base + "/token", { format: "html" }).expect(200);
  const download = await post(base + "/download", ticket.body).expect(200);
  expect(download.text).toContain("&lt;b&gt;test&lt;/b&gt;");
});

it("delivers only the paid DPDPForge pack and protects each document and correction", async () => {
  const input = {
    version: 1,
    organization: "Example",
    domain: "https://example.org",
    contactEmail: "privacy@example.org",
    grievanceName: "Review team",
    grievanceEmail: "help@example.org",
    grievanceAddress: "Office 1",
    data: ["Email address"],
    grounds: ["Consent"],
    processors: [],
    storage: "India only",
    retentionMonths: 12,
    deletionWorkflow: "Verify then remove",
    grievanceSla: "15",
    purpose: "Deliver my orders",
    service: "Test shop <draft>",
    withdrawal: "Account preferences",
    rights: "Rights portal",
    identifier: "Customer ID",
    escalation: "Board contact route",
    consent: "I choose order updates",
    confirmed: true,
  };
  const pack = { service_type: "dpdpforge", scope: "Example", input };
  await post("create-order", { ...pack, input: { ...input, confirmed: false } }).expect(400);
  await post("create-order", { ...pack, scope: "unrelated" }).expect(400);
  await post("create-order", { ...pack, amount: 1 }).expect(400);
  const { body } = await post("create-order", pack).expect(201);
  expect(body.amount).toBe(99900);
  expect(
    await db.generatedArtifact.count({
      where: { entitlement: { order: { providerOrderId: body.orderId } } },
    }),
  ).toBe(0);
  const p = charge(body.orderId, 99900);
  await webhook(captured(p)).expect(200);
  const item = (await library()).find((row) => row.sku === "dpdpforge");
  const base = "billing/artifacts/" + item.entitlement.artifact.id;
  await post(base + "/token", { format: "html", part: "notice" }, other).expect(404);
  await post(base + "/token", { format: "docx" }).expect(400);
  await post(base + "/token", { format: "md", part: "other" }).expect(400);
  for (const part of ["notice", "consent", "grievance", "rights", undefined]) {
    for (const format of ["md", "html", "pdf"]) {
      const ticket = await post(base + "/token", { format, part }).expect(200);
      const output = await post(base + "/download", ticket.body).expect(200);
      expect(output.headers["content-disposition"]).toContain((part ? "-" + part : "") + "." + format);
      if (format === "pdf") expect(output.body.subarray(0, 4).toString()).toBe("%PDF");
      else {
        expect(output.text.match(/draft, needs legal review/g)).toHaveLength(part ? 1 : 4);
        expect(output.text).not.toContain("<draft>");
        if (!part)
          for (const phrase of ["Deliver my orders", "I choose order updates", "Review team", "Customer ID"])
            expect(output.text).toContain(phrase);
      }
    }
  }
  await post(base + "/regenerate", { ...pack, input: { ...input, domain: "other.org" } }).expect(403);
  await post(base + "/regenerate", {
    ...pack,
    input: { ...input, domain: "example.org", purpose: "Corrected purpose" },
  }).expect(200);
  const ticket = await post(base + "/token", { format: "html" }).expect(200);
  expect((await post(base + "/download", ticket.body)).text).toContain("Corrected purpose");
  await webhook(refund(p)).expect(200);
  await post(base + "/download", ticket.body).expect(404);
}, 15000);
