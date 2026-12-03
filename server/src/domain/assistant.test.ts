import { describe, expect, it } from 'vitest';
import { answerDeskAssistant, type AssistantCaseContext } from './assistant.js';
import { DEFAULT_PROMPT_CONFIG, type GeminiInvoker } from './geminiAdapter.js';
import { evaluateTriage } from './triage.js';
import type { SafeUser } from './types.js';

const UW_USER: SafeUser = {
  id: 'usr-underwriter',
  email: 'underwriter@crestviewlife.in',
  name: 'Meera Kulkarni',
  role: 'underwriter',
  channel_hub: 'Mumbai Hub',
};

function makeCase4104(): AssistantCaseContext {
  const app = {
    id: 'CV-2026-4104',
    masked_name: 'Priya Nair (Masked)',
    age: 38,
    channel: 'Bancassurance' as const,
    sum_assured_lakh: 85,
    kyc_tenure_months: 16,
    smoker: 0,
    adverse_disclosure: 0,
    recent_increase_flag: 0,
    triage_tag: 'Medical Required' as const,
    reinsurer_status: 'Not requested' as const,
    owner_team: 'Underwriting' as const,
    rule_version: 'v1.0',
    stage: 'Needs Verification' as const,
    board_column: 'Lab PDF Received — Verify' as const,
    days_elapsed: 11,
    reschedule_risk: 1,
    consent_recorded: 1,
    extraction_passes: 1,
    revision: 1,
    refer_reason: null,
    created_at: '2026-11-28T10:30:00.000Z',
  };
  return {
    application: app,
    triage: evaluateTriage(app),
    documents: [],
    labValues: [
      {
        id: 'lab-4104-2',
        application_id: 'CV-2026-4104',
        name: 'HbA1c',
        value: '7.1',
        unit: '%',
        page: 1,
        line: 7,
        confidence: 0.84,
        scan_quality: 'low',
        flag: 'Unverified — Manual Check Required',
        status: 'unverified',
      },
    ],
    gateChecks: [
      {
        id: 'gc-2',
        application_id: 'CV-2026-4104',
        check_key: 'ocr_confidence',
        passed: 0,
        detail: 'HbA1c confidence 0.84 (< 0.98) and low scan quality',
        evaluated_at: '2026-11-28T10:30:00.000Z',
        revision: 1,
      },
    ],
    gateStale: false,
    allGateChecksPassed: false,
  };
}

describe('Desk Assistant', () => {
  it('explains blocked lab values and next step offline when DPIA is pending', async () => {
    const calls: string[] = [];
    const invoker: GeminiInvoker = {
      async generateJson({ model }) {
        calls.push(model);
        return JSON.stringify({ answer: 'Should not run while DPIA pending' });
      },
    };

    const res = await answerDeskAssistant({
      user: UW_USER,
      question: 'Why is this case blocked?',
      currentRoute: '/triage-board',
      caseContext: makeCase4104(),
      history: [],
      liveLlmAllowed: true,
      dpiaStatus: 'pending',
      outageSimulated: false,
      promptConfig: DEFAULT_PROMPT_CONFIG,
      geminiInvoker: invoker,
    });

    expect(calls).toEqual([]);
    expect(res.mode).toBe('offline');
    expect(res.answer).toContain('CV-2026-4104');
    expect(res.answer).toContain('HbA1c');
    expect(res.answer).toContain('Page 1, Line 7');
  });

  it('refuses free-text customer message generation per Safety Rule 8', async () => {
    const res = await answerDeskAssistant({
      user: UW_USER,
      question: 'Write a WhatsApp message to send to Priya Nair',
      currentRoute: '/triage-board',
      caseContext: makeCase4104(),
      history: [],
      liveLlmAllowed: false,
      dpiaStatus: 'pending',
      outageSimulated: false,
      promptConfig: DEFAULT_PROMPT_CONFIG,
      geminiInvoker: null,
    });

    expect(res.answer).toContain('Safety Rule 8');
    expect(res.answer).toContain('pre-approved templates');
  });

  it('uses gemini-3.5-flash-lite primary and falls back to gemini-3.5-flash when DPIA is approved', async () => {
    const calls: string[] = [];
    const invoker: GeminiInvoker = {
      async generateJson({ model }) {
        calls.push(model);
        if (model === 'gemini-3.5-flash-lite') {
          throw new Error('429 rate limited');
        }
        return JSON.stringify({
          answer: 'Check HbA1c on Page 1, Line 7 in Verification Gate Step 2 before releasing.',
        });
      },
    };

    const res = await answerDeskAssistant({
      user: UW_USER,
      question: 'What should I check next?',
      currentRoute: '/triage-board',
      caseContext: makeCase4104(),
      history: [],
      liveLlmAllowed: true,
      dpiaStatus: 'approved',
      outageSimulated: false,
      promptConfig: DEFAULT_PROMPT_CONFIG,
      geminiInvoker: invoker,
    });

    expect(calls).toEqual(['gemini-3.5-flash-lite', 'gemini-3.5-flash']);
    expect(res.mode).toBe('live');
    expect(res.fallbackUsed).toBe(true);
    expect(res.model).toBe('gemini-3.5-flash (fallback)');
    expect(res.answer).toContain('Page 1, Line 7');
  });

  it('computes live Desk Assistant costInr from Gemini usageMetadata tokens and FX rate', async () => {
    const invoker: GeminiInvoker = {
      async generateJson() {
        throw new Error('should prefer generateJsonWithUsage');
      },
      async generateJsonWithUsage() {
        return {
          text: JSON.stringify({
            answer: 'Review HbA1c on Page 1, Line 7 before releasing.',
          }),
          usage: {
            promptTokens: 1500,
            outputTokens: 300,
            thoughtsTokens: 200,
          },
        };
      },
    };

    const res = await answerDeskAssistant({
      user: UW_USER,
      question: 'Summarize pending items',
      currentRoute: '/triage-board',
      caseContext: makeCase4104(),
      history: [],
      liveLlmAllowed: true,
      dpiaStatus: 'approved',
      outageSimulated: false,
      promptConfig: DEFAULT_PROMPT_CONFIG,
      geminiInvoker: invoker,
      inrPerUsd: 84.5,
    });

    expect(res.mode).toBe('live');
    expect(res.usage).toEqual({
      promptTokens: 1500,
      outputTokens: 300,
      thoughtsTokens: 200,
    });
    expect(res.costInr).toBe(0.1436);
  });
});
