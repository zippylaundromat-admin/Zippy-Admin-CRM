# Zippy Admin & CRM

An isolated React + Vite foundation for the Zippy admin panel and CRM. This project is separate from `zippy-laundry-web`, the Flutter Customer App, and the Flutter Partner App. `/login` uses Supabase Auth for Admin and preserves the existing CRM demo. Super Admin Parts 1–3 include operations, staff, inventory, expenses, offers, franchise royalties, reports, permissions, audit logs, and settings. Admin Services & Pricing uses Supabase; the remaining business modules retain their existing demo behavior.

## Supabase connection foundation

Only this repository targets the existing project `nriywprdmcgqxkukrkla`.

1. Copy `.env.example` to `.env.local` in this directory.
2. Set `VITE_SUPABASE_PUBLISHABLE_KEY` to that project's publishable key from Supabase Project Settings → API Keys. The URL is already specified in the template.
3. Run `npm run check:supabase`. Optionally pass a Vite mode, for example `npm run check:supabase -- production`.
4. Restart the dev server after environment changes. For hosting, configure these same variables in this app's build environment and rebuild.

`.env` and `.env.*` are ignored except for the key-free `.env.example`; do not commit local credentials. Vite's `VITE_*` values are visible in browser builds, so only a publishable key belongs here. Never use a secret key, service-role key, database password, or management token. Database access still depends on existing permissions and RLS policies; this setup does not change or audit those policies. See [Supabase client initialization](https://supabase.com/docs/reference/javascript/initializing).

`src/lib/supabase/client.ts` provides the lazy singleton `getSupabaseClient()` shared by Admin Auth and Services. Configuration rejects other project URLs and non-publishable keys. Session persistence and automatic token refresh are enabled; URL-session detection remains disabled. CRM retains its own demo workspace marker and does not use this Auth client.

### Admin authentication

Admin signs in as `admin@gmail.com` through Supabase `signInWithPassword`. Protected routes validate the Auth user and the read-only `admin_session()` RPC, which requires the active, protected, global `super_admin` membership. A demo workspace marker cannot open Admin routes. Sessions restore after refresh, refresh tokens automatically, and end through **Sign out** in the Admin profile menu. Sign-out uses local scope so other device sessions are not revoked. Remember me continues saving only the sign-in identity, independently of Supabase session persistence.

The operator-only `scripts/bootstrap-super-admin.mjs --apply` creates a missing Auth identity using an Auth Admin key held only in process memory, then applies `20261207130000_bootstrap_super_admin.sql` transactionally. It never automatically resets an existing user's password. The bootstrap creates a protected role, active global membership and all supported Admin-workspace permissions, including global catalogue and content management. It leaves RLS and CRM/Partner permission grants unchanged and records the migration. No privilege-granting endpoint is exposed to browsers.

**Fill Admin is local-development only.** The initial unique credential is in Git-ignored `.env.development.local`, mode `0600`, under server-only `DEV_ADMIN_EMAIL` and `DEV_ADMIN_PASSWORD`. These names must never have a `VITE_` prefix. A Vite development-only endpoint returns them on demand only to same-origin requests on loopback connections; credentials are not compiled into browser bundles. Production and preview have neither this endpoint nor the Fill Admin button. Restart `npm run dev` after changing this configuration. The normal production form requires manually entered Admin credentials. Fill CRM and Forgot Password remain their existing demo flows.

The Auth identity, protected role and global Admin membership were provisioned on 7 December 2026. Bootstrap metadata was inspected; sign-in/session/logout tests, type checks and builds were not run for this Auth change, as requested.

### Admin Services & Pricing

`/catalogue` and its details use `public.services` through the Admin-only `ServicesProvider`. The live catalogue starts empty and never falls back to seeded service records. Existing demo order snapshots and the separate CRM demo are retained. The local Admin order commands receive the fetched catalogue without recalculating prior orders; converting those commands into production order writes is outside this change.

The service record contains code, name, category, description, billing unit, common price in paise, minimum quantity, turnaround in minutes, status, image path and timestamps. The UI continues showing INR and hours. Categories come from saved services, with manual entry available. Prices apply across all branches. The former local branch-availability/extras editor is replaced by a common-pricing description.

