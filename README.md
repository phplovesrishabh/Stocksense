# StockSense

StockSense is a team-based inventory web app for tracking products across warehouses. Managers set up the catalog and review stock adjustments. Warehouse staff receive goods, dispatch orders, and submit physical counts. Both roles work from the same inventory on desktop or phone.

[Open StockSense](https://stocksense-theta-ten.vercel.app/signup)

## How teams work

- **Create a workspace.** Sign up as a manager, verify your email, then confirm the generated four-digit code on the same screen. Your team code is also available in **Staff**.
- **Join a workspace.** Sign up as staff, select an active manager, and enter the code of that manager or an active member of their team. Codes are scoped to a team. The waiting screen shows the request status and lets the applicant withdraw it.
- **Review requests.** The selected manager accepts or declines requests in **Notifications**. Approval gives staff access to that workspace’s inventory.
- **Manage access.** In **Staff**, a manager can find someone by their personal code, put access on hold, resume it, or remove membership. A held member keeps their code. A removed member must request approval to rejoin. Managers can promote an active staff member in **Settings → Team members**.

| Capability | Manager | Active staff |
| --- | --- | --- |
| View dashboard, products, and warehouse stock | Yes | Yes |
| Create warehouses and create or edit products | Yes | — |
| Create and validate receipts and deliveries | Yes | Yes |
| Submit physical counts | Yes | Yes |
| View adjustments | Team’s adjustments | Own submissions |
| Approve or reject adjustments | Yes | — |
| Search and export the ledger, manage staff, configure integrations | Yes | — |

## Inventory workflows

| Workflow | What the app does |
| --- | --- |
| **Catalog** | Search by product name or SKU (Stock Keeping Unit). View quantities by warehouse, units of measure, and reorder thresholds. |
| **Receipts** | Enter the supplier name, choose the destination warehouse, and add products and quantities. A receipt moves through Draft → Waiting → Ready → Done. Validating the ready receipt adds stock at the destination. |
| **Deliveries** | Enter a customer reference and choose a source warehouse. Each selected product shows available stock. Validating a ready delivery deducts stock. If a line is short, validation reports the SKU and requested and available quantities. |
| **Adjustments** | Choose a warehouse and product, enter a physical count and reason, and submit for approval. Approval applies the difference from the recorded count. A stale count requires review. |
| **Dashboard** | Five cards summarize products, low stock, out-of-stock items, pending receipts, and pending deliveries. Pending includes draft, waiting, and ready documents. Managers also see recent activity. On phones, navigation opens as a drawer and activity appears as a list. |
| **Ledger** | Managers can search movements by SKU, product, or transaction reference, open the related document, and export the filtered rows as CSV. |

Receipt and delivery forms keep unfinished entries in the current browser tab for the signed-in user and team. Reopening the form recovers those entries. **Save as Draft** creates a document in the workspace. Stock changes only when the document is validated. The quantity update and its inventory event commit together in PostgreSQL.

### Optional Odoo catalog import

In **Settings → Odoo Integration**, managers can test an XML-RPC connection and use **Save & Sync Products**. The import uses each Odoo product’s internal reference as its SKU and preserves StockSense warehouse quantities and reorder thresholds. The API checks configured teams for a catalog sync every five minutes while it is running.

Hosted HTTPS instances under `*.odoo.com` can be configured in Settings. For self-hosted instances, the server’s `ODOO_HOST` and `ODOO_PORT` must match the configured address. Team connection settings are stored in MongoDB with the password encrypted.

## Run locally

You need Git, Node.js 22.12 or later, a Supabase project, and a reachable MongoDB database. The API connects to MongoDB during startup. The core inventory workflows can run without an Odoo account.

```sh
git clone https://github.com/phplovesrishabh/Stocksense.git
cd Stocksense
npm ci --prefix server
npm ci --prefix client
```

### 1. Configure the environment

Use [server/.env.example](server/.env.example) and [client/.env.example](client/.env.example) as starting points. The two Supabase URLs must refer to the same project.

| File | Variable | Value or purpose |
| --- | --- | --- |
| `server/.env` | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Project URL and private server credential |
| `server/.env` | `MONGODB_URI` | MongoDB connection string for integration settings and audit logs |
| `server/.env` | `PORT`, `ALLOWED_ORIGINS` | Local values are `3001` and `http://localhost:5173`. Multiple allowed origins are comma-separated. |
| `server/.env` | `ODOO_ENCRYPTION_KEY` | Optional stable secret for saved Odoo passwords. The fallback derives a key from the Supabase service-role credential. Re-enter saved credentials after rotating the encryption key. |
| `server/.env` | `ODOO_HOST`, `ODOO_PORT`, `ODOO_DB`, `ODOO_USER`, `ODOO_PASSWORD` | Optional server-side Odoo configuration. Environment credentials are a fallback for the legacy workspace. |
| `client/.env.local` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Supabase project URL and public client key |
| `client/.env.local` | `VITE_API_BASE_URL` | `http://localhost:3001/api/v1` locally |

Keep private credentials in server environment variables. Vite embeds its client variables in the browser build.

### 2. Prepare Supabase

1. On a fresh database, apply [migrations 001 through 005](supabase/migrations) in numeric order. On an existing database, back it up and apply only the outstanding migrations. When upgrading from before 003, stop the old API and scheduled jobs during the transition. Migration 003 groups existing accounts and inventory into a shared legacy workspace. Review its membership before opening public signup.
2. Enable email/password signup and email confirmation. The signup and recovery screens expect a six-digit code. Configure the confirmation and password recovery email templates to include `{{ .Token }}`. For public signup, configure a production SMTP sender.
3. If you enable profile photos, provision the `avatars` storage bucket and the upload policies required for signed-in users. See the [bucket setup script](server/setup_avatars_bucket.js).

### 3. Start the website and API

Run each command in a separate terminal from the repository root.

```sh
npm run dev --prefix server
```

```sh
npm run dev --prefix client
```

Open the [local website](http://localhost:5173). To check the backend independently, visit [API health](http://localhost:3001/health). The server uses Node’s built-in watch mode during development.

## How the code fits together

| Location | Responsibility |
| --- | --- |
| [Client features](client/src/features) | React 19 screens for accounts, inventory, staff, and settings. Vite, React Router, Zustand, Tailwind CSS, and Radix Dialog support the UI. |
| [Client libraries](client/src/lib) and [hooks](client/src/hooks) | Supabase Auth, authenticated API requests, quantity and reference formatting, live updates, and refresh on reconnect. |
| [API routes](server/routes) and [controllers](server/controllers) | Express verifies the signed-in user and active team membership. Inventory requests operate in that team’s scope. |
| [SQL migrations](supabase/migrations) | PostgreSQL stores membership, inventory documents, stock levels, and transactional inventory events. Functions handle team enrollment, approvals, and stock validation. |
| [Server services](server/services) and [audit model](server/models/AuditLog.js) | Odoo settings and scheduling, stock operation calls, and MongoDB operational audit records. The ledger combines MongoDB records with PostgreSQL inventory events. |

The browser uses **Supabase Auth** for signup, sign-in, and password recovery. It also calls Supabase functions for membership requests and decisions. The Express API uses the prefix `/api/v1` and expects a bearer token on protected routes. Examples include `GET /dashboard`, `GET /products/search?q=...`, `POST /receipts/:id/validate`, and the manager-only `GET /ledger`. See the [route definitions](server/routes) for the complete list.

## Verification

Run these checks from the repository root:

```sh
npm test --prefix server
npm run lint --prefix client
npm run build --prefix client
```

The [server tests](server/tests) exercise team isolation, staff management, stock operations, and catalog sync using isolated fixtures.

In the December 3, 2026 live check, a manager approved a staff member’s join request. The staff member created a receipt for three units, the manager validated it, and both accounts then saw three units in stock. Both roles also signed in through the website and opened the product catalog. The accounts had pre-confirmed email addresses, so signup confirmation and password-reset email delivery still need an inbox test.

## Deployment

Vercel serves the website and Render Free runs the Express API. The first inventory request after an idle period can take about a minute while Render wakes the API. Scheduled Odoo imports pause while the service sleeps. [Render Free hosting details](https://render.com/docs/free)

1. **Create the API on Render.** Create a Blueprint from this repository using [render.yaml](render.yaml). It selects the Free plan, installs dependencies in `server`, starts the API with `npm start`, and checks `/health`. Enter `MONGODB_URI`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` in the Blueprint form.
2. **Connect MongoDB Atlas.** In the Render service, open **Connect → Outbound**. Add the listed ranges to the Atlas project’s **IP Access List**. Once they are active, retry the deployment if startup failed and check that the health endpoint returns `{"status":"ok", ...}`. [Live API health](https://stocksense-api-5bcr.onrender.com/health)
3. **Deploy the website on Vercel.** Select `client` as the project root, run `npm run build`, and publish `dist`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the same Supabase project as the API. Set `VITE_API_BASE_URL` to the public API URL with the `/api/v1` suffix. The live site uses `https://stocksense-api-5bcr.onrender.com/api/v1`. Redeploy after changing a Vite variable so the new value reaches the browser.
4. **Connect the frontend domain.** Use the public frontend origin for the Blueprint’s `ALLOWED_ORIGINS` and the **Site URL** in Supabase Auth. Test signup confirmation and password recovery from that domain with a mailbox you can check.

## Project references and credits

The [product requirements](StockSense_PRD.md), [architecture design](StockSense_SAD.md), [UI design](StockSense_UIUX.md), and [development plan](StockSense_DevPlan.md) record the original design and planned scope. Use the implementation and migrations for current behavior.

The interface adapts the Sheen design by Kedhareswer Naidu. Its [MIT notice](client/public/sheen/LICENSE.txt) accompanies the bundled assets. The server package declares ISC. The repository does not currently include a project-wide license file.
