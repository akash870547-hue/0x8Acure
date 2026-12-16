-- Server-owned tables. No browser or anonymous PostgREST policies.
ALTER TABLE "billing_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "billing_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "billing_entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "billing_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "billing_artifacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "billing_events" ENABLE ROW LEVEL SECURITY;