Services uses the same **Supabase browser session on this origin** as the real Admin login. Its browser client never creates staff memberships, accepts management tokens or uses a privileged key. Without an authorized session, mutations remain disabled. `catalog/manage` at global scope permits service changes; `content/manage` is additionally required for image uploads under the unchanged storage policies. Service RLS uses the existing `private.has_permission` function. Updates/deletes compare `updated_at` to reject stale records, and inactive services referenced by orders or coupons cannot be deleted.

Image selection compresses JPEG/PNG/WebP to WebP, targeting 100–150 KB with a hard 300 KB output cap and maximum dimensions of 800 × 800 pixels, preserving aspect ratio. Smaller images are not inflated. New images use `public-assets/services/<service UUID>/<image UUID>.webp`. The database validates the stored WebP object's MIME type and byte size before accepting its path. Published previous images are retained to avoid removing shared/historical assets; failed uploads are cleaned up only when confirmed unreferenced. Bucket limits and unrelated bucket policies are unchanged.

Migration `supabase/migrations/20261207120000_common_services.sql` was validated transactionally and applied on 7 December 2026. It deliberately aborts if the inspected empty legacy catalogue has acquired data or references. It rewires order/coupon foreign keys, quotes and order finalization, snapshots the agreed minimum quantity, preserves existing financial snapshots and replaces the two legacy tables with read-only, security-invoker compatibility views. It never uses `DROP ... CASCADE`. Existing authenticated roles gain only column-scoped service writes subject to RLS; protected fields are not browser-editable.

Before applying to another matching database, generate a rollback-only validation script with `node scripts/validate-services-migration.mjs /tmp/services-validation.sql`, review it, and execute it through an authorized CLI connection. It exercises common quotations at two branches, order placement, immutable prices after repricing, referenced-record deletion protection and unauthorized write denial. All validation fixtures roll back. Do not rerun this pre-migration script after the migration is applied.

`node scripts/check-services-schema.mjs` checks the installed API version and required columns without changing data. The deployment workflow runs this gate before building and requires repository variable or secret `VITE_SUPABASE_PUBLISHABLE_KEY`; the URL is pinned to the existing project. An authorized staff-session CRUD/image check remains required before the first frontend rollout. At migration time there were no production staff memberships, services, orders or order lines; none were created or seeded by this change.

The `check:supabase` check initializes that same client, reads Auth settings to verify key acceptance, and sends an OPTIONS request to verify Data API reachability. This project's Data API OpenAPI document requires a secret key, so the check leaves that restriction intact. It reports HTTP status only and exits nonzero on missing configuration, invalid credentials, or connection failure. It does not read table rows, authenticate demo users, mutate data, run migrations, or change schema, policies, storage, or other projects. Success verifies API reachability and key acceptance, not table permissions or module readiness.

## GitHub Pages static deployment

The app is configured for **`/Zippy-Admin-CRM/`**, including the exact capitalization. Vite assets and React Router use the same base path. Local development is at `http://localhost:5174/Zippy-Admin-CRM/`; production preview is at `http://localhost:4174/Zippy-Admin-CRM/`.

1. Run `npm ci` and `npm run build`. Publish **`dist`**, not the source directory.
2. In GitHub repository **Settings → Pages → Build and deployment → Source**, select **GitHub Actions**.
3. The existing `.github/workflows/deploy.yml` builds and deploys on pushes to `main`, or through **Run workflow**.
4. Open `https://<owner>.github.io/Zippy-Admin-CRM/login`. Check a direct Admin URL such as `/Zippy-Admin-CRM/orders` and a CRM URL such as `/Zippy-Admin-CRM/crm/orders`, including refreshes. Admin routes retain the existing sign-in requirement.

The build generates `404.html` from the compiled app entry, so Pages can load direct routes with their original path, query and hash intact. GitHub returns HTTP 404 for these fallback document requests even though React renders the route. All scripts, styles, fonts, favicon and the imported login image use repository-prefixed URLs. `.nojekyll` is also generated. Keep both files in the published artifact.

