import { describe, expect, it } from 'vitest';
import { SYNTHETIC_PDF_FIXTURES } from '../db/syntheticPdfs.js';
import {
  areAllGateChecksPassed,
  evaluateGateChecks,
  isGateStale,
  MAX_EXTRACTION_PASSES,
  SyntheticExtractionAdapter,
} from './gate.js';
import type { GateCheckRecord, LabValueRecord } from './types.js';

function makeLab(overrides: Partial<LabValueRecord> = {}): LabValueRecord {
  return {
    id: 'lab-1',
    application_id: 'CV-2026-4104',
    name: 'HbA1c',
    value: '5.6',
    unit: '%',
    page: 1,
    line: 7,
    confidence: 0.99,
    scan_quality: 'good',
    flag: null,
    status: 'verified',
    ...overrides,
  };
}

describe('Gate checks and extraction adapter', () => {
  it('enforces the 0.98 OCR confidence boundary and scan quality', () => {
    const app = { id: 'CV-2026-4104', adverse_disclosure: 0, consent_recorded: 1, revision: 1 };
    const pdf = SYNTHETIC_PDF_FIXTURES['CV-2026-4104']!;

    const atBoundary = evaluateGateChecks({
      application: app,
      labValues: [makeLab({ confidence: 0.98 })],
      pdfFixture: pdf,
    });
    expect(atBoundary.find((c) => c.check_key === 'ocr_confidence')?.passed).toBe(true);

    const belowBoundary = evaluateGateChecks({
      application: app,
      labValues: [makeLab({ confidence: 0.979 })],
      pdfFixture: pdf,
    });
    expect(belowBoundary.find((c) => c.check_key === 'ocr_confidence')?.passed).toBe(false);

    const lowScan = evaluateGateChecks({
      application: app,
      labValues: [makeLab({ confidence: 0.99, scan_quality: 'low' })],
      pdfFixture: pdf,
    });
    expect(lowScan.find((c) => c.check_key === 'ocr_confidence')?.passed).toBe(false);
  });

  it('checks all five gate criteria including citations, disclosure, limits, and DPDP consent', () => {
    const pdf = SYNTHETIC_PDF_FIXTURES['CV-2026-4104']!;
    const baseApp = { id: 'CV-2026-4104', adverse_disclosure: 0, consent_recorded: 1, revision: 1 };

    // Missing citation line
    const missingCit = evaluateGateChecks({
      application: baseApp,
      labValues: [makeLab({ page: 1, line: 999 })],
      pdfFixture: pdf,
    });
    expect(missingCit.find((c) => c.check_key === 'citation_complete')?.passed).toBe(false);

    // Non-disclosure red flag
    const disclosureFail = evaluateGateChecks({
      application: baseApp,
      labValues: [makeLab({ value: '7.1' })],
      pdfFixture: pdf,
    });
    expect(disclosureFail.find((c) => c.check_key === 'disclosure_crosscheck')?.passed).toBe(false);

    // Reinsurer limit breach
    const limitFail = evaluateGateChecks({
      application: baseApp,
      labValues: [makeLab({ value: '9.5' })],
      pdfFixture: pdf,
    });
    expect(limitFail.find((c) => c.check_key === 'reinsurer_limits')?.passed).toBe(false);

    // Missing DPDP consent
    const consentFail = evaluateGateChecks({
      application: { ...baseApp, consent_recorded: 0 },
      labValues: [makeLab()],
      pdfFixture: pdf,
    });
    expect(consentFail.find((c) => c.check_key === 'dpdp_consent')?.passed).toBe(false);
  });

  it('enforces the 3-pass extraction limit and emits blocking message after pass 3', async () => {
    const adapter = new SyntheticExtractionAdapter();
    const lowLab = makeLab({
      confidence: 0.84,
      scan_quality: 'low',
      status: 'unverified',
      flag: 'Unverified — Manual Check Required',
    });

    const pass2 = await adapter.extract({
      applicationId: 'CV-2026-4104',
      passNumber: 2,
      existingLabs: [lowLab],
      pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4104']!,
    });
    expect(pass2.passNumber).toBe(2);
    expect(pass2.belowThreshold).toBe(true);
    expect(pass2.blockingMessage).toBeNull();

    const pass3 = await adapter.extract({
      applicationId: 'CV-2026-4104',
      passNumber: MAX_EXTRACTION_PASSES,
      existingLabs: [lowLab],
      pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4104']!,
    });
    expect(pass3.passNumber).toBe(3);
    expect(pass3.belowThreshold).toBe(true);
    expect(pass3.blockingMessage).toBe(
      'Automated extraction confidence below threshold. Manual PDF reading required before decision.',
    );
  });

  it('marks gate results stale when application revision increases', () => {
    const rev1Checks: GateCheckRecord[] = [
      'citation_complete',
      'ocr_confidence',
      'disclosure_crosscheck',
      'reinsurer_limits',
      'dpdp_consent',
    ].map((k, idx) => ({
      id: `gc-${idx}`,
      application_id: 'CV-2026-4104',
      check_key: k,
      passed: 1,
      detail: 'ok',
      evaluated_at: '2026-11-28T10:00:00.000Z',
      revision: 1,
    }));

    expect(isGateStale(1, rev1Checks)).toBe(false);
    expect(areAllGateChecksPassed(1, rev1Checks)).toBe(true);

    // Revision incremented to 2 -> previous checks are stale
    expect(isGateStale(2, rev1Checks)).toBe(true);
    expect(areAllGateChecksPassed(2, rev1Checks)).toBe(false);
  });

  it('passes lab-free gate checks for reinsurer-approved waivers while blocking unapproved waivers', () => {
    const approvedWaiver = evaluateGateChecks({
      application: {
        id: 'CV-2026-4106',
        adverse_disclosure: 0,
        consent_recorded: 1,
        revision: 1,
        triage_tag: 'Waiver Candidate',
        reinsurer_status: 'Approved',
      },
      labValues: [],
      pdfFixture: null,
    });
    expect(approvedWaiver.every((c) => c.passed)).toBe(true);

    // Missing DPDP consent still blocks approved waiver
    const approvedNoConsent = evaluateGateChecks({
      application: {
        id: 'CV-2026-4106',
        adverse_disclosure: 0,
        consent_recorded: 0,
        revision: 1,
        triage_tag: 'Waiver Candidate',
        reinsurer_status: 'Approved',
      },
      labValues: [],
      pdfFixture: null,
    });
    expect(approvedNoConsent.find((c) => c.check_key === 'dpdp_consent')?.passed).toBe(false);

    // Pending / Not requested lab-free waiver explains reinsurer approval is required
    const unapprovedWaiver = evaluateGateChecks({
      application: {
        id: 'CV-2026-4101',
        adverse_disclosure: 0,
        consent_recorded: 1,
        revision: 1,
        triage_tag: 'Waiver Candidate',
        reinsurer_status: 'Not requested',
      },
      labValues: [],
      pdfFixture: null,
    });
    expect(unapprovedWaiver.find((c) => c.check_key === 'reinsurer_limits')?.passed).toBe(false);
    expect(unapprovedWaiver.find((c) => c.check_key === 'citation_complete')?.passed).toBe(false);
  });
});
