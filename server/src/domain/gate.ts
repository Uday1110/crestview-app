import type { GeminiUsage } from './geminiAdapter.js';
import type { SyntheticPdfFixture } from '../db/syntheticPdfs.js';
import {
  REINSURER_TEST_LIMITS,
  type ApplicationRecord,
  type GateCheckRecord,
  type LabValueRecord,
} from './types.js';

export const OCR_CONFIDENCE_THRESHOLD = 0.98;
export const MAX_EXTRACTION_PASSES = 3;

export interface ExtractionRequest {
  applicationId: string;
  passNumber: number;
  existingLabs: LabValueRecord[];
  pdfFixture: SyntheticPdfFixture | null;
}

export interface ExtractionResult {
  passNumber: number;
  maxPasses: number;
  labs: LabValueRecord[];
  belowThreshold: boolean;
  blockingMessage: string | null;
  endpoint: string;
  model: string;
  fallbackUsed?: boolean;
  promptTone?: string;
  usage?: GeminiUsage;
  latencyMs: number;
  costInr: number;
}

export interface ExtractionAdapter {
  readonly mode: 'synthetic' | 'live';
  extract(req: ExtractionRequest): Promise<ExtractionResult>;
}

export class SyntheticExtractionAdapter implements ExtractionAdapter {
  readonly mode = 'synthetic' as const;

  async extract(req: ExtractionRequest): Promise<ExtractionResult> {
    const clampedPass = Math.min(Math.max(req.passNumber, 1), MAX_EXTRACTION_PASSES);

    // Deterministic synthetic behavior: reads seeded lab values; low-quality scans remain unverified
    // until a human underwriter verifies/corrects against the source PDF.
    const labs = req.existingLabs.map((lab) => {
      const belowConf = lab.confidence < OCR_CONFIDENCE_THRESHOLD || lab.scan_quality !== 'good';
      if (belowConf && lab.status !== 'verified') {
        return {
          ...lab,
          flag: 'Unverified — Manual Check Required',
          status: 'unverified' as const,
        };
      }
      return lab;
    });

    const belowThreshold = labs.some(
      (l) => l.confidence < OCR_CONFIDENCE_THRESHOLD || l.scan_quality !== 'good' || l.status !== 'verified',
    );

    const blockingMessage =
      clampedPass >= MAX_EXTRACTION_PASSES && belowThreshold
        ? 'Automated extraction confidence below threshold. Manual PDF reading required before decision.'
        : null;

    return {
      passNumber: clampedPass,
      maxPasses: MAX_EXTRACTION_PASSES,
      labs,
      belowThreshold,
      blockingMessage,
      endpoint: 'in-region-mumbai-private (synthetic)',
      model: 'synthetic-doc-extract-v1',
      latencyMs: 620 + clampedPass * 95,
      costInr: Number((3.1 + clampedPass * 0.45).toFixed(2)),
    };
  }
}

export interface GateCheckEvaluation {
  check_key:
    | 'citation_complete'
    | 'ocr_confidence'
    | 'disclosure_crosscheck'
    | 'reinsurer_limits'
    | 'dpdp_consent';
  label: string;
  passed: boolean;
  detail: string;
}

