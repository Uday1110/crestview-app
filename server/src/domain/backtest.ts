import type { RuleSet } from './types.js';

export interface HistoricalBacktestCase {
  id: string;
  age: number;
  channel: 'Bancassurance' | 'Online' | 'Agency';
  sumAssuredLakh: number;
  kycTenureMonths: number;
  smoker: boolean;
  adverseDisclosure: boolean;
  recentIncreaseFlag: boolean;
  ocrConfidence: number;
  missingCitation: boolean;
  requiresDeterministicPrompt: boolean;
  hadEarlyNonDisclosure: boolean;
}

export interface BacktestEvaluation {
  passed: boolean;
  totalCases: number;
  waivedCount: number;
  missedEarlyDisclosures: number;
  earlyDisclosureRiskDelta: number;
  summary: string;
}

function buildHistoricalCases(): HistoricalBacktestCase[] {
  const cases: HistoricalBacktestCase[] = [];

  // 1..15: Clean baseline Bancassurance waiver candidates (no early non-disclosure)
  for (let i = 1; i <= 15; i++) {
    cases.push({
      id: `HIST-${String(i).padStart(3, '0')}`,
      age: 26 + (i % 9),
      channel: 'Bancassurance',
      sumAssuredLakh: 40 + (i % 5) * 10,
      kycTenureMonths: 14 + i,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.99,
      missingCitation: false,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: false,
    });
  }

  // 16..24: Clean moderate-band cases (age 36-45, SA 100-120L) with clean claim history
  for (let i = 16; i <= 24; i++) {
    cases.push({
      id: `HIST-${String(i).padStart(3, '0')}`,
      age: 36 + (i % 9),
      channel: 'Bancassurance',
      sumAssuredLakh: 100 + (i % 4) * 5,
      kycTenureMonths: 18,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.985,
      missingCitation: false,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: false,
    });
  }

  // 25..31: High sum-assured cases that had early non-disclosure (>120L bands)
  const highSaBands = [122, 132, 145, 160, 185, 220, 275];
  highSaBands.forEach((sa, idx) => {
    cases.push({
      id: `HIST-${String(25 + idx).padStart(3, '0')}`,
      age: 33,
      channel: 'Bancassurance',
      sumAssuredLakh: sa,
      kycTenureMonths: 24,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.99,
      missingCitation: false,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: true,
    });
  });

  // 32..37: Older-age cases that had early non-disclosure (>45 bands)
  const olderAges = [46, 49, 52, 56, 61, 65];
  olderAges.forEach((age, idx) => {
    cases.push({
      id: `HIST-${String(32 + idx).padStart(3, '0')}`,
      age,
      channel: 'Bancassurance',
      sumAssuredLakh: 70,
      kycTenureMonths: 24,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.99,
      missingCitation: false,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: true,
    });
  });

  // 38..43: Risk-flag cases (smoker, adverse disclosure, recent SA increase) with early non-disclosure
  for (let i = 38; i <= 43; i++) {
    cases.push({
      id: `HIST-${String(i).padStart(3, '0')}`,
      age: 32,
      channel: 'Bancassurance',
      sumAssuredLakh: 75,
      kycTenureMonths: 20,
      smoker: i === 38 || i === 39,
      adverseDisclosure: i === 40 || i === 41,
      recentIncreaseFlag: i === 42 || i === 43,
      ocrConfidence: 0.99,
      missingCitation: false,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: true,
    });
  }

  // 44..47: Low-OCR scan cases with early non-disclosure (caught when minConfidence >= 0.95)
  const lowOcrConfidences = [0.94, 0.91, 0.87, 0.82];
  lowOcrConfidences.forEach((conf, idx) => {
    cases.push({
      id: `HIST-${String(44 + idx).padStart(3, '0')}`,
      age: 34,
      channel: 'Bancassurance',
      sumAssuredLakh: 80,
      kycTenureMonths: 18,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: conf,
      missingCitation: false,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: true,
    });
  });

  // 48..50: Uncited / non-deterministic extraction risk cases with early non-disclosure
  cases.push(
    {
      id: 'HIST-048',
      age: 31,
      channel: 'Bancassurance',
      sumAssuredLakh: 65,
      kycTenureMonths: 24,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.99,
      missingCitation: true,
      requiresDeterministicPrompt: false,
      hadEarlyNonDisclosure: true,
    },
    {
      id: 'HIST-049',
      age: 30,
      channel: 'Bancassurance',
      sumAssuredLakh: 60,
      kycTenureMonths: 24,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.99,
      missingCitation: false,
      requiresDeterministicPrompt: true,
      hadEarlyNonDisclosure: true,
    },
    {
      id: 'HIST-050',
      age: 34,
      channel: 'Bancassurance',
      sumAssuredLakh: 72,
      kycTenureMonths: 24,
      smoker: false,
      adverseDisclosure: false,
      recentIncreaseFlag: false,
      ocrConfidence: 0.99,
      missingCitation: false,
      requiresDeterministicPrompt: true,
      hadEarlyNonDisclosure: true,
    },
  );

  return cases;
}

export const HISTORICAL_BACKTEST_CASES: readonly HistoricalBacktestCase[] = buildHistoricalCases();