Admin authentication and Services & Pricing require the configured Supabase backend. The remaining modules retain their existing demo business behavior. Services uses production storage for authorized image saves; CRM demo credentials do not grant production access.

## Local development

From this directory:

```sh
npm install
npm run dev
```

Development URL: `http://localhost:5174/Zippy-Admin-CRM/`. The port is fixed so this project does not silently use the customer website’s port. If it is occupied, stop the admin server you own or supply an explicit alternative with `npm run dev -- --port 5175`. Production preview is configured for port 4174.

Available commands:

- `npm run dev`: development server.
- `npm run typecheck`: strict TypeScript checks.
- `npm run lint`: existing Oxlint configuration.
- `npm run build`: TypeScript validation and Vite production output in `dist`.
- `npm run preview`: serve a previously built bundle.

Dependencies were installed and source/configuration reviewed. Tests, type checks, builds, and browser verification were not run for this setup, as requested. Responsive foundations are configured; pixel comparison and device verification remain for later screen implementation.

## Structure

```text
src/
  app/                      Application entry and composition
  components/
    layout/                 AppLayout and responsive Container
    ui/                     Button, Surface, BrandMark, BrandLockup, Icon, TextField, Dialog
  features/
    starter/pages/          The preserved minimal starter
    auth/pages/             Login page, components, hooks, demo data, validation, styles
    dashboard/pages/        Dashboard, demo order data, accessible SVG charts
    customers/pages/        Customer directory, profiles, add/edit forms
    orders/pages/           Reserved for future order screens
    branches/pages/         Multi-branch directory, detail views and franchise forms
    team/pages/             Reserved for future staff screens
    reports/pages/          Reserved for future reporting screens
    settings/pages/         Reserved for future settings screens
  features/catalogue/       Service/item rates, units, turnaround and forms
  features/admin/           Shared admin shell, context, demo state and styling
  components/admin/         Shared tables, fields, badges, metrics and previews
  routes/                   Router and typed URL constants
  assets/
    brand/                  Future project-owned branding assets
    icons/                  Future shared icons
    images/                 Future project-owned images
  theme/                    Tailwind entry, design tokens, global foundations
  types/                    Future shared domain types
  utils/                    Shared pure helpers
```

Create each new screen inside its feature, for example `features/customers/pages/CustomersPage.tsx`. Keep feature-owned components, hooks, data, and types alongside that feature as they become necessary. Promote a component to `components/` only when it is shared. Use `@/` imports consistently; Vite and TypeScript share this alias.

## Routing

`/` renders the minimal starter with a link to `/login`. `/login` renders the shared form for real Admin authentication and the unchanged CRM demo. Unrecognised URLs render a small starter-state message with a working link home. Browser history routing uses real URLs; static hosting must rewrite non-asset requests to `index.html`.

Registered Part 1 URLs (preserved):

- `/dashboard`: overview, KPI queues, charts, tasks and order previews.
- `/branches` and `/branches/:id`: multi-branch directory, branch details and franchise information.
- `/customers` and `/customers/:id`: customer directory, profiles, notes and order history.
- `/catalogue` and `/catalogue/:id`: service/item catalogue, pricing units, rates and turnaround settings.

Part 2 adds `/orders`, `/orders/new`, `/orders/:id`, `/orders/:id/tags`, `/billing`, `/billing/:id`, `/delivery`, `/delivery/:id`, `/payments`, `/payments/collections`, `/payments/:id`, `/wallet`, and `/wallet/:id`. Billing detail IDs refer to orders; wallet detail IDs refer to customers.

`/staff` (the team route), `/reports`, `/settings`, and the remaining Part 3 admin modules are now implemented. The separate CRM workspace is available at `/crm/dashboard`, with its own Orders, Collections and Tasks routes. Admin navigation and screens remain separate. Shared login automatically opens the workspace for the selected demo account.


## Design foundations

`theme/tokens.css` is the source of truth for Tailwind theme tokens:

