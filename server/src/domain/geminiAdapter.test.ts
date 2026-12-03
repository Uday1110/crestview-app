import { describe, expect, it } from 'vitest';
import { SYNTHETIC_PDF_FIXTURES } from '../db/syntheticPdfs.js';
import {
  calculateGeminiCostInr,
  DEFAULT_PROMPT_CONFIG,
  GeminiExtractionAdapter,
  type GeminiInvoker,
} from './geminiAdapter.js';

describe('GeminiExtractionAdapter (primary + fallback)', () => {
  it('uses primary gemini-3.5-flash-lite when available and enforces source PDF scan-quality guards', async () => {
    const calls: string[] = [];
    const invoker: GeminiInvoker = {
      async generateJson({ model }) {
        calls.push(model);
        return JSON.stringify({
          labs: [
            {
              name: 'Fasting Glucose',
              value: '96',
              unit: 'mg/dL',
              page: 1,
              line: 6,
              confidence: 0.99,
              scan_quality: 'good',
            },
            {
              name: 'HbA1c',
              value: '5.6',
              unit: '%',
              page: 1,
              line: 7, // PDF line 7 has [LOW SCAN CONTRAST]
              confidence: 0.99,
              scan_quality: 'good',
            },
          ],
        });
      },
    };

    const adapter = new GeminiExtractionAdapter(invoker, () => DEFAULT_PROMPT_CONFIG);
    const result = await adapter.extract({
      applicationId: 'CV-2026-4104',
      passNumber: 1,
      existingLabs: [],
      pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4104']!,
    });

    expect(calls).toEqual(['gemini-3.5-flash-lite']);
    expect(result.model).toBe('gemini-3.5-flash-lite');
    expect(result.fallbackUsed).toBe(false);
    expect(result.labs[0]!.status).toBe('verified');
    // Safety Rule 3: PDF line marked [LOW SCAN CONTRAST] must remain unverified
    expect(result.labs[1]!.status).toBe('unverified');
    expect(result.labs[1]!.flag).toBe('Unverified — Manual Check Required');
    expect(result.belowThreshold).toBe(true);
  });

  it('automatically falls back to gemini-3.5-flash when primary model fails', async () => {
    const calls: string[] = [];
    const invoker: GeminiInvoker = {
      async generateJson({ model }) {
        calls.push(model);
        if (model === 'gemini-3.5-flash-lite') {
          throw new Error('429 Resource Exhausted');
        }
        return JSON.stringify({
          labs: [
            {
              name: 'Fasting Glucose',
              value: '89',
              unit: 'mg/dL',
              page: 1,
              line: 4,
              confidence: 0.99,
              scan_quality: 'good',
            },
            {
              name: 'HbA1c',
              value: '5.2',
              unit: '%',
              page: 1,
              line: 5,
              confidence: 0.99,
              scan_quality: 'good',
            },
          ],
        });
      },
    };

    const adapter = new GeminiExtractionAdapter(invoker, () => DEFAULT_PROMPT_CONFIG);
    const result = await adapter.extract({
      applicationId: 'CV-2026-4108',
      passNumber: 1,
      existingLabs: [],
      pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4108']!,
    });

    expect(calls).toEqual(['gemini-3.5-flash-lite', 'gemini-3.5-flash']);
    expect(result.fallbackUsed).toBe(true);
    expect(result.model).toBe('gemini-3.5-flash (fallback)');
    expect(result.belowThreshold).toBe(false);
  });

  it('throws descriptive error when both primary and fallback models fail', async () => {
    const invoker: GeminiInvoker = {
      async generateJson({ model }) {
        throw new Error(`${model} unavailable`);
      },
    };

    const adapter = new GeminiExtractionAdapter(invoker, () => DEFAULT_PROMPT_CONFIG);
    await expect(
      adapter.extract({
        applicationId: 'CV-2026-4108',
        passNumber: 1,
        existingLabs: [],
        pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4108']!,
      }),
    ).rejects.toThrow(/gemini-3\.5-flash-lite.*gemini-3\.5-flash/);
  });

  it('flags hallucinated PDF page/line citations as Unverified — Manual Check Required', async () => {
    const invoker: GeminiInvoker = {
      async generateJson() {
        return JSON.stringify({
          labs: [
            {
              name: 'Fasting Glucose',
              value: '89',
              unit: 'mg/dL',
              page: 99,
              line: 4,
              confidence: 0.99,
              scan_quality: 'good',
            },
          ],
        });
      },
    };

    const adapter = new GeminiExtractionAdapter(invoker, () => DEFAULT_PROMPT_CONFIG);
    const result = await adapter.extract({
      applicationId: 'CV-2026-4108',
      passNumber: 1,
      existingLabs: [],
      pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4108']!,
    });

    expect(result.labs[0]!.status).toBe('unverified');
    expect(result.labs[0]!.flag).toBe('Unverified — Manual Check Required');
  });

  it('calculates exact INR cost from usageMetadata tokens for lite and flash models', async () => {
    // 1000 input + (400 output + 100 thoughts) on flash-lite @ $0.30/$2.50 per 1M * ₹84.5/USD
    const liteInr = calculateGeminiCostInr(
      'gemini-3.5-flash-lite',
      { promptTokens: 1000, outputTokens: 400, thoughtsTokens: 100 },
      84.5,
    );
    expect(liteInr).toBe(0.131);

    // Same token counts on flash @ $1.50/$9.00 per 1M * ₹84.5/USD -> fallback suffix stripped
    const flashInr = calculateGeminiCostInr(
      'gemini-3.5-flash (fallback)',
      { promptTokens: 1000, outputTokens: 400, thoughtsTokens: 100 },
      84.5,
    );
    expect(flashInr).toBe(0.507);

    const invoker: GeminiInvoker = {
      async generateJson() {
        throw new Error('should prefer generateJsonWithUsage');
      },
      async generateJsonWithUsage() {
        return {
          text: JSON.stringify({
            labs: [
              {
                name: 'Fasting Glucose',
                value: '89',
                unit: 'mg/dL',
                page: 1,
                line: 4,
                confidence: 0.99,
                scan_quality: 'good',
              },
            ],
          }),
          usage: {
            promptTokens: 2000,
            outputTokens: 500,
            thoughtsTokens: 250,
          },
        };
      },
    };

    const adapter = new GeminiExtractionAdapter(invoker, () => DEFAULT_PROMPT_CONFIG, 84.5);
    const result = await adapter.extract({
      applicationId: 'CV-2026-4108',
      passNumber: 1,
      existingLabs: [],
      pdfFixture: SYNTHETIC_PDF_FIXTURES['CV-2026-4108']!,
    });

    expect(result.usage).toEqual({
      promptTokens: 2000,
      outputTokens: 500,
      thoughtsTokens: 250,
    });
    expect(result.costInr).toBe(0.2091);
  });
});
