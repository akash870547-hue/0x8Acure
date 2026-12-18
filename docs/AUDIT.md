# 0x8Acure | Phase 0 audit

16 December 2026 · [7c64bcc](https://github.com/akash870547-hue/0x8Acure/tree/7c64bcc9947c6ef01d13c1fa99f5a6ddc3edae04) · Documentation only

**Hold release approval.** The two Pages jobs produce different sites, the committed Docker image lacks an input required at startup, and the Cyber Lab menu exposes five tools while omitting the learning views. The Academy validators pass, but their scope excludes the separate Cyber quiz bank.

## Architecture

```mermaid
flowchart TD
  A["Academy / · HTML and JS"] --> L["Browser storage · guest progress"]
  A --> E["Express server.js · Academy API"]
  E --> D["SQLite · users, progress, certificates"]
  A --> S["Supabase Auth and data APIs"]
  C["Cyber Lab /app/ · React and Vite"] --> S
  C --> M["AssetPulse API and worker"]
  M --> S
  M --> T["Telegram and Razorpay subscriptions"]
  C --> P["One-time checkout · Express or Vercel"]
  P --> R["Razorpay"]
  P --> S
  V["Unmounted Cyber learning views"] -. intended client .-> F["Express feature API"]
  F --> B["Prisma · PostgreSQL"]
  F --> S
  Q["data/quizData.json"] --> Z["prisma/seed.ts"]
  Z --> B
  H["content/ and curriculum registry"] --> A
  H --> E
```

The diagram groups interfaces by ownership. A line represents a data dependency, not a successful integration test. Prisma and Supabase may share a PostgreSQL instance. Deployment settings determine physical separation.

- **Academy** uses local state and optional Supabase sync. `supabase-sync.js` bridges progress with both legacy profiles/room progress and newer DPDP records. The Express JWT and SQLite routes form a separate persistence path.
- **Cyber Lab** mounts `SupabaseSessionProvider` in `frontend/src/main.tsx`. The feature API resolves identities to Prisma users by email. Its users, XP and attempts have a different model from Academy progress. See `prisma/schema.prisma`, the initial migration, `supabase/schema.sql` and both Supabase migrations.
- **Hosting** differs by target. Express serves both shells and starts the worker. Render runs the Node service. Docker also migrates and seeds before starting. Pages is static and needs a separate API origin. Vercel assembles `public/` with `scripts/vercel-build.mjs` and provides payment rewrites. Its SPA rewrites do not install the rest of Express.

## Feature inventory

Working means a local check passed or the named UI path is wired as indicated. Broken denotes a reproducible source mismatch. Unreachable means absent from the mounted app. Placeholder denotes explicit demo behavior. External integrations remain unverified.

| Feature | Status | Evidence and limits |
| --- | --- | --- |
| Academy rooms, tasks and cases | Working, structure tested | 67 rooms, 402 tasks and six cases pass validation. No legal accuracy conclusion. |
| Dashboard, paths, practice, sources, profile, progress, cases | Working, wiring only | Root `app.js` dispatches these views. Unlock predicates always return true. Prerequisites are a future feature. |
| Quiz URL restoration | Broken | Compare `syncBrowserUrl` and `restoreFromUrl` in `app.js`. A valid room with `quiz=1` restores the room overview. Starting a quiz also sets the view directly. |
| Account sync, badges, admin console, certificates and rankings | Implemented, unverified | Browser modules, Supabase SQL and Express handlers exist. Cross-store consistency and public certificate lookup UX need testing. |
| ForensiX, StoreShield checks, breach estimator, LexConsent | Working, wiring only | Lazy imports in `App.tsx`. Analysis, reports, saved history and legal outputs need independent review. |
| StoreShield checkout | Placeholder | `AppComplianceScanner.tsx` lines 146–153 explicitly describe a prototype. Do not count this as a payment test. |
| AssetPulse, Telegram, subscriptions and one-time orders | Implemented, unverified | Separate handlers and provider configuration. The worker requires the Node service. |
| Cyber quizzes, rooms/chat, terminal, projects, materials and cases | Unreachable | `QuizView`, `RoomsView`, `TerminalView`, `ProjectsView`, `MaterialsView` and `CaseStudiesView` are outside the five-tool switch. Academy cases remain distinct. |
| Cyber administration | Unreachable | Neither `AdminView` nor `QuizAdminPanel` has a mounted entry. Admin APIs exist separately. |
| Docker startup and Pages parity | Broken in committed configuration | See P1. No live deployment result inferred. |

## Routes and declared access

Paths are relative to the host or Pages project base. Public means no learner session required by the entry handler. A public shell may show sign-in prompts. These are source declarations, not authorization test results.

### Browser and hosting

| GET path or query | Access and destination |
| --- | --- |
| `/`, `/index.html` | Public Academy home |
| `/?view=paths`, `/?path=:pathId`, `/?path=:pathId&module=:moduleId` | Public catalog, path and module |
| `/?room=:roomId`, `/?room=:roomId&quiz=1` | Public room and intended practice state, subject to restoration issue |
| `/?view=quiz`, `/?view=sources`, `/?view=cases` | Public practice, references and cases |
| `/?view=progress`, `/?view=profile` | Public local or signed-out state. Cloud data requires sign-in |
| `/app`, `/app/`, `/app/?view=forensics` | Public ForensiX shell, also the default for unknown tool values |
| `/app/?view=storeshield` or `compliance`, `breach` or `estimator`, `policy-generator`, `assetpulse` | Public tool shells. Saved user data and monitoring operations require Supabase |
| `/app/*`, static assets and `/404.html` | Public where packaged. Express serves built assets then the app shell. Vercel also falls back to Academy for eligible extensionless paths. Pages uses static files and its 404 document. |

### Express

**Prefix every path below with `/api`.** Each method applies to every path in its cell. The inventory counts explicit handlers, excluding automatic HEAD, OPTIONS and static middleware.

| Method | Academy and platform paths in `server.js` | Requirement |
| --- | --- | --- |
| GET | `/health`, `/rooms`, `/curriculum`, `/tasks/room/:roomId`, `/tasks/quiz`, `/legal-rooms`, `/legal-rooms/:roomId`, `/leaderboard`, `/certificates/verify/:no` | Public |
| POST | `/auth/register`, `/auth/login`, `/legal-quizzes/:roomId/answer`, `/legal-tasks/:taskId/answer`, `/tasks/:taskId/answer` | Public entry |
| GET | `/me`, `/progress` | Academy JWT |
| POST | `/progress/attempt`, `/progress/complete-room` | Academy JWT |
| GET | `/admin/summary`, `/admin/users` | Academy JWT, HR or admin |
| POST | `/certificates/issue` | Academy JWT, HR or admin |
| GET | `/admin/console` | Academy JWT, admin |
| POST | `/admin/seed-rooms` | Academy JWT, admin |
| POST | `/create-order`, `/verify-payment` | Supabase bearer. Express mounts all methods but the shared handler dispatches POST |

Cyber bearer means a server JWT or Supabase session resolved to a Prisma user. Cyber admin requires that user's admin role.

| Method | `services/feature-api.js` | Requirement |
| --- | --- | --- |
| GET | `/quizzes`, `/cyber/leaderboard`, `/projects`, `/projects/:slug`, `/cyber/rooms` | Public |
| GET | `/auth/sync` | Cyber bearer |
| POST | `/quizzes/submit` | Cyber bearer |
| GET | `/admin/metrics`, `/admin/projects`, `/admin/quizzes` | Cyber admin |
| POST | `/admin/projects`, `/admin/quizzes`, `/admin/quizzes/:id/questions` | Cyber admin |
| PATCH, DELETE | `/admin/projects/:id`, `/admin/quizzes/:id`, `/admin/questions/:id` | Cyber admin |

| Method | `services/asset-monitor/api.js` | Requirement |
| --- | --- | --- |
| GET | `/asset-monitor/dashboard`, `/asset-monitor/assets` | Supabase bearer |
| POST | `/asset-monitor/domains`, `/asset-monitor/telegram/link-token`, `/asset-monitor/telegram/test`, `/asset-monitor/subscriptions`, `/asset-monitor/subscriptions/verify` | Supabase bearer |
| PATCH, DELETE | `/asset-monitor/domains/:id` | Supabase bearer |
| POST | `/asset-monitor/telegram/webhook` | Telegram webhook secret |
| POST | `/asset-monitor/razorpay/webhook` | Razorpay webhook signature |

### Other runtimes

- Vercel maps the two POST payment aliases to `/api/razorpay?action=create-order` and `/api/razorpay?action=verify-payment`. Both use the same Supabase bearer handler.
- Supabase Edge Function POST `/functions/v1/delete-account` requires a Supabase user bearer when deployed. Hosted Auth, generated REST/RPC and Realtime interfaces are provider services governed by deployed configuration. No live provider inventory was taken.

## Priorities and acceptance criteria

| Priority | Finding and next decision | Evidence required to close |
| --- | --- | --- |
| P0 · release gate | Owner-reported private file and assessment distribution, grading and XP integrity, JWT configuration, payment entitlement, browser rendering, API controls, database policies and dependency concerns remain **NEEDS REVIEW**. No vulnerability tests or dependency advisory scan performed. | Separate defensive review and regression results for each concern. Keep private grading data server-side and require authoritative completion and payment records. |
| P1 · startup | Compare the committed Docker runtime COPY list with `prisma/seed.ts:10`. The seed reads the quiz bank before the server starts. Only materials are copied from data. | Clean Compose build, successful seed and health check. Reconcile any parallel Docker edits first. |
| P1 · publication | Both Pages workflows deploy on main pushes. Deploy copies the content tree, auto-ingest copies only sources and paths and can push generated changes directly to main. | One reviewed artifact, one publisher, generated changes via PR, smoke tests for rooms and cases. |
| P1 · learning access | The eight Cyber components above lack a mounted route. | Decide which views to expose, then test deep links, back navigation and role-specific UI. Preserve existing features pending approval. |
| P1 · content trust | `data/quizData.json` has 100 entries. The first pairs email/social forensics with GuardDuty without context. `auto_drive_pipeline.py` combines fallback topics and extracted material. | Review all 100 separately. Record sources, rights and verification dates. Legal text, commencement and Drive permissions remain **NEEDS REVIEW**. |
| P1 · continuity | Multiple identity, progress and certificate models complicate account reconciliation. | Approve a mapping, backup, reconciliation and rollback plan before consolidation. No migration approved here. |
| P2 · consistency | Root and public copies differ for `app.js`, `styles.css` and `index.html`. Vercel regenerates copies. Quiz links also lose state. | Generate from one source and test direct links, reload and history on each supported base path. |
| P2 · quality gates | CI already runs typecheck, build, syntax checks and two content checks. Root scripts lack test and lint entry points. | Keep existing checks and add repeatable unit, integration, browser and accessibility coverage. |
| P3 · documentation | `docs/ARCHITECTURE.md` covers the older Academy stack. README API availability does not imply menu access. | Document host capabilities, data ownership and the supported learner journey alongside releases. |

### Corrections and limits

The supplied list is a backlog. The reported 11 dependency findings are unconfirmed. CORS and rate-limit middleware already exist in `server.js`. The Cyber quiz component imports a bank, but its presence alone does not establish inclusion in a production bundle. The one-time payment handler already contains order and capture checks. Provider behavior and replay handling remain untested.

## Evidence and handoff

- GitHub main and local HEAD matched at the revision above when checked. Inventory covered 148 tracked files with automated reads, JSON parsing, duplicate comparison and targeted source review. Concurrent working-tree edits are excluded from the baseline.
- `node -v` returned v22.19.0. `node --check server.js` and `node --check app.js` passed.
- `node scripts/validate-room-content.js` passed for 67 rooms, 402 tasks and six cases. `node tests/quiz-types.test.js` passed with 487 question records across four scanned JSON files and zero shape errors. Those records are a different counting unit from tasks.
- `git grep` and `git show` were used to compare route declarations, views, workflows and seed inputs. Static mismatches do not prove a deployed incident.
- No dependency installation, build, typecheck, container launch, database writes, live sign-in, payment, webhook, browser, accessibility, performance, legal or production testing. No CI result claimed.
- **Manual decision** Review this report and approve or amend the Phase 1 scope. No application, schema, content or deployment changes are part of this PR. Stop here pending approval.
