-- AlterTable
ALTER TABLE "cyber_users" ADD COLUMN     "supabaseUserId" UUID;

-- CreateTable
CREATE TABLE "billing_products" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "monthly" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "seatLimit" INTEGER,

    CONSTRAINT "billing_products_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "billing_orders" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'razorpay',
    "providerOrderId" TEXT,
    "paymentId" TEXT,
    "subscriptionId" UUID,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'created',
    "scope" TEXT NOT NULL,
    "input" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "billing_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_entitlements" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "regenerations" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "billing_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_artifacts" (
    "id" UUID NOT NULL,
    "entitlementId" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_events" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "paymentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processed',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_subscriptions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "periodEnd" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_orders_providerOrderId_key" ON "billing_orders"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "billing_orders_paymentId_key" ON "billing_orders"("paymentId");

-- CreateIndex
CREATE INDEX "billing_orders_userId_createdAt_idx" ON "billing_orders"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "billing_entitlements_orderId_key" ON "billing_entitlements"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "billing_artifacts_entitlementId_key" ON "billing_artifacts"("entitlementId");

-- CreateIndex
CREATE INDEX "billing_events_paymentId_idx" ON "billing_events"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "billing_subscriptions_providerId_key" ON "billing_subscriptions"("providerId");

-- CreateIndex
CREATE INDEX "billing_subscriptions_userId_sku_idx" ON "billing_subscriptions"("userId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "cyber_users_supabaseUserId_key" ON "cyber_users"("supabaseUserId");

-- AddForeignKey
ALTER TABLE "billing_orders" ADD CONSTRAINT "billing_orders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "cyber_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_orders" ADD CONSTRAINT "billing_orders_sku_fkey" FOREIGN KEY ("sku") REFERENCES "billing_products"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_orders" ADD CONSTRAINT "billing_orders_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "billing_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_entitlements" ADD CONSTRAINT "billing_entitlements_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "billing_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_artifacts" ADD CONSTRAINT "billing_artifacts_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "billing_entitlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "cyber_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_sku_fkey" FOREIGN KEY ("sku") REFERENCES "billing_products"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


INSERT INTO "billing_products" ("code","name","amount","monthly","active","seatLimit") VALUES
('instant_audit_report','Instant Audit Report',29900,false,true,NULL),
('storeshield','StoreShield full report',29900,false,true,NULL),
('assetpulse_pro','AssetPulse Pro',49900,true,true,NULL),
('dpdpforge','DPDPForge Pack',99900,false,false,NULL),
('launchaudit','LaunchAudit',39900,false,false,NULL),
('vendorguard','VendorGuard',79900,true,false,NULL),
('teamdrill','TeamDrill',99900,true,false,25),
('all_engines','All-engine bundle',199900,true,false,NULL),
('pro_dpdp_pack','Legacy Pro DPDPA Pack',99900,false,false,NULL);
ALTER TABLE "billing_products" ADD CHECK ("amount">0 AND "currency"='INR');
ALTER TABLE "billing_orders" ADD CHECK ("amount">0 AND "currency"='INR');
ALTER TABLE "billing_entitlements" ADD CHECK ("regenerations" BETWEEN 0 AND 3 AND "expiresAt" > "startsAt");
CREATE UNIQUE INDEX "one_open_subscription" ON "billing_subscriptions" ("userId","sku") WHERE "status" IN ('created','authenticated','active','pending','halted','paused');
