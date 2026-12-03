import { describe, expect, it } from 'vitest';
import { evaluateSyntheticBacktest, HISTORICAL_BACKTEST_CASES } from './backtest.js';

function makeDefaultCandidates(overrides?: {
  waiver?: Record<string, unknown>;
  fraud?: Record<string, unknown>;
  prompts?: Record<string, unknown>;
  gate?: Record<string, unknown>;
}) {
  return {
    waiver_thresholds: JSON.stringify({
      maxSumAssuredLakhExclusive: 100,
      maxAgeInclusive: 35,
      minBancassuranceKycMonths: 12,
      requireNonSmoker: true,
      requireCleanDisclosure: true,
      requireNoRecentIncrease: true,
      randomAuditPercent: 5,
      ...overrides?.waiver,
    }),
    fraud_rules: JSON.stringify({
      antiSelectionLookbackDays: 180,
      flagRecentSumAssuredIncrease: true,
      flagAdverseDisclosureMismatch: true,
      earlyNonDisclosureRiskCeilingPct: 1.5,
      ...overrides?.fraud,
    }),
    extraction_prompts: JSON.stringify({
      adapter: 'gemini-dual-model',
      primaryModel: 'gemini-3.5-flash-lite',
      fallbackModel: 'gemini-3.5-flash',
      promptTone: 'strict-clinical-citation',
      temperature: 0,
      requirePageAndLineCitation: true,
      minConfidenceThreshold: 0.98,
      maxExtractionPasses: 3,
      ...overrides?.prompts,
    }),
    citation_gate: JSON.stringify({
      enforceCitationPresence: true,
      minOcrConfidence: 0.98,
      requireDpdpConsent: true,
      ...overrides?.gate,
    }),
  };
}

describe('50-case synthetic historical back-test replay', () => {
  it('contains exactly 50 historical cases and passes baseline rules with 0% delta', () => {
    expect(HISTORICAL_BACKTEST_CASES).toHaveLength(50);
    const res = evaluateSyntheticBacktest(makeDefaultCandidates());
    expect(res.passed).toBe(true);
    expect(res.totalCases).toBe(50);
    expect(res.missedEarlyDisclosures).toBe(0);
    expect(res.earlyDisclosureRiskDelta).toBe(0);
  });

  it('produces proportional risk deltas as sum assured limit rises (125 vs 135 vs 200)', () => {
    const at125 = evaluateSyntheticBacktest(
      makeDefaultCandidates({ waiver: { maxSumAssuredLakhExclusive: 125 } }),
    );
    const at135 = evaluateSyntheticBacktest(
      makeDefaultCandidates({ waiver: { maxSumAssuredLakhExclusive: 135 } }),
    );
    const at200 = evaluateSyntheticBacktest(
      makeDefaultCandidates({ waiver: { maxSumAssuredLakhExclusive: 200 } }),
    );

    expect(at125.passed).toBe(false);
    expect(at135.passed).toBe(false);
    expect(at200.passed).toBe(false);

    expect(at125.missedEarlyDisclosures).toBe(1);
    expect(at125.earlyDisclosureRiskDelta).toBe(2.0);

    expect(at135.missedEarlyDisclosures).toBe(2);
    expect(at135.earlyDisclosureRiskDelta).toBe(4.0);

    expect(at200.missedEarlyDisclosures).toBe(5);
    expect(at200.earlyDisclosureRiskDelta).toBe(10.0);
  });

  it('fails proportionally when relaxing age, OCR confidence, temperature, or citations', () => {
    const oldAge = evaluateSyntheticBacktest(
      makeDefaultCandidates({ waiver: { maxAgeInclusive: 55 } }),
    );
    expect(oldAge.passed).toBe(false);
    expect(oldAge.missedEarlyDisclosures).toBe(3);

    const lowOcr = evaluateSyntheticBacktest(
      makeDefaultCandidates({ gate: { minOcrConfidence: 0.85 } }),
    );
    expect(lowOcr.passed).toBe(false);
    expect(lowOcr.missedEarlyDisclosures).toBe(3);

    const highTemp = evaluateSyntheticBacktest(
      makeDefaultCandidates({ prompts: { temperature: 0.7 } }),
    );
    expect(highTemp.passed).toBe(false);
    expect(highTemp.missedEarlyDisclosures).toBe(2);

    const noCite = evaluateSyntheticBacktest(
      makeDefaultCandidates({ prompts: { requirePageAndLineCitation: false } }),
    );
    expect(noCite.passed).toBe(false);
    expect(noCite.missedEarlyDisclosures).toBe(1);
  });
});
