-- Activate only the approved, tax-inclusive one-time SKU.
UPDATE "billing_products" SET "active" = TRUE
WHERE "code" = 'dpdpforge' AND "amount" = 99900 AND "currency" = 'INR' AND NOT "monthly";