export function evaluateGateChecks(params: {
  application: Pick<
    ApplicationRecord,
    'id' | 'adverse_disclosure' | 'consent_recorded' | 'revision'
  > &
    Partial<Pick<ApplicationRecord, 'triage_tag' | 'reinsurer_status'>>;
  labValues: LabValueRecord[];
  pdfFixture?: SyntheticPdfFixture | null;
  testLimits?: Record<string, { max: number; unit: string }>;
}): GateCheckEvaluation[] {
  const { application, labValues, pdfFixture } = params;
  const limits = params.testLimits ?? REINSURER_TEST_LIMITS;

  const isWaiverCandidate = application.triage_tag === 'Waiver Candidate';
  const isReinsurerApproved = application.reinsurer_status === 'Approved';
  const isApprovedLabFreeWaiver =
    labValues.length === 0 && isWaiverCandidate && isReinsurerApproved;
  const isPendingLabFreeWaiver =
    labValues.length === 0 && isWaiverCandidate && !isReinsurerApproved;

  // 1. Every extracted lab value has a page and line citation (or medicals waived by reinsurer)
  const missingCitation = labValues.filter((lab) => {
    if (!Number.isInteger(lab.page) || lab.page < 1 || !Number.isInteger(lab.line) || lab.line < 1) {
      return true;
    }
    if (pdfFixture) {
      const page = pdfFixture.pages.find((p) => p.pageNumber === lab.page);
      if (!page) return true;
      const line = page.lines.find((l) => l.lineNumber === lab.line);
      if (!line) return true;
    }
    return false;
  });

  const citationPassed =
    isApprovedLabFreeWaiver || (labValues.length > 0 && missingCitation.length === 0);
  const citationCheck: GateCheckEvaluation = {
    check_key: 'citation_complete',
    label: 'Page & Line Citations Complete',
    passed: citationPassed,
    detail: isApprovedLabFreeWaiver
      ? 'Medicals waived by reinsurer approval — no lab PDF required'
      : isPendingLabFreeWaiver
        ? 'Awaiting reinsurer waiver approval (use Refer to Reinsurer) or diagnostic lab PDF'
        : labValues.length === 0
          ? 'No diagnostic lab PDF uploaded yet — awaiting clinic medical report'
          : citationPassed
            ? `All ${labValues.length} lab values carry valid source PDF page and line citations`
            : `Missing or invalid PDF citation on: ${missingCitation.map((l) => l.name).join(', ')}`,
  };

  // 2. Scan legibility and OCR confidence at or above 0.98
  const lowConfidenceLabs = labValues.filter(
    (lab) =>
      lab.confidence < OCR_CONFIDENCE_THRESHOLD ||
      lab.scan_quality !== 'good' ||
      lab.status !== 'verified',
  );
  const ocrPassed =
    isApprovedLabFreeWaiver || (labValues.length > 0 && lowConfidenceLabs.length === 0);
  const ocrCheck: GateCheckEvaluation = {
    check_key: 'ocr_confidence',
    label: 'Scan Legibility & OCR Confidence >= 0.98',
    passed: ocrPassed,
    detail: isApprovedLabFreeWaiver
      ? 'Medicals waived by reinsurer approval — no OCR scan required'
      : isPendingLabFreeWaiver
        ? 'No diagnostic lab PDF yet — awaiting reinsurer waiver approval or clinic upload'
        : labValues.length === 0
          ? 'No diagnostic lab PDF uploaded yet for confidence verification'
          : ocrPassed
            ? `All ${labValues.length} lab values meet >= ${OCR_CONFIDENCE_THRESHOLD.toFixed(2)} confidence and good scan quality`
            : lowConfidenceLabs
                .map((l) => `${l.name} (${l.confidence.toFixed(2)}, scan: ${l.scan_quality}, ${l.status})`)
                .join('; '),
  };

  // 3. Non-disclosure red flags cross-checked against proposal disclosures
  const redFlags: string[] = [];
  for (const lab of labValues) {
    if (lab.flag && lab.flag.toLowerCase().includes('unverified')) {
      redFlags.push(`${lab.name} requires manual check before disclosure cross-check`);
      continue;
    }
    const numeric = Number.parseFloat(lab.value);
    if (!Number.isNaN(numeric) && !application.adverse_disclosure) {
      if (lab.name === 'HbA1c' && numeric >= 6.5) {
        redFlags.push(`HbA1c ${lab.value}% (>= 6.5%) conflicts with clean proposal disclosure`);
      }
      if (lab.name === 'Fasting Glucose' && numeric >= 126) {
        redFlags.push(`Fasting Glucose ${lab.value} mg/dL (>= 126) conflicts with clean proposal disclosure`);
      }
    }
  }
  const disclosurePassed = isApprovedLabFreeWaiver
    ? !application.adverse_disclosure
    : labValues.length > 0 && redFlags.length === 0;
  const disclosureCheck: GateCheckEvaluation = {
    check_key: 'disclosure_crosscheck',
    label: 'Non-Disclosure Cross-Check',
    passed: disclosurePassed,
    detail: isApprovedLabFreeWaiver
      ? disclosurePassed
        ? 'Proposal disclosure clean; medicals waived by reinsurer approval'
        : 'Adverse disclosure flag present — manual underwriter check required'
      : isPendingLabFreeWaiver
        ? 'Awaiting reinsurer waiver approval or diagnostic lab PDF for cross-check'
        : labValues.length === 0
          ? 'No diagnostic lab PDF available yet for proposal disclosure cross-check'
          : disclosurePassed
            ? 'Extracted lab values aligned with proposal disclosures'
            : redFlags.join('; '),
  };

  // 4. Reinsurer manual medical limits respected
  const limitBreaches: string[] = [];
  for (const lab of labValues) {
    const limit = limits[lab.name];
    const numeric = Number.parseFloat(lab.value);
    if (limit && !Number.isNaN(numeric) && numeric > limit.max) {
      limitBreaches.push(`${lab.name} ${numeric} ${limit.unit} exceeds reinsurer manual limit (${limit.max} ${limit.unit})`);
    }
  }
  const limitsPassed = !isPendingLabFreeWaiver && limitBreaches.length === 0;
  const limitsCheck: GateCheckEvaluation = {
    check_key: 'reinsurer_limits',
    label: 'Reinsurer Manual Medical Limits',
    passed: limitsPassed,
    detail: isApprovedLabFreeWaiver
      ? 'Reinsurer waiver treaty approved — no manual lab limits breached'
      : isPendingLabFreeWaiver
        ? `Reinsurer status is "${application.reinsurer_status ?? 'Not requested'}" — waiver requires "Approved"`
        : limitsPassed
          ? 'All extracted values are within configured reinsurer manual limits'
          : limitBreaches.join('; '),
  };

  // 5. DPDP health-data consent recorded
  const consentPassed = Boolean(application.consent_recorded);
  const consentCheck: GateCheckEvaluation = {
    check_key: 'dpdp_consent',
    label: 'DPDP Health-Data Consent Recorded',
    passed: consentPassed,
    detail: consentPassed
      ? 'DPDP Act 2023 explicit health-data processing consent recorded'
      : 'DPDP Act 2023 health-data consent missing — cannot process or release',
  };

  return [citationCheck, ocrCheck, disclosureCheck, limitsCheck, consentCheck];
}

export function isGateStale(applicationRevision: number, gateChecks: GateCheckRecord[]): boolean {
  if (gateChecks.length === 0) return true;
  const latestRevision = Math.max(...gateChecks.map((g) => g.revision));
  if (latestRevision !== applicationRevision) return true;
  const currentRevisionChecks = gateChecks.filter((g) => g.revision === applicationRevision);
  return currentRevisionChecks.length < 5;
}

export function areAllGateChecksPassed(
  applicationRevision: number,
  gateChecks: GateCheckRecord[],
): boolean {
  if (isGateStale(applicationRevision, gateChecks)) return false;
  const current = gateChecks.filter((g) => g.revision === applicationRevision);
  return current.length === 5 && current.every((g) => g.passed === 1);
}
