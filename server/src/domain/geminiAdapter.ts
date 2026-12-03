import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { SyntheticPdfFixture } from '../db/syntheticPdfs.js';
import {
  MAX_EXTRACTION_PASSES,
  OCR_CONFIDENCE_THRESHOLD,
  type ExtractionAdapter,
  type ExtractionRequest,
  type ExtractionResult,
} from './gate.js';
import type { LabValueRecord } from './types.js';

export const DEFAULT_PRIMARY_MODEL = process.env.GEMINI_PRIMARY_MODEL ?? 'gemini-3.5-flash-lite';
export const DEFAULT_FALLBACK_MODEL =
  process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash';

export interface ExtractionPromptConfig {
  adapter: string;
  primaryModel: string;
  fallbackModel: string;
  promptTone: string;
  systemPrompt: string;
  temperature: number;
  requirePageAndLineCitation: boolean;
  minConfidenceThreshold: number;
  maxExtractionPasses: number;
}

export const DEFAULT_PROMPT_CONFIG: ExtractionPromptConfig = {
  adapter: 'gemini-dual-model',
  primaryModel: DEFAULT_PRIMARY_MODEL,
  fallbackModel: DEFAULT_FALLBACK_MODEL,
  promptTone: 'strict-clinical-citation',
  systemPrompt:
    'Extract diagnostic lab measurements verbatim from the provided PDF pages. Return exact page and line numbers. Flag any smudged, blurred, or low-contrast line with scan_quality="low" and confidence < 0.98. Never approve, decline, or recommend underwriting decisions.',
  temperature: 0,
  requirePageAndLineCitation: true,
  minConfidenceThreshold: OCR_CONFIDENCE_THRESHOLD,
  maxExtractionPasses: MAX_EXTRACTION_PASSES,
};

const llmLabSchema = z.object({
  name: z.string().min(1),
  value: z.string().min(1),
  unit: z.string().min(1),
  page: z.number().int().positive(),
  line: z.number().int().positive(),
  confidence: z.number().min(0).max(1),
  scan_quality: z.enum(['good', 'low']),
});

const llmResponseSchema = z.object({
  labs: z.array(llmLabSchema).min(1),
});

export interface GeminiUsage {
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
}

export interface GeminiInvocationResult {
  text: string;
  usage?: GeminiUsage;
}

export interface GeminiInvoker {
  generateJson(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    temperature: number;
  }): Promise<string>;
  generateJsonWithUsage?(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    temperature: number;
  }): Promise<GeminiInvocationResult>;
}

export const GEMINI_PRICING_PER_MILLION_USD = {
  lite: { inputUsd: 0.3, outputUsd: 2.5 },
  flash: { inputUsd: 1.5, outputUsd: 9.0 },
} as const;

export function calculateGeminiCostInr(
  model: string,
  usage: GeminiUsage,
  inrPerUsd = 84.5,
): number {
  const tier = model.toLowerCase().includes('lite')
    ? GEMINI_PRICING_PER_MILLION_USD.lite
    : GEMINI_PRICING_PER_MILLION_USD.flash;

  const inputUsd = (usage.promptTokens / 1_000_000) * tier.inputUsd;
  const outputUsd = ((usage.outputTokens + usage.thoughtsTokens) / 1_000_000) * tier.outputUsd;
  return Number(((inputUsd + outputUsd) * inrPerUsd).toFixed(4));
}

export async function invokeGeminiJson(
  invoker: GeminiInvoker,
  params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    temperature: number;
  },
): Promise<GeminiInvocationResult> {
  if (invoker.generateJsonWithUsage) {
    return invoker.generateJsonWithUsage(params);
  }
  const text = await invoker.generateJson(params);
  return {
    text,
    usage: {
      promptTokens: Math.ceil((params.systemInstruction.length + params.prompt.length) / 4),
      outputTokens: Math.ceil(text.length / 4),
      thoughtsTokens: 0,
    },
  };
}

export class GoogleGenAiInvoker implements GeminiInvoker {
  private readonly ai: GoogleGenAI;

  constructor(apiKey: string) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  async generateJsonWithUsage(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    temperature: number;
  }): Promise<GeminiInvocationResult> {
    const response = await this.ai.models.generateContent({
      model: params.model,
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
        temperature: params.temperature,
        responseMimeType: 'application/json',
      },
    });
    const text = response.text;
    if (!text) {
      throw new Error(`Empty response from Gemini model ${params.model}`);
    }
    const meta = response.usageMetadata;
    return {
      text,
      usage: meta
        ? {
            promptTokens: meta.promptTokenCount ?? 0,
            outputTokens: meta.candidatesTokenCount ?? 0,
            thoughtsTokens: meta.thoughtsTokenCount ?? 0,
          }
        : undefined,
    };
  }

  async generateJson(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    temperature: number;
  }): Promise<string> {
    const res = await this.generateJsonWithUsage(params);
    return res.text;
  }
}

