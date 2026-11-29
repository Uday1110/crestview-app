import crypto from 'node:crypto';
import type { Channel, ReinsurerStatus, TriageTag } from './types.js';

export interface TriageInput {
  id: string;
  age: number;
  channel: Channel;
  sum_assured_lakh: number;
  kyc_tenure_months: number;
  smoker: boolean | number;
  adverse_disclosure: boolean | number;
  recent_increase_flag: boolean | number;
  reinsurer_status: ReinsurerStatus;
}

export interface TriageRuleResult {
  key:
    | 'sum_assured'
    | 'age'
    | 'bancassurance_kyc'
    | 'non_smoker'
    | 'clean_disclosure'
    | 'anti_selection'
    | 'random_audit';
  label: string;
  passed: boolean;
  reason: string;
}

export interface TriageEvaluation {
  classification: TriageTag;
  allRulesPassed: boolean;
  reinsurerApproved: boolean;
  checks: TriageRuleResult[];
  reason: string;
}

export function checkSumAssured(sumAssuredLakh: number): TriageRuleResult {
  const passed = sumAssuredLakh < 100;
  return {
    key: 'sum_assured',
    label: 'Sum Assured < ₹1 Cr (100 Lakh)',
    passed,
    reason: passed
      ? `Sum assured ₹${sumAssuredLakh} lakh is under ₹100 lakh limit`
      : `Sum assured ₹${sumAssuredLakh} lakh is at or above ₹100 lakh (₹1 crore) limit`,
  };
}

export function checkAge(age: number): TriageRuleResult {
  const passed = age <= 35;
  return {
    key: 'age',
    label: 'Age 35 or Under',
    passed,
    reason: passed
      ? `Applicant age ${age} is 35 or under`
      : `Applicant age ${age} exceeds maximum waiver age of 35`,
  };
}

export function checkBancassuranceKyc(channel: Channel, kycTenureMonths: number): TriageRuleResult {
  if (channel !== 'Bancassurance') {
    return {
      key: 'bancassurance_kyc',
      label: 'Bancassurance KYC Tenure >= 12 Months',
      passed: false,
      reason: `Channel is ${channel}; Bancassurance KYC tenure waiver requires Bancassurance channel`,
    };
  }
  const passed = kycTenureMonths >= 12;
  return {
    key: 'bancassurance_kyc',
    label: 'Bancassurance KYC Tenure >= 12 Months',
    passed,
    reason: passed
      ? `Bancassurance KYC tenure of ${kycTenureMonths} months meets 12-month minimum`
      : `Bancassurance KYC tenure of ${kycTenureMonths} months is under 12-month minimum`,
  };
}

export function checkNonSmoker(smoker: boolean | number): TriageRuleResult {
  const isSmoker = Boolean(smoker);
  return {
    key: 'non_smoker',
    label: 'Non-Smoker',
    passed: !isSmoker,
    reason: !isSmoker
      ? 'Applicant declared non-smoker status'
      : 'Smoker declaration requires standard medical screening',
  };
}

export function checkCleanDisclosure(adverseDisclosure: boolean | number): TriageRuleResult {
  const hasAdverse = Boolean(adverseDisclosure);
  return {
    key: 'clean_disclosure',
    label: 'Clean Health Disclosure',
    passed: !hasAdverse,
    reason: !hasAdverse
      ? 'No adverse health or lifestyle disclosures'
      : 'Adverse disclosure flag present on proposal',
  };
}

export function checkAntiSelection(recentIncreaseFlag: boolean | number): TriageRuleResult {
  const hasIncrease = Boolean(recentIncreaseFlag);
  return {
    key: 'anti_selection',
    label: 'Anti-Selection Check',
    passed: !hasIncrease,
    reason: !hasIncrease
      ? 'No recent sum assured increase detected'
      : 'Recent sum assured increase flagged for anti-selection review',
  };
}

export function isSelectedForFivePercentAudit(applicationId: string): boolean {
  const digest = crypto.createHash('sha256').update(applicationId).digest();
  const bucket = digest.readUInt32BE(0) % 100;
  return bucket < 5;
}

export function checkFivePercentAudit(applicationId: string): TriageRuleResult {
  const selected = isSelectedForFivePercentAudit(applicationId);
  return {
    key: 'random_audit',
    label: '5% Deterministic Audit Holdout',
    passed: !selected,
    reason: !selected
      ? 'Not selected in deterministic 5% random audit sample'
      : 'Selected in deterministic 5% random audit sample — medicals required',
  };
}

export function evaluateTriage(input: TriageInput): TriageEvaluation {
  const checks: TriageRuleResult[] = [
    checkSumAssured(input.sum_assured_lakh),
    checkAge(input.age),
    checkBancassuranceKyc(input.channel, input.kyc_tenure_months),
    checkNonSmoker(input.smoker),
    checkCleanDisclosure(input.adverse_disclosure),
    checkAntiSelection(input.recent_increase_flag),
    checkFivePercentAudit(input.id),
  ];

  const failedChecks = checks.filter((c) => !c.passed);
  const allRulesPassed = failedChecks.length === 0;
  const reinsurerApproved = input.reinsurer_status === 'Approved';

  const classification: TriageTag =
    allRulesPassed && reinsurerApproved ? 'Waiver Candidate' : 'Medical Required';

  let reason: string;
  if (classification === 'Waiver Candidate') {
    reason = 'All 7 triage rules passed and reinsurer waiver status is Approved';
  } else if (!allRulesPassed) {
    reason = failedChecks.map((c) => c.reason).join('; ');
  } else {
    reason = `All 7 applicant rules passed, but reinsurer status is "${input.reinsurer_status}" (requires "Approved" for waiver)`;
  }

  return {
    classification,
    allRulesPassed,
    reinsurerApproved,
    checks,
    reason,
  };
}
