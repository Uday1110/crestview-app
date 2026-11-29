import { describe, expect, it } from 'vitest';
import {
  checkAge,
  checkAntiSelection,
  checkBancassuranceKyc,
  checkCleanDisclosure,
  checkFivePercentAudit,
  checkNonSmoker,
  checkSumAssured,
  evaluateTriage,
  type TriageInput,
} from './triage.js';

function makeBaseInput(overrides: Partial<TriageInput> = {}): TriageInput {
  return {
    id: 'CV-2026-4101',
    age: 31,
    channel: 'Bancassurance',
    sum_assured_lakh: 75,
    kyc_tenure_months: 24,
    smoker: false,
    adverse_disclosure: false,
    recent_increase_flag: false,
    reinsurer_status: 'Approved',
    ...overrides,
  };
}

describe('Triage rules', () => {
  it('enforces sum assured strictly under ₹1 crore (100 lakh) boundary', () => {
    expect(checkSumAssured(99.9).passed).toBe(true);
    expect(checkSumAssured(100).passed).toBe(false);
    expect(checkSumAssured(125).passed).toBe(false);
  });

  it('enforces age 35 or under boundary', () => {
    expect(checkAge(35).passed).toBe(true);
    expect(checkAge(36).passed).toBe(false);
  });

  it('enforces Bancassurance KYC tenure >= 12 months boundary', () => {
    expect(checkBancassuranceKyc('Bancassurance', 12).passed).toBe(true);
    expect(checkBancassuranceKyc('Bancassurance', 11).passed).toBe(false);
    expect(checkBancassuranceKyc('Online', 24).passed).toBe(false);
    expect(checkBancassuranceKyc('Agency', 36).passed).toBe(false);
  });

  it('checks non-smoker, clean disclosure, and anti-selection flags', () => {
    expect(checkNonSmoker(false).passed).toBe(true);
    expect(checkNonSmoker(true).passed).toBe(false);

    expect(checkCleanDisclosure(false).passed).toBe(true);
    expect(checkCleanDisclosure(true).passed).toBe(false);

    expect(checkAntiSelection(false).passed).toBe(true);
    expect(checkAntiSelection(true).passed).toBe(false);
  });

  it('selects 5% random audit deterministically by application ID', () => {
    const first = checkFivePercentAudit('CV-2026-4101');
    const second = checkFivePercentAudit('CV-2026-4101');
    expect(first.passed).toBe(second.passed);
    expect(first.reason).toBe(second.reason);

    // Check distribution over 400 synthetic IDs is roughly ~5% (between 1% and 12%)
    let auditSelected = 0;
    for (let i = 1; i <= 400; i++) {
      if (!checkFivePercentAudit(`CV-2026-TEST-${i}`).passed) {
        auditSelected++;
      }
    }
    expect(auditSelected).toBeGreaterThan(5);
    expect(auditSelected).toBeLessThan(45);
  });

  it('classifies Waiver Candidate only when all 7 rules pass AND reinsurer status is Approved', () => {
    const approvedCase = evaluateTriage(makeBaseInput({ reinsurer_status: 'Approved' }));
    expect(approvedCase.allRulesPassed).toBe(true);
    expect(approvedCase.reinsurerApproved).toBe(true);
    expect(approvedCase.classification).toBe('Waiver Candidate');

    const notRequestedCase = evaluateTriage(makeBaseInput({ reinsurer_status: 'Not requested' }));
    expect(notRequestedCase.allRulesPassed).toBe(true);
    expect(notRequestedCase.classification).toBe('Medical Required');
    expect(notRequestedCase.reason).toContain('Not requested');

    const pendingCase = evaluateTriage(makeBaseInput({ reinsurer_status: 'Pending' }));
    expect(pendingCase.allRulesPassed).toBe(true);
    expect(pendingCase.classification).toBe('Medical Required');

    const boundaryFailAge = evaluateTriage(makeBaseInput({ age: 36, reinsurer_status: 'Approved' }));
    expect(boundaryFailAge.classification).toBe('Medical Required');

    const boundaryFailSum = evaluateTriage(
      makeBaseInput({ sum_assured_lakh: 100, reinsurer_status: 'Approved' }),
    );
    expect(boundaryFailSum.classification).toBe('Medical Required');
  });
});
