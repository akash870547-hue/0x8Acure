# 0x8Acure

0x8Acure keeps the existing source-first DPDP learning platform at / and adds a separate Cyber Lab at /app/. The Cyber Lab is a React 19 + TypeScript app served by the existing Express service. Supabase Auth supplies email/password, Google OAuth, GitHub OAuth, and password recovery; Prisma connects feature modules to PostgreSQL. Existing DPDP accounts, progress, room quizzes, certificates, themes, and admin pages remain available.

## Requirements

- Node.js 20.19+ (22 LTS recommended) and npm
- Docker Desktop / Docker Engine for local PostgreSQL, or a PostgreSQL 15+ database
- A Supabase project for learner auth, OAuth providers, and room chat

## Clean checkout verification

With Node 22, run the following from the repository root without a .env file or running database.

    npm ci
    npm run typecheck
    npm run build
    npm test

The build generates Prisma Client and a Vite manifest. Tests use in-memory SQLite and rebuild the generated _site directory. Database migrations and seeding still require DATABASE_URL.

## Local setup

1. Copy .env.example to .env.
2. In .env, set a random JWT_SECRET of at least 32 characters, your Supabase project URL and public anon/publishable key, and its server-only service-role key. Keep the service-role key out of VITE_* variables and source control.
3. Enable Email, Google, and GitHub providers in Supabase Auth. Add http://localhost:5173/** to the Auth redirect allow list during local development.
4. Install packages and start PostgreSQL:

        npm install
        docker compose up -d postgres

5. Generate the client, apply the Prisma schema, and seed starter data:

        npm run db:generate
        npm run db:migrate
        npm run db:seed

6. In the Supabase SQL Editor, run supabase/cyber-security.sql. It enables chat RLS policies and the Realtime publication after Prisma creates the tables.
7. Start the Express API and Vite dev server:

        npm run dev

   The original DPDP platform is at http://localhost:8080/; the Cyber Lab is at http://localhost:5173/ (Vite proxies /api to Express). In a production build, Express serves the Cyber Lab at http://localhost:8080/app/.

To use an external PostgreSQL database, set DATABASE_URL in .env and skip the local PostgreSQL command.

## Docker

For a local smoke test, start Docker Engine in Linux container mode and run this from a clean checkout without a .env file.

        docker compose up --build

Compose defaults to development mode, loopback ports and a temporary JWT signing secret. Check http://localhost:8080/api/health after startup. Supply .env values for persistent logins and Supabase features. Set NODE_ENV=production explicitly for a production deployment.

Open http://localhost:8080/ or http://localhost:8080/app/. Compose migrates and seeds the Cyber Lab database on startup and persists PostgreSQL and legacy SQLite data in named volumes. Vite embeds its public Supabase URL and publishable key in the browser bundle at build time.

For production, use a unique long JWT_SECRET, a strong POSTGRES_PASSWORD, HTTPS-only CORS_ORIGINS, and the exact Supabase keys for the deployed project. Never publish the service-role key.

## Public files and grading

Express serves the Academy files listed in lib/public-files.js and Cyber Lab assets named in the build manifest. Both Pages jobs and Vercel copy the same files to _site. Never publish the repository root or public directory. The Academy loads questions from /api/legal-rooms?catalog=academy and requires Express to grade them. Offline grading is disabled.

These controls apply to application downloads. The public GitHub repository and its history still contain source, including quiz banks. Confidential assessments require privately stored questions and new keys for any previously published questions.

## GitHub Pages frontend

The Pages workflow publishes an allow-listed static frontend and does not upload Prisma, server code, seed data, or answer-bearing content files. Add these repository Actions variables so that the static site can use the deployed Express API and Supabase project:

- CYBER_API_BASE_URL: public HTTPS origin of the deployed Render service, with no trailing slash
- VITE_SUPABASE_URL: Supabase project URL
- VITE_SUPABASE_ANON_KEY: public Supabase anon/publishable key

