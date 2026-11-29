# Crestview Underwriting Desk

An assistive life-underwriting operations workspace for the fictional Indian life insurer **Crestview Life Insurance** across **Bancassurance**, **Direct Online**, and **Agency** channels. It helps underwriters, operations coordinators, the Chief Underwriting Officer (CUO), and admins triage medical requirement waivers pending reinsurer approval, queue pre-approved appointment nudges, and verify extracted lab values against source PDF citations.

**Assistive use only.** Nothing in this system approves, declines, or loads a policy, and nothing is transmitted automatically to external policy or messaging systems. A qualified human underwriter verifies and releases every action.

## Architecture & Stack

- **Monorepo**: npm workspaces with `server/` and `web/`
- **Server (`server/`)**: Node.js 20+, TypeScript (strict), Fastify, Zod, `better-sqlite3` (`data/crestview.db` in WAL mode with foreign keys enabled), SQL migrations (`server/src/db/migrations/`), `scrypt` password hashing, HTTP-only session cookie with 30-minute idle timeout
- **Web (`web/`)**: React 18, TypeScript (strict), Vite, React Router, TanStack Query, centralized CSS variables (`web/src/styles/tokens.css`)
- **Tests**: Vitest (`server/` unit + Fastify `inject` API tests, `web/` unit tests) and Playwright (`e2e/`)

## Setup

```bash
npm install
npm run seed
```

### Environment Variables (`.env`)

The server automatically loads `.env` from the repository root (see `.env.example`). Shell environment variables take precedence if already set.

- `CRESTVIEW_DB_PATH`: Override SQLite database path (default: `data/crestview.db`)
- `SEED_PASSWORD`: Override demo user password during `npm run seed` (default: `CrestviewDemo!2026`)
- `GEMINI_API_KEY`: Gemini API key to enable live dual-model PDF extraction (`GeminiExtractionAdapter`)
- `GEMINI_PRIMARY_MODEL`: Primary Gemini model ID (default: `gemini-3.5-flash-lite`, also configurable in Rule Lab)
- `GEMINI_FALLBACK_MODEL`: Fallback Gemini model ID if primary fails or returns invalid JSON (default: `gemini-3.5-flash`, also configurable in Rule Lab)
- `DPIA_STATUS`: Set to `approved` to display `"DPIA approved · India residency"` and unblock live Gemini extraction (default: `pending`, showing `"Blocked until DPIA approved"`)
- `PROVIDER_MODE`: Set to `live` (requires `DPIA_STATUS=approved` and `GEMINI_API_KEY`) to display `"In-Region Private Endpoint: Live"` (default: `demo`, or auto-enabled when `GEMINI_API_KEY` is set unless `PROVIDER_MODE=demo`)
- `PORT`: Server port (default: `3001`)

## Run

Start both backend (`http://localhost:3001`) and frontend (`http://localhost:5173`):

```bash
npm run dev
```

Build both packages for production:

```bash
npm run build
```

## Test

Run unit and API tests:

```bash
npm test
```

Run Playwright end-to-end tests (if Chromium is not yet installed, run `npx playwright install chromium` once first):

```bash
npm run test:e2e
```

## Demo Accounts

Default password for all demo accounts (unless overridden by `SEED_PASSWORD`): `CrestviewDemo!2026`

| Role | Email | Hub / Desk | Accessible Screens |
| --- | --- | --- | --- |
| `underwriter` | `underwriter@crestviewlife.in` | Mumbai Hub | Triage Board, Case Drawer, Verification Gate, Override Dialog, Action Queue |
| `ops` | `ops@crestviewlife.in` | Bancassurance Desk | Triage Board, Case Drawer, Verification Gate, Action Queue |
| `cuo` | `cuo@crestviewlife.in` | Bengaluru Hub | Triage Board (read-only Case Drawer), Audit Ledger, Cost Lens |
| `admin` | `admin@crestviewlife.in` | Bengaluru Hub | Triage Board (read-only), Action Queue, Audit Ledger, Cost Lens, Rule Lab, Health Desk |

## What Is Synthetic in This Workspace

- **Insurer & Applicants**: Crestview Life Insurance and all 12 applications (`CV-2026-4101` through `CV-2026-4112`) use synthetic masked identifiers (`Aarav Sharma (Masked)`, `Priya Nair (Masked)`, etc.) — no real insurer, bank, or person's data is present.
- **Diagnostic PDFs & Extraction**: `data/pdfs/` contains synthetic text-based PDFs and JSON line fixtures (`SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY`). Extraction uses `SyntheticExtractionAdapter` offline.
- **Queues & Gateways**: Releasing an action inserts a local record into the `actions` table (`Queued for Nightly Policy Batch` or `Queued for Approved SMS/WhatsApp Gateway`); no real Policy Admin system or SMS/WhatsApp vendor API is called.
- **Rule Lab Back-test & Cost Lens**: Back-tests run against 50 synthetic historical profiles in `server/src/routes/operations.ts`, and Cost Lens uses placeholder INR/USD assumptions awaiting sponsor validation.