- Sky blue: `#008ACB` (`primary`); dark blue: `#006B9E`.
- Vibrant pink: `#E83E83` (`accent`), with contrasting text and hover tokens.
- Canvas: `#F6FAFD`; white surfaces; shared border, ink, and muted text colours.
- Plus Jakarta Sans Variable is bundled locally through Fontsource; no external font stylesheet is required.
- Shared spacing uses Tailwind’s four-pixel base scale, relative typography, consistent radii, shadows, and a fluid page gutter.
- Responsive breakpoints: 640, 768, 1024, 1280, and 1536 pixels, with mobile-first styles and a 1440-pixel content container at the default text size.

Reusable foundations include accessible button variants, a surface component, a responsive container, a skip link, keyboard focus rings, reduced-motion handling, and an opt-in horizontal scroll region for future dense tables. Keep content shrinkable and use `minmax(0, 1fr)` for future grids. Give scrollable table regions accessible names and keyboard focus when they are introduced.

Strict TypeScript is enabled for app and tooling: strict null checks, unchecked-index protection, exact optional properties, explicit override checks, unknown catch variables, and unused/fallthrough checks.

## Reference documentation

- [Tailwind CSS with Vite](https://tailwindcss.com/docs/installation/using-vite)
- [React Router](https://reactrouter.com/7.18.7/start/declarative/installation)

## Common login

Open `http://localhost:5174/Zippy-Admin-CRM/login` after `npm run dev`.

The page preserves the responsive laundry hero, common Admin + CRM identity input, password visibility, Remember me, validation, loading/error states, recovery preview and accessible dialogs. Successful Admin authentication opens `/dashboard`; the CRM demo opens `/crm/dashboard`. The existing starter stays at `/`.

Workspace credentials:

- Admin: `admin@gmail.com`, with its real Supabase password. No public Admin password or demo aliases are accepted.
- CRM: `crm@gmail.com / 12345`, unchanged public demo credentials.

Use **Fill Admin** only on localhost in development; it fills the server-only local credential without signing in automatically. **Fill CRM** retains its existing demo behavior. Empty or malformed fields receive inline errors and focus. Remember me stores only the successful sign-in identity in `zippy.admin.remembered-identity.v1`; Supabase separately persists the Admin session until sign-out. The form does not persist passwords.

Forgot password is unchanged: it previews recovery instructions, sends no messages and changes no passwords. Help, privacy and terms remain keyboard-accessible dialogs. Admin credentials are submitted to Supabase Auth; CRM credentials remain local.

Hero asset: `src/assets/images/login-laundry-hero.jpg`, generated with the built-in imagegen tool, then converted to JPEG for the website. The original generation prompt is recorded in the adjacent `login-laundry-hero.source.json`. No Customer App, Partner App, or customer website assets were changed.

For this login update, tests, type checks, production builds, and browser/device verification were skipped as requested. Source was reviewed and formatted; no pixel-comparison baseline was supplied.

## Super Admin Part 1 — static demo

The business flows described below originated as a static demo. Admin routes now require real Supabase Super Admin access; the former demo Admin account no longer grants access. CRM demo sign-ins cannot open the Admin workspace.

`AdminProvider` owns in-memory branches, customers, catalogue entries, orders, reminders, profile name and notifications. Navigation among admin routes retains edits. Reloading or leaving the admin route tree (for example, returning to Login) recreates the samples. The profile menu has a confirmed Reset demo action. No admin business data is saved to browser storage; the existing Login Remember Me behavior remains independent.

The sidebar collapses on desktop and opens as an accessible drawer on smaller screens. The shell includes breadcrumbs, record search, branch scope, scoped notifications, profile editing, a workspace guide and feedback messages. Parts 1–2 destinations are now shown; unbuilt modules stay out of navigation.

The dashboard calculates today’s orders, pending orders, work in progress, due-today orders, ready orders, deliveries, unpaid bills and today’s collections from demo records. Each KPI selects its matching order queue. Charts switch between 7 and 30 days, respect branch scope, and include accessible text/data alternatives. In Part 2, collection values use successful cash payment dates less original-method refunds, excluding wallet redemptions; billed values use the demo invoice issue event (or creation date for imported issued invoices). Dates and daily boundaries use Asia/Kolkata. Figures do not represent real business activity.

Order previews are shared by dashboard queues, notifications and customer history. Advance demo stage updates the status and related summaries; branch drop-off orders skip out-for-delivery. Record demo collection settles the remaining balance once and updates the current day’s collections. Part 2 now adds demo invoice issuance, explicit payment/refund records, printable documents and dedicated order/finance screens. No dispatch, gateway or real payment takes place.

Branch records support company/franchise ownership, manager contacts, GSTIN, opening date, royalty percentage, paused/active state and address. Customer records support home branch, contact, segment, status, address and care notes. Part 2 connects wallet figures to the local ledger and its top-up, refund and adjustment actions. Catalogue records support kg/piece/item units, base INR rates, minimum quantities, availability and turnaround in hours. The catalogue is global regardless of branch selection. Editing catalogue prices does not reprice historical order snapshots.

Directories support search, filters and CSV exports of matching records. Tables support column sorting where offered, pagination, adjustable page sizes and keyboard-focusable horizontal scrolling. Branches additionally have card/table view switching. Forms use associated labels, native required/type/range constraints, trimmed-text checks and duplicate code/contact feedback. CSV exports escape formula-like text; all data is fictional.

Source was reviewed and formatted for Part 1. Tests, TypeScript checks, builds, browser tests and device/pixel comparisons were skipped as requested. No changes were made to Customer App, Partner App, the customer website or backend files.

## Super Admin Part 2 — orders, operations and money flow

The existing admin layout and Login remain. Operational records live in the same `AdminProvider`, so updates are retained across admin routes and reset when the workspace is reloaded, exited or explicitly reset. No backend, Supabase, bank, payment gateway, messaging or rider API is used.

### Screens and URLs

- `/orders`: branch-scoped searchable/filterable order book, KPI counts and CSV export.
- `/orders/new`: active customer/branch/service selection, multiple service lines, kg/piece/item quantities, catalogue minimums, fixed/percentage discounts with reasons, additional charges, due date, address, notes and bag count.
- `/orders/:id`: immutable pricing/contact snapshots, history, payment action, cancellation, manual tracking, invoice and assignment links.
- `/orders/:id/tags`: unique human-readable bag and individual piece/item tags; kg services get batch tags. Native print supports saving the tag sheet as PDF. There is no barcode/scanner integration.
- `/billing` and `/billing/:id`: draft/issued invoice register, status and dues, issue-demo-invoice action, service/rate snapshots, attempts, refunds, native print/save PDF, and explicit collection/refund actions.
- `/delivery` and `/delivery/:id`: pickup/delivery board, mock rider roster and workload, assignment/reassignment forms, schedule windows, route start, handover completion, failed attempts, cancellation and event history.
- `/payments`: searchable/filterable successful, failed and cancelled payment attempts, refund history, details and CSV exports.
- `/payments/collections`: overdue/today/upcoming collection queue with partial or full recording.
- `/payments/:id`: attempted amount, result, original reference, order/wallet links and capped refund action for successful order receipts.
- `/wallet` and `/wallet/:id`: customer wallet directory, cross-branch running ledger, top-ups, administrative credit/debit adjustments, linked payments/refunds, type filters and CSV export.

### Transaction rules

Order line rates, names, units and customer/branch details are captured on creation. Catalogue edits do not change them. New orders start Pending with a draft invoice. Discounts apply to service subtotal; additional charges are separate. Taxes are not configured, and all invoices are clearly labelled fictional demo documents, not legal tax invoices. PDF saving is handled by the browser print dialog; the app does not claim to generate or send a legal invoice.

Quantities respect catalogue minimums; kg uses 0.1 increments (up to 1000 kg/line), and piece/item counts are whole numbers (up to 100/line). Up to 20 distinct services and 20 bags are allowed. Due dates respect the longest selected catalogue turnaround and remain within 30 days. Totals and transaction amounts use rounded two-decimal INR values, with comparisons made at paise precision.

Cash, UPI, Card, Bank transfer and Wallet are demo methods. Online methods can simulate Succeeded, Failed or Cancelled. Only success changes order/ledger balances. Payments cannot exceed outstanding dues; wallet payments cannot exceed the wallet balance. Partial payments remain traceable as separate receipts. The existing Part 1 quick-collection action now records a full Cash receipt rather than silently overwriting a paid total.

Refunds link to one successful order payment and cannot exceed that receipt’s unrefunded balance. Wallet payments must return to the wallet. Original-method refunds reduce net cash collections; wallet refunds retain cash and credit the customer ledger. Refunded amounts remain separate from gross paid amounts and do not reopen invoice dues. Full cancellation voids the order’s invoice and zeroes the collectable balance, but any captured funds require an explicit refund action. Pending/in-progress orders can be cancelled; active assignments are cancelled alongside the order.

Successful wallet top-ups create both a cash receipt and a matching ledger credit. Failed/cancelled top-ups leave funds unchanged. Wallet redemptions are not new cash collections. Opening balances and administrative adjustments are also not new cash receipts. Debits cannot overdraw an account. Running balances are computed over the complete customer ledger before search/type display filters; wallet detail deliberately ignores branch scope so the full balance remains reconcilable. Wallet directory scope uses the customer’s home branch. General customer edits preserve the finance-controlled wallet balance.

Financial commands use the current shared state and stable request IDs so repeated submissions do not create duplicate orders, payments, refunds or ledger movements. Every transaction validates its current balance/cap again before committing. All movements are fictional and immediate; nothing is sent externally.

### Delivery behavior

Available riders must belong to the active order branch and remain within capacity. Each order can have only one active task of a given kind. Pending pickup orders can receive pickup tasks; Ready or manually dispatched orders can receive delivery tasks. Branch drop-offs do not require riders. New tasks are scheduled within 14 days; a future-dated task cannot start yet. A branch without a rider in this fixed sample roster has no available assignment target; roster/staff management is not part of this delivery preview.

Scheduled tasks can be reassigned. Starting delivery sets the order Out for delivery; completing pickup sets it In progress; completing delivery sets it Delivered. A delivery with an unpaid balance requires explicit acknowledgement or collection first. Failed/cancelled deliveries return the order to Ready for a new attempt. Active assignments own their progress; manual order advancement is blocked while one is open. There are no maps, GPS, route optimization or real rider messages.

### Integration and verification

Dashboard and branch collections now derive from the payment/refund register. Wallet redemptions are excluded from net cash; successful top-ups count as cash inflow. Charts account for negative net-collection days and invoice issuance. Multi-service orders show a service-line count in existing summary tables; service-mix charts classify each order by its primary service. Customer profiles link to the current wallet ledger. The shared order preview retains its original actions and adds full-order/invoice links. Existing records and Login remain available.

Validation performed for Part 2: `./node_modules/.bin/tsc --project tsconfig.app.json --noEmit` passed; source was reviewed and formatted. Tests, production builds, browser tests, print-output checks, real-device checks and pixel comparisons were skipped. Only `zippy-admin-crm` was modified; Customer App, Partner App, the customer website and backend files were untouched.

## Part 3 — remaining admin modules

Registered routes: /staff, /staff/:id, /staff/payroll/:id; /inventory and /inventory/:id; /expenses and /expenses/:id; /offers and /offers/:id; /franchise and /franchise/:id; /reports and /reports/:kind; /permissions and /permissions/:id; /audit-logs and /audit-logs/:id; /settings.

Each feature has its own folder. Shared schema-driven directories provide search, status and branch filters, sorting, pagination, exports, detail views and validated add/edit dialogs. Reports add linked register views and labelled charts drawn from actual current demo records. All Part 1–2 screens and Login remain available.

Staff records reference editable role policies. Attendance is unique per person/date and validates same-day times. Leave requests validate overlaps and cannot be approved over present attendance. Salary snapshots capture base salary, allowances, manual deductions and calendar-day absence/unpaid-leave deductions without double counting the same date. A salary payout creates one linked Paid expense; it is not a bank transfer or statutory payslip.

Inventory opening units and branch are fixed once created. Subsequent receipts, consumption and counted-stock adjustments require a reason and cannot overdraw stock. Stock valuations use current unit costs and are estimates. Expense requests move Draft/Pending → Approved/Rejected → Paid through explicit demo decisions; paid records are locked, and rejected requests can be edited/resubmitted.

Offers validate branch/date scope, minimum subtotal, fixed/percentage discount, cap and usage limit. Preview is read-only; recording a simulated use increments the usage history once. It does not apply a coupon to an existing order or change invoice balances.

Franchise estimates use monthly successful Order receipts across payment methods less all order refunds, excluding wallet top-ups. Generated statements freeze the base/rate/amount. Partial royalty receipts cannot exceed the remaining assessed due and do not become another order payment. This is a demo assessment rule, not a contractual/tax calculation.

Permissions provide editable per-module View/Manage policies, staff role assignment and an access simulator. Built-in Super Admin is protected. This is not production authorization: the static preview remains directly accessible, and policies do not silently disable existing Parts 1–2 actions.

Audit records show before/after changes from all three parts. They are read-only in the UI, with branch/module/date/actor search and CSV export. Parts 1–2 snapshots include up to twelve changed records per collection. The log is local and not tamper-proof. Reset demo also resets Part 3 and retains a new reset/change event.

Settings save organization contact details, table density, inventory alert visibility, notification preferences and the printed invoice footer note. Density affects the admin tables; the note appears on invoice views. Email/summary preferences are demo values only, with no delivery service. INR and Asia/Kolkata remain fixed to match existing financial/date behavior.

Reports distinguish net cash collections, paid expenses, cash movement and current dues. Cash movement is not accounting profit. Inventory reports show current stock; salary and royalty reports use whole months. No bank, backend, Supabase, email or other external integration was added. Business data is in memory and resets on exit/reload/reset.

Part 3 verification: TypeScript-only no-emit check passed. No Python or formatting commands were used. Tests, builds, browser/device checks and pixel comparisons were skipped. Only zippy-admin-crm was modified.

## Separate CRM workspace

CRM routes are `/crm/dashboard`, `/crm/orders`, `/crm/collections` and `/crm/tasks`; `/crm` redirects to its dashboard. The CRM has its own navigation rail, responsive mobile bottom navigation, branch/date/search controls, overview, work queue, follow-up worklist and collections desk. Order detail, processing updates, task creation/completion, partial collections, receipt history, notifications and profile/sign-out use local demo interactions. Date ranges end on the selected India calendar date; tasks can be scheduled up to 30 days ahead. Gross collection totals exclude wallet receipts and do not subtract refunds.

The CRM reuses the validated operations reducer with its own mounted provider instance. Leaving a workspace or reloading resets that workspace’s demo data; Admin and CRM samples are not synchronised across navigation. Both public demo sign-ins remain client-side previews. Workspace routes now require the matching public demo workspace marker. No real authentication, emails or money movement is connected. Passwords are not persisted.

CRM source lives in `src/features/crm/` with a separate root in `src/app/CrmRoot.tsx`. CRM styles are scoped to CRM classes; the Admin UI is preserved. TypeScript was checked with `tsc --project tsconfig.app.json --noEmit`. Tests, builds and browser execution were skipped for this change.

## CRM Part 2 — customers, order book, billing and tracking

CRM-only feature folders are `src/features/crm/customers`, `orders`, `billing` and `tracking`. New routes:

- `/crm/customers` and `/crm/customers/:id`: searchable customer directory, type/status filters, add/edit forms, contact details, wallet/dues summary and full order history.
- `/crm/orders/new`: customer lookup and inline creation, processing branch, pickup/drop-off, multi-service kg/piece/item selection, quantity/rate previews, fixed/percentage discounts with reasons, extra charges, turnaround-aware due date, bag count and notes.
- `/crm/orders/:id`: saved customer/rate snapshot, services, financial summary, payment recording, cancellation, stage controls and history. Existing `/crm/orders` and dashboard quick views are preserved and link to the full record.
- `/crm/orders/:id/tags`: human-readable bag tags, individual piece/item tags and a single batch tag for each weight service; type filters and native print/save controls.
- `/crm/billing` and `/crm/billing/:id`: searchable invoice register, draft/due/paid/void filters, issue invoice action, saved invoice charges, payment/refund history, payment recording and native browser print/save PDF.
- `/crm/tracking` and `/crm/tracking/:id`: searchable status board, milestone display, order events, route/rider summaries and validated forward updates. Active assignments use the existing route/OTP/customer handover/branch receipt commands. Pickup photo selection retains its filename only; no file is uploaded or stored. Cancelling an order does not automatically refund prior payments.

CRM lists follow the existing branch/date/search controls; the customer directory includes all joining dates and profiles include that customer's complete order history. Detail and creation pages hide list-only search/date controls. Creating an order resets the list date/search and selects its processing branch, then opens its detail route directly. Invoices and tags have CRM-scoped print styles; invoice print is disabled for drafts/void orders and cancelled tags are marked void. Browser save-as-PDF is supplied by the operating system, not a PDF export service.

All state remains in the CRM's mounted demo provider, using the existing validated pricing/finance reducer. No Admin UI, Flutter, customer website or backend files were changed for this part. TypeScript `--noEmit` passed; tests, builds and browser checks were skipped.

## CRM Part 3 — branch operations and demo access

New CRM routes are `/crm/delivery`, `/crm/payments`, `/crm/wallet`, `/crm/expenses`, `/crm/staff`, `/crm/inventory`, `/crm/offers` and `/crm/reports`. Existing `/crm/collections` remains connected to payment receipts and outstanding dues. Each module has a dedicated CRM feature folder and retains the CRM rail, cards, tables, typography and blue/pink visual language. Mobile navigation includes an All Modules dialog behind More.

Essential workflows include eligible-order pickup/delivery assignments, same-branch rider reassignment, route failure/cancellation reasons, payment history and capped refunds, wallet top-ups and signed adjustments, draft/submit/approve/reject/pay expenses, same-day attendance updates, leave requests/decisions, stock receipts/consumption/counts and ledger, branch offers and validated usage simulations. Offer simulations consume a demo use without changing existing invoices. Reports cover orders, net cash receipts/refunds, expenses, current stock and attendance, with branch comparisons and scoped CSV exports. Stock quantities retain their units and are not summed across units.

### Demo role and branch access

CRM credentials remain `crm@gmail.com / 12345`. Its non-secret workspace marker stays in sessionStorage (with an in-memory fallback). Returning to Login or signing out clears it; mismatched workspace and unauthenticated CRM routes redirect to Login. Real Admin access uses Supabase Auth independently. Admin UI and the existing business state providers are preserved.

The CRM profile menu explicitly provides a role/branch simulator for checking demo access:

| Profile | Assigned branches | Demo capabilities |
| --- | --- | --- |
| Branch Manager (default) | BR-001, BR-002 | All CRM modules and workflows, expense and leave approval |
| CRM Executive | BR-001 | Operational customers/orders/billing/tracking/delivery/payments/collections, attendance/leave requests, stock and tasks; no expense/leave approval or direct wallet adjustments |
| Finance Executive | BR-002 | Billing, payments/refunds, wallet, expenses/approval and tasks; view operational records and permitted reports; no delivery, staff, inventory or offer routes |
| Read-only Viewer | BR-001 | Scoped read-only CRM views and permitted report exports; business mutations blocked |

Route gates, filtered context data and mutation wrappers enforce these demo profiles. Branch selector options are derived from fixed profile assignments. Direct IDs for other branches are unavailable, writes recheck role/record/branch ownership, and reporting categories/exports respect their source-module permissions. Global offers are visible within authorised branches but cannot be edited from CRM. Financial action wrappers also limit wallet spending to the visible assigned-branch balance. Role changes remount page content to discard stale record dialogs; non-sensitive CRM task data stays in memory and is re-filtered for each profile.

This is client-side demo enforcement, not production authentication or a security boundary: the profile simulator is intentionally available to demonstrate policies, and all records are mock data. No backend, API, real email, money movement or live attendance/location tracking is connected. Workspace changes and reload reset demo business data. TypeScript was checked using `tsc --project tsconfig.app.json --noEmit`; no tests, builds or browser execution were run.