Add https://akash870547-hue.github.io to the Render CORS_ORIGINS value and the Supabase Auth redirect allow list. The React app uses same-origin API paths when served from Express, and the Pages build embeds CYBER_API_BASE_URL.

## Supabase admin and chat setup

- Create or enable the admin email in Supabase Auth, then set the same ADMIN_EMAIL before npm run db:seed. On first sign-in, the API links the seeded admin row to the Supabase user ID.
- Supabase Auth roles are not trusted from browser metadata. The API resolves the signed-in user against PostgreSQL and checks the server-managed role column for admin endpoints.
- Room chat uses the Supabase browser client with row-level security. Run the SQL setup after Prisma migrations. Message text is rendered as text; fenced code is displayed without executing markup.

## Scripts

| Command | Purpose |
| --- | --- |
| npm run dev | Run Express and Vite together |
| npm run build | Generate Prisma Client and build React into public/app/ |
| npm run typecheck | Type-check React and TypeScript sources |
| npm start | Run Express and serve both / and /app/ |
| npm run db:generate | Generate the Prisma Client |
| npm run db:migrate | Apply checked-in Prisma migrations |
| npm run db:seed | Seed starter quizzes, projects, rooms, and admin role |
| npm run db:studio | Open Prisma Studio |

## Architecture

- frontend/src/: React app, accessible views, auth context, and theme styles
- server.js: existing DPDP Express API and static entry point
- services/feature-api.js: Cyber Lab API, Supabase token verification, Zod validation, quiz grading, XP, leaderboard, projects, and admin RBAC
- prisma/: PostgreSQL models, migration, and TypeScript seed
- supabase/: existing Auth setup and Cyber Lab RLS/Realtime SQL
- data/materialsData.js: extensible CHFI/DFIR catalog and shared Drive URL
- content/: original learning content; answer-bearing source JSON is blocked from static downloads and served through answer-stripped API responses

### Cyber Lab API

- GET /api/quizzes: active quizzes and public question data (no correct answers)
- POST /api/quizzes/submit: authenticated server-side grading, feedback, attempt persistence, and XP
- GET /api/cyber/leaderboard: live ranking by XP and best completion time
- GET /api/projects and GET /api/projects/:slug: published project catalog and sanitized Markdown
- GET /api/cyber/rooms: active Cyber Lab room catalog
- /api/admin/metrics, /api/admin/projects, /api/admin/quizzes: admin-only views
- /api/admin/projects, /api/admin/quizzes, /api/admin/quizzes/:id/questions, /api/admin/questions/:id: admin-only content CRUD

The original DPDP API and its SQLite database remain independent of the Cyber Lab schema.

## Study Materials

