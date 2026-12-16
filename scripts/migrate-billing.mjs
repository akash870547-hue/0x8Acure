import "../config/env.js";
import { getPrisma } from "../lib/prisma.js";
import { backfill } from "../services/payments/backfill.js";
import { razorpay, supabaseAdmin } from "../services/payments/razorpay.js";
const db = getPrisma();
try {
  const report = await backfill(db, supabaseAdmin(), razorpay(), process.argv.includes("--apply"));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await db.$disconnect();
}