function buildExtractionPrompt(fixture: SyntheticPdfFixture, config: ExtractionPromptConfig): string {
  const pageText = fixture.pages
    .map(
      (p) =>
        `Page ${p.pageNumber}:\n` +
        p.lines.map((l) => `Line ${l.lineNumber}: ${l.text}`).join('\n'),
    )
    .join('\n\n');

  return [
    `Tone profile: ${config.promptTone}`,
    `Application ID: ${fixture.applicationId}`,
    `Source file: ${fixture.fileName}`,
    'Return ONLY JSON matching: {"labs":[{"name":string,"value":string,"unit":string,"page":number,"line":number,"confidence":number,"scan_quality":"good"|"low"}]}.',
    '',
    pageText,
  ].join('\n');
}

function citationHasLowQualityMarker(
  fixture: SyntheticPdfFixture,
  pageNum: number,
  lineNum: number,
): boolean {
  const page = fixture.pages.find((p) => p.pageNumber === pageNum);
  const line = page?.lines.find((l) => l.lineNumber === lineNum);
  if (!line) return true;
  const upper = line.text.toUpperCase();
  return upper.includes('LOW SCAN') || upper.includes('BLURRED') || upper.includes('SMUDGED');
}

function citationExists(fixture: SyntheticPdfFixture, pageNum: number, lineNum: number): boolean {
  const page = fixture.pages.find((p) => p.pageNumber === pageNum);
  if (!page) return false;
  return page.lines.some((l) => l.lineNumber === lineNum);
}

export class GeminiExtractionAdapter implements ExtractionAdapter {
  readonly mode = 'live' as const;
  private readonly invoker: GeminiInvoker;
  private readonly getConfig: () => ExtractionPromptConfig;
  private readonly inrPerUsd: number;

  constructor(
    invoker: GeminiInvoker,
    getConfig: () => ExtractionPromptConfig = () => DEFAULT_PROMPT_CONFIG,
    inrPerUsd = 84.5,
  ) {
    this.invoker = invoker;
    this.getConfig = getConfig;
    this.inrPerUsd = inrPerUsd;
  }

  async extract(req: ExtractionRequest): Promise<ExtractionResult> {
    if (!req.pdfFixture) {
      throw new Error(`No PDF fixture available for ${req.applicationId}`);
    }

    const config = this.getConfig();
    const clampedPass = Math.min(Math.max(req.passNumber, 1), config.maxExtractionPasses);
    const prompt = buildExtractionPrompt(req.pdfFixture, config);

    let invocation: GeminiInvocationResult;
    let modelUsed = config.primaryModel;
    let fallbackUsed = false;
    const startMs = Date.now();

    try {
      invocation = await invokeGeminiJson(this.invoker, {
        model: config.primaryModel,
        systemInstruction: config.systemPrompt,
        prompt,
        temperature: config.temperature,
      });
      // Validate primary output before accepting; invalid JSON triggers fallback model too
      llmResponseSchema.parse(JSON.parse(invocation.text));
    } catch (primaryErr) {
      fallbackUsed = true;
      modelUsed = config.fallbackModel;
      try {
        invocation = await invokeGeminiJson(this.invoker, {
          model: config.fallbackModel,
          systemInstruction: config.systemPrompt,
          prompt,
          temperature: config.temperature,
        });
        llmResponseSchema.parse(JSON.parse(invocation.text));
      } catch (fallbackErr) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const fallbackMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        throw new Error(
          `Primary (${config.primaryModel}) failed: ${primaryMsg}; Fallback (${config.fallbackModel}) failed: ${fallbackMsg}`,
        );
      }
    }

    const latencyMs = Math.max(1, Date.now() - startMs);
    const parsed = llmResponseSchema.parse(JSON.parse(invocation.text));

