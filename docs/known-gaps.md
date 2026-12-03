# Known Gaps — Crestview Underwriting Desk

All items below are tracked as **open gaps** (unverified placeholders or unbuilt production integrations), not validated production facts.

1. **Gap — Live LLM Gateway Requires DPIA Approval, API Key, and In-Region Hosting Verification**
   - Current behavior: `server/src/domain/geminiAdapter.ts` implements `GeminiExtractionAdapter` (`gemini-3.5-flash-lite` primary with automatic fallback to `gemini-3.5-flash` and configurable prompt-tone presets in Rule Lab), while `SyntheticExtractionAdapter` runs offline by default when `GEMINI_API_KEY` is absent or `PROVIDER_MODE=demo`. Live calls are blocked unless `DPIA_STATUS=approved`. In live mode, `GoogleGenAiInvoker.generateJsonWithUsage` captures `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`) and computes INR cost via `calculateGeminiCostInr` converted at `system_config.inr_per_usd`.
   - Missing for production: Verified India-residency private VPC endpoint / Vertex AI in-region binding (rather than public API key auth), invoice reconciliation against Cloud Billing exports, and live accuracy benchmarks against scanned PDFs.

2. **Gap — Placeholder Diagnostic PDFs**
   - Current behavior: `server/src/db/syntheticPdfs.ts` writes synthetic text-only diagnostic PDFs and JSON line maps into `data/pdfs/` (`SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY`).
   - Missing for production: Ingestion pipeline from the Diagnostic Email PDF Ingestor (multi-page scanned/raster PDFs, password-protected partner lab reports, and bounding-box coordinate rendering in the split PDF viewer).

3. **Gap — Turnaround Targets and Cost Assumptions Awaiting Sponsor Confirmation**
   - Current behavior: Triage Board metrics (`19 days` median turnaround vs `5 days` proposed target, `11 of 19` medical wait days, `27%` drop-out rate vs `< 12%` target, `70%` drop-out during medical wait) and Cost Lens assumptions (`210,000` annual applications, `1.25` average passes, `₹3.50` per pass, `₹1,850` avoided clinic medical cost, `28%` waiver share, `₹84.5/USD`) are unvalidated assumptions (`"proposed, to confirm with sponsor"` / `"assumption, to validate"`).
   - Missing for production: Baseline actuarial/operations sign-off from Crestview Life Finance, Operations, and CUO sponsors, plus live cloud billing feed integration.

4. **Gap — DPIA Status and Regulatory Controls**
   - Current behavior: `DPIA_STATUS` defaults to `pending`, keeping the AI gateway status at `"Blocked until DPIA approved"`.
   - Missing for production: Completed Data Protection Impact Assessment (DPIA) under the Digital Personal Data Protection (DPDP) Act 2023, verified India data-residency network controls, and consent artifact verification from the proposal intake system.

5. **Gap — Reinsurer Rule Limits and Sign-off Workflow**
   - Current behavior: `REINSURER_TEST_LIMITS` in `server/src/domain/types.ts` uses hardcoded demo limits (`HbA1c <= 9.0%`, `Fasting Glucose <= 180 mg/dL`, `Serum Creatinine <= 1.8 mg/dL`, `Cholesterol Total <= 280 mg/dL`), and `rule_versions.reinsurer_signoff` defaults to `0` (`false`) with no external reinsurer approval flow.
   - Missing for production: Binding reinsurer treaty schedules per age/sum-assured band, a formal reinsurer sign-off workflow before promoting a Rule Lab version to production, and real-time reinsurer referral API/portal integration.

6. **Gap — Absence of Real Policy-System and Messaging Integrations**
   - Current behavior: Releasing an item in the Verification Gate only writes a row to SQLite `actions` (`Queued for Nightly Policy Batch` or `Queued for Approved SMS/WhatsApp Gateway`).
   - Missing for production: SFTP/API batch exporter to the Policy Administration System, webhook/vendor integration with an approved WhatsApp/SMS BSP enforcing pre-approved DLT templates, and delivery-receipt reconciliation.

7. **Gap — Field-Level Data Masking Not Yet Defined**
   - Current behavior: Seeded records store static `masked_name` strings (e.g., `"Aarav Sharma (Masked)"`), and application/lab records are not dynamically masked or tokenized at the field level per role or hub.
   - Missing for production: Policy-driven PII/PHI masking rules (PAN, Aadhaar/KYC tokens, phone numbers, clinic identifiers), column-level encryption at rest, and role-scoped redaction before logging or UI rendering.