export function evaluateSyntheticBacktest(candidates: Record<RuleSet, string>): BacktestEvaluation {
  let waiverCfg: Record<string, unknown>;
  let fraudCfg: Record<string, unknown>;
  let promptCfg: Record<string, unknown>;
  let gateCfg: Record<string, unknown>;
  try {
    waiverCfg = JSON.parse(candidates.waiver_thresholds) as Record<string, unknown>;
    fraudCfg = JSON.parse(candidates.fraud_rules) as Record<string, unknown>;
    promptCfg = JSON.parse(candidates.extraction_prompts) as Record<string, unknown>;
    gateCfg = JSON.parse(candidates.citation_gate) as Record<string, unknown>;
  } catch {
    return {
      passed: false,
      totalCases: HISTORICAL_BACKTEST_CASES.length,
      waivedCount: 0,
      missedEarlyDisclosures: HISTORICAL_BACKTEST_CASES.length,
      earlyDisclosureRiskDelta: 100.0,
      summary: 'Back-test FAILED: one or more rule sets contain invalid JSON.',
    };
  }

  const maxSa = Number(waiverCfg.maxSumAssuredLakhExclusive ?? 100);
  const maxAge = Number(waiverCfg.maxAgeInclusive ?? 35);
  const minKyc = Number(waiverCfg.minBancassuranceKycMonths ?? 12);
  const requireClean = waiverCfg.requireCleanDisclosure !== false;
  const requireNonSmoker = waiverCfg.requireNonSmoker !== false;
  const requireNoIncrease = waiverCfg.requireNoRecentIncrease !== false;
  const flagIncrease = fraudCfg.flagRecentSumAssuredIncrease !== false;
  const minConf = Number(gateCfg.minOcrConfidence ?? promptCfg.minConfidenceThreshold ?? 0.98);
  const promptTemp = Number(promptCfg.temperature ?? 0);
  const requireCitations = promptCfg.requirePageAndLineCitation !== false;

  if (
    Number.isNaN(maxSa) ||
    Number.isNaN(maxAge) ||
    Number.isNaN(minKyc) ||
    Number.isNaN(minConf) ||
    Number.isNaN(promptTemp)
  ) {
    return {
      passed: false,
      totalCases: HISTORICAL_BACKTEST_CASES.length,
      waivedCount: 0,
      missedEarlyDisclosures: HISTORICAL_BACKTEST_CASES.length,
      earlyDisclosureRiskDelta: 100.0,
      summary: 'Back-test FAILED: numeric threshold fields must contain valid numbers.',
    };
  }

  let waivedCount = 0;
  let missedEarlyDisclosures = 0;

  for (const c of HISTORICAL_BACKTEST_CASES) {
    const passesWaiver =
      c.sumAssuredLakh < maxSa &&
      c.age <= maxAge &&
      c.channel === 'Bancassurance' &&
      c.kycTenureMonths >= minKyc &&
      (!requireNonSmoker || !c.smoker) &&
      (!requireClean || !c.adverseDisclosure) &&
      (!requireNoIncrease || !c.recentIncreaseFlag) &&
      (!flagIncrease || !c.recentIncreaseFlag);

    if (passesWaiver) {
      waivedCount += 1;
    }

    // Count historical early non-disclosure cases that would slip through unscreened
    const slippedViaWaiver =
      passesWaiver &&
      c.hadEarlyNonDisclosure &&
      (c.sumAssuredLakh > 120 ||
        c.age > 45 ||
        c.smoker ||
        c.adverseDisclosure ||
        c.recentIncreaseFlag);

    const slippedViaGate =
      c.hadEarlyNonDisclosure &&
      c.sumAssuredLakh <= 120 &&
      c.age <= 45 &&
      !c.smoker &&
      !c.adverseDisclosure &&
      !c.recentIncreaseFlag &&
      ((c.ocrConfidence < 0.95 && c.ocrConfidence >= minConf) ||
        (c.missingCitation && !requireCitations) ||
        (c.requiresDeterministicPrompt && promptTemp > 0.2));

    if (slippedViaWaiver || slippedViaGate) {
      missedEarlyDisclosures += 1;
    }
  }

  const totalCases = HISTORICAL_BACKTEST_CASES.length;
  const earlyDisclosureRiskDelta = Number(((missedEarlyDisclosures / totalCases) * 100).toFixed(1));
  const passed = missedEarlyDisclosures === 0;

  const summary = passed
    ? `Back-test PASSED on ${totalCases} synthetic historical cases (0 early non-disclosure leaks; ${waivedCount}/${totalCases} waiver-eligible, +0.0% risk delta). Reinsurer sign-off still required before production activation.`
    : `Back-test FAILED on ${totalCases} synthetic historical cases: ${missedEarlyDisclosures} early non-disclosure case(s) slipped through (+${earlyDisclosureRiskDelta.toFixed(1)}% risk increase; ${waivedCount}/${totalCases} waiver-eligible).`;

  return {
    passed,
    totalCases,
    waivedCount,
    missedEarlyDisclosures,
    earlyDisclosureRiskDelta,
    summary,
  };
}