The Study Materials view is available in the Cyber Lab. It reads data/materialsData.js, starts with 16 CHFI v10/v11 and DFIR modules, and uses the supplied [master Drive vault](https://drive.google.com/drive/folders/1SKr0zxT9TPPx8vGk6RGzCtwGD5xLXMTb?usp=drive_link). Replace sample driveUrl values with individual Drive file links as they become available.

## Render deployment

The confirmed target is the Render web service [0x8acure-dpdp-ctf](https://zerox8acure-dpdp-ctf.onrender.com) in My Workspace. It runs npm start from main. Keep VITE_API_BASE_URL empty there to use same-origin Express. GitHub Pages only hosts static files. Vercel serves the static frontend and redirects legacy checkout calls to Express. Both static hosts require a separate Express origin for the rest of the API.

render.yaml defines the Express web service and PostgreSQL database. Set Supabase server and Vite public variables in the Render dashboard, set the deployed HTTPS origin in CORS_ORIGINS, and use the generated Render database URL. The build generates Prisma Client; the pre-deploy command migrates and seeds PostgreSQL.

## Existing DPDP platform

The original UI and endpoints remain at /, including DPDP learning paths, cited room quizzes, progress sync, certificates, Google OAuth, theme toggle, and the existing admin workflow. The Cyber Lab is an additional application at /app/.

Primary-source references used by the DPDP learning content: [DPDP Act 2023](https://www.meity.gov.in/writereaddata/files/Digital%20Personal%20Data%20Protection%20Act%202023.pdf) and [DPDP Rules 2025](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025).

## Phase 1 billing

Express on Render is the billing writer. GitHub Pages and Vercel must point both public API origin settings at Express. Allow the exact frontend origins in CORS_ORIGINS. Use /app/?view=pricing for pricing, downloads and the Terms, Privacy and Refund drafts. These pages require owner and legal review before publication.

| Product | Tax-inclusive INR | Sales |
| --- | --- | --- |
| Instant Audit Report | ₹299 per report | Active |
| StoreShield full report | ₹299 per report | Active |
| AssetPulse Pro | ₹499 monthly | Active |
| DPDPForge Pack | ₹999 once | Active |
| LaunchAudit | ₹399 per report | Inactive until Phase 3 |
| VendorGuard | ₹799 monthly | Inactive until Phase 4 |
| TeamDrill | ₹999 monthly per team of up to 25 | Inactive until Phase 5 |
| All-engine bundle | ₹1,999 monthly | Inactive until Phase 3 |

The original Pro DPDPA Pack code is reserved for historical records. The application never treats a profile tier as proof of a new purchase. Existing free previews, the JSON input draft, the estimator memo and LexConsent remain separate from paid reports.

### Deployment and reconciliation

1. Back up both databases. Check the actual Prisma DATABASE_URL and Supabase project. They may be separate. Use a private application database role and keep service-role credentials out of browser settings. Apply npm run db:migrate in staging first. The additive migration installs all six tables, prices in paise and a nullable unique Supabase UUID mapping. No legacy tables are removed.
2. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET and RAZORPAY_PRO_PLAN_ID on Express. Use a monthly INR plan for ₹499. The server checks the plan amount and interval before creating a subscription. Keep ALLOW_DEMO_UNLOCK=false. Production refuses to start if enabled. Local demo creation is a separate authenticated endpoint, never a fallback when checkout fails.
3. Run npm run billing:migrate for a read-only inventory before switching writers. Review the output privately. Check unconfirmed accounts, different UUIDs with matching emails, unmatched payments, legacy Pro/Enterprise/Agency grants, missing report inputs and partial refunds. Resolve identity conflicts through verified account records. Do not infer ownership from an email match. The importer reads Supabase Auth, transactions, subscriptions and profiles and reconciles payment IDs and current subscription invoices with Razorpay.
4. During cutover, pause old checkout writes, rerun the inventory and run npm run billing:migrate -- --apply only on the intended database after review. Reconcile again after any in-flight payments. Repeating the import reuses provider IDs. Existing report inputs were never stored with legacy payments, so keep legacy delivery available and resolve those entries manually. Preserve legacy subscription rows for unmatched accounts. Confirm paid accounts and totals before retiring the old writers.
5. Configure the [Razorpay signed webhook](https://razorpay.com/docs/webhooks/validate-test/) on the Express origin at /api/payments/razorpay/webhook. The previous /api/asset-monitor/razorpay/webhook path is an alias. Use one destination with the matching secret. Subscribe to payment.captured, order.paid, refund.processed, payment.refunded, subscription.charged, subscription.cancelled, subscription.completed and subscription.expired. Verify checkout, closed-browser delivery, renewals, duplicates and refunds in Razorpay test mode before enabling live sales.
6. Monitor billing_events for manual_review entries and subscription sync errors. A confirmed full refund revokes that payment's entitlement. Partial refunds are for manual review. A cancelled subscription retains its paid period. New subscription access requires a confirmed charge. Express projects current AssetPulse limits to Supabase for its existing database triggers and retries pending updates each minute. Supabase transactions and profile tiers remain historical records. If cutover must be reversed, pause checkout, preserve the billing ledger, reconcile new payments and refunds and restore the previous application only after checking access projections. Do not drop the billing tables.

### Report access and tests

The order records the report inputs before checkout. A verified capture creates the owned PostgreSQL artifact without a browser callback. The original purchase starts a 90-day access period. Corrections replace the current report up to three times within 30 days for the same normalized organisation, domain or StoreShield application name. Re-enter the matching name in the original tool to correct inputs. Downloads require an authenticated owner and an active paid entitlement at both token issue and redemption. The format-specific token expires after two minutes. PDF, DOCX and HTML are rendered in memory. No persistent filesystem or storage bucket is required.

For billing integration tests use a separate disposable PostgreSQL database named billing_test. Set DATABASE_URL and BILLING_TEST_DATABASE_URL to that same test database, run npm run db:generate, npm run db:migrate and npm run test:billing. Tests create synthetic records and simulate provider and Supabase responses. The standard npm test command runs the platform checks after npm run build. CI runs the database suite separately.

## Phase 2 · DPDPForge

Open /app/?view=dpdpforge on Express. No new service, credentials or storage bucket are needed. Apply npm run db:migrate to activate just the tax-inclusive ₹999 one-time SKU. The migration requires the Phase 1 catalogue. All later products stay inactive.

### Assessment

POST /api/dpdpforge/text accepts a JSON text field of up to 48,000 characters within the server's 64 KiB JSON limit. POST /api/dpdpforge/url accepts a public URL in the url field. Assessment inputs are processed in memory. Avoid personal data and secret links. The response includes a rule version, an indicative score, up to three missing items in checklist order, a self-assessment date in India and evidence for each match. No policy download, script execution or JavaScript rendering takes place in the user's browser.

The notice-en-v1 checklist gives each of ten English text signals ten points once. It checks data descriptions, purpose, withdrawal, rights requests, privacy contact, access, correction and erasure, grievance handling, nomination and Board complaints. “Possibly present” means a phrase matched. Context, negation, policy scope, translations, actual practices and coverage of other legal duties require separate review. HTML evidence comes from extracted text. Dynamic or unsupported pages can be assessed by pasting the relevant notice.

See config/dpdp.js for the commencement schedule and source URLs. [Rule 1 of G.S.R. 846(E)](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf#page=24) and [G.S.R. 892(E)](https://www.meity.gov.in/static/uploads/2025/12/3c7ebbae0e5456f493f486e6845df86b.pdf) use publication in the Official Gazette as the reference point. The interface shows months and statutory intervals because the issue date and electronic publication metadata differ by one day. [G.S.R. 843(E)](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf#page=2) separately covers commencement of the Act. The checklist includes future provisions for preparation.

### Public URL reader

lib/public-text.js accepts only HTTP and HTTPS on ports 80 and 443, rejects credentials, checks every returned address and pins a public IP while preserving the original Host header and TLS identity. It checks every redirect and follows at most three. The total timeout is eight seconds. Only identity-encoded HTML and plain text up to 512 KiB are accepted. Four fetches can run concurrently per process. Per-minute URL limits are 12 per IP plus 6 per authenticated Supabase account. Guest requests use the IP limit. Pasted text is limited to 30 requests per IP per minute. These limits are per Express process. Configure the trusted proxy and CORS origins for the deployment.

### Drafts and verification

Use Prepare my pack to fill in the LexConsent questionnaire and the Pack tab. Review all answers, including the operational response target. The free policy and banner previews stay available. After a verified payment, My purchases offers all four drafts together or separately as PDF, Markdown or HTML. Drafts use the saved questionnaire, not the free assessment. No report file is stored on disk. The Phase 1 entitlement, expiry, refund and token checks apply. Corrections require both the same organisation and the same normalized domain.

Run npm run typecheck, npm run build and npm test for the application, scoring and public reader tests. Run npm run test:billing against the disposable billing_test database described above for signed checkout events, protected pack downloads and correction checks.