    // Map back onto existing lab rows (preserving IDs when names match) and enforce Safety Rule 3
    const existingByName = new Map(req.existingLabs.map((l) => [l.name.toLowerCase(), l]));
    const labs: LabValueRecord[] = parsed.labs.map((item, idx) => {
      const match = existingByName.get(item.name.toLowerCase());
      const validCitation = citationExists(req.pdfFixture!, item.page, item.line);
      const lineFlagged = citationHasLowQualityMarker(req.pdfFixture!, item.page, item.line);

      const effectiveScanQuality: 'good' | 'low' =
        lineFlagged || item.scan_quality === 'low' ? 'low' : 'good';
      const effectiveConfidence =
        !validCitation || effectiveScanQuality === 'low'
          ? Math.min(item.confidence, 0.89)
          : item.confidence;

      const belowConf =
        effectiveConfidence < config.minConfidenceThreshold ||
        effectiveScanQuality !== 'good' ||
        !validCitation;

      return {
        id: match?.id ?? `lab-${req.applicationId}-${idx + 1}`,
        application_id: req.applicationId,
        name: item.name,
        value: item.value,
        unit: item.unit,
        page: item.page,
        line: item.line,
        confidence: Number(effectiveConfidence.toFixed(3)),
        scan_quality: effectiveScanQuality,
        flag: belowConf ? 'Unverified — Manual Check Required' : null,
        status: belowConf ? ('unverified' as const) : ('verified' as const),
      };
    });

    const belowThreshold = labs.some(
      (l) =>
        l.confidence < config.minConfidenceThreshold ||
        l.scan_quality !== 'good' ||
        l.status !== 'verified',
    );

    const blockingMessage =
      clampedPass >= config.maxExtractionPasses && belowThreshold
        ? 'Automated extraction confidence below threshold. Manual PDF reading required before decision.'
        : null;

    const effectiveUsage: GeminiUsage = invocation.usage ?? {
      promptTokens: Math.ceil((config.systemPrompt.length + prompt.length) / 4),
      outputTokens: Math.ceil(invocation.text.length / 4),
      thoughtsTokens: 0,
    };
    const costInr = calculateGeminiCostInr(modelUsed, effectiveUsage, this.inrPerUsd);

    return {
      passNumber: clampedPass,
      maxPasses: config.maxExtractionPasses,
      labs,
      belowThreshold,
      blockingMessage,
      endpoint: 'gemini-api (in-region-configured)',
      model: fallbackUsed ? `${modelUsed} (fallback)` : modelUsed,
      fallbackUsed,
      promptTone: config.promptTone,
      usage: effectiveUsage,
      latencyMs,
      costInr,
    };
  }
}

export function parseExtractionPromptConfig(rawJson?: string | null): ExtractionPromptConfig {
  const envPrimary = process.env.GEMINI_PRIMARY_MODEL?.trim();
  const envFallback = process.env.GEMINI_FALLBACK_MODEL?.trim();
  if (!rawJson) {
    return {
      ...DEFAULT_PROMPT_CONFIG,
      primaryModel: envPrimary || DEFAULT_PROMPT_CONFIG.primaryModel,
      fallbackModel: envFallback || DEFAULT_PROMPT_CONFIG.fallbackModel,
    };
  }
  try {
    const obj = JSON.parse(rawJson) as Partial<ExtractionPromptConfig>;
    return {
      adapter: typeof obj.adapter === 'string' ? obj.adapter : DEFAULT_PROMPT_CONFIG.adapter,
      primaryModel:
        envPrimary ||
        (typeof obj.primaryModel === 'string' && obj.primaryModel.trim()
          ? obj.primaryModel.trim()
          : DEFAULT_PROMPT_CONFIG.primaryModel),
      fallbackModel:
        envFallback ||
        (typeof obj.fallbackModel === 'string' && obj.fallbackModel.trim()
          ? obj.fallbackModel.trim()
          : DEFAULT_PROMPT_CONFIG.fallbackModel),
      promptTone:
        typeof obj.promptTone === 'string' && obj.promptTone.trim()
          ? obj.promptTone.trim()
          : DEFAULT_PROMPT_CONFIG.promptTone,
      systemPrompt:
        typeof obj.systemPrompt === 'string' && obj.systemPrompt.trim()
          ? obj.systemPrompt.trim()
          : DEFAULT_PROMPT_CONFIG.systemPrompt,
      temperature:
        typeof obj.temperature === 'number' && !Number.isNaN(obj.temperature)
          ? obj.temperature
          : DEFAULT_PROMPT_CONFIG.temperature,
      requirePageAndLineCitation: obj.requirePageAndLineCitation !== false,
      minConfidenceThreshold:
        typeof obj.minConfidenceThreshold === 'number'
          ? obj.minConfidenceThreshold
          : DEFAULT_PROMPT_CONFIG.minConfidenceThreshold,
      maxExtractionPasses:
        typeof obj.maxExtractionPasses === 'number'
          ? obj.maxExtractionPasses
          : DEFAULT_PROMPT_CONFIG.maxExtractionPasses,
    };
  } catch {
    return DEFAULT_PROMPT_CONFIG;
  }
}
