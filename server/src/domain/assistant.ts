import { z } from 'zod';
import {
  calculateGeminiCostInr,
  invokeGeminiJson,
  type ExtractionPromptConfig,
  type GeminiInvoker,
  type GeminiUsage,
} from './geminiAdapter.js';
import type { TriageEvaluation } from './triage.js';
import type {
  ApplicationRecord,
  DocumentRecord,
  GateCheckRecord,
  LabValueRecord,
  Role,
  SafeUser,
} from './types.js';

export interface AssistantCaseContext {
  application: ApplicationRecord;
  triage: TriageEvaluation;
  documents: DocumentRecord[];
  labValues: LabValueRecord[];
  gateChecks: GateCheckRecord[];
  gateStale: boolean;
  allGateChecksPassed: boolean;
}

export interface AssistantWorkspaceContext {
  boardSummary: {
    totalApplications: number;
    byColumn: Record<string, number>;
    rescheduleRiskIds: string[];
    waiverCandidateIds: string[];
  };
  costSummary?: {
    totalInr: number;
    totalUsd: number;
    inrPerUsd: number;
    totalCalls: number;
    byModel: Record<string, { calls: number; costInr: number }>;
  };
  actionQueueSummary?: {
    totalQueued: number;
    recentActions: Array<{
      application_id: string;
      action_type: string;
      status: string;
      released_at: string;
    }>;
  };
  auditSummary?: {
    totalRuns: number;
    runs: Array<{ id: string; application_id: string; outcome: string; attempts: number }>;
  };
  ruleSummary?: {
    latestVersion: number;
    reinsurerSignoff: boolean;
    lastBacktestPassed: boolean | null;
  };
  healthSummary?: {
    components: Array<{ component: string; status: string }>;
  };
}

export interface AssistantRequest {
  user: SafeUser;
  question: string;
  currentRoute: string;
  caseContext: AssistantCaseContext | null;
  workspaceContext?: AssistantWorkspaceContext | null;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  liveLlmAllowed: boolean;
  dpiaStatus: 'approved' | 'pending';
  outageSimulated: boolean;
  promptConfig: ExtractionPromptConfig;
  geminiInvoker: GeminiInvoker | null;
  inrPerUsd?: number;
}

export interface AssistantResponse {
  answer: string;
  mode: 'live' | 'offline';
  model: string;
  fallbackUsed: boolean;
  usage?: GeminiUsage;
  latencyMs: number;
  costInr: number;
  safetyNote: string;
}

const assistantJsonSchema = z.object({
  answer: z.string().min(1),
});

const ROLE_CAPABILITIES: Record<Role, string> = {
  underwriter:
    'You are signed in as an Underwriter. You can view the Triage Board, open Case Drawers, run PDF extraction, edit/verify flagged lab values, generate 120-second Underwriter Override Codes, release verified actions to the Action Queue, refer cases to the reinsurer, and inspect the Action Queue.',
  ops: 'You are signed in as an Operations Coordinator. You can view the Triage Board, open Case Drawers, run PDF extraction, edit/verify flagged lab values, release verified actions or pre-approved appointment nudges to the Action Queue, refer cases to the reinsurer, and inspect the Action Queue. (Underwriter Override Codes are restricted to underwriters.)',
  cuo: 'You are signed in as Chief Underwriting Officer (CUO). You have read-only access to the Triage Board and Case Drawers, plus full access to the Audit Ledger and Cost Lens. Operational actions (Verification Gate, Release, Rule Lab, Health Desk) are restricted.',
  admin:
    'You are signed in as Admin. You can inspect Triage Board (read-only), Action Queue, Audit Ledger, Cost Lens, and manage Rule Lab (requires 50-case back-test pass within 1 hour before saving) and Health Desk (outage simulation with confirmation). Underwriting releases and override codes are restricted for segregation of duties.',
};

function describeScreen(route: string): string {
  if (route.startsWith('/action-queue')) {
    return 'Action Queue: Shows human-confirmed triage and pre-approved WhatsApp/SMS nudge records queued for scheduled batch windows. Click any row to inspect its immutable audit trail.';
  }
  if (route.startsWith('/audit-ledger')) {
    return 'Audit Ledger: Read-only table of end-to-end workflow runs (Intake → Triage → Extraction → Citation Gate → Human Sign-off). Click a run to view step timestamps and PDF citations.';
  }
  if (route.startsWith('/cost-lens')) {
    return 'Cost Lens: Tracks INR and USD AI extraction spend, daily costs, model call logs, and editable 210,000-app annual volume & avoided clinic medical cost assumptions.';
  }
  if (route.startsWith('/rule-lab')) {
    return 'Rule Lab: Edit Medical Waiver Thresholds, Fraud Rules, Lab Extraction Prompts (including Prompt Tone presets), and Citation Gate Checks. Save version stays disabled until a 50-case back-test passes on the exact current JSON.';
  }
  if (route.startsWith('/health-desk')) {
    return 'Health Desk: Displays health of the AI Gateway, PDF Ingestor, and Batch Connector alongside DPIA status, plus the confirmed "Simulate endpoint outage" switch.';
  }
  return 'Triage Board: Displays all 12 applications across 4 stages (New Intake & Triage, Awaiting Medicals (Clinic), Lab PDF Received — Verify, Ready for Decision), turnaround/drop-out metrics, channel filters, and Reschedule Risk badges (>7 days elapsed). Click any card to open its Case Drawer.';
}

function summarizeCaseOffline(ctx: AssistantCaseContext, user: SafeUser): string {
  const { application: app, triage, labValues, gateChecks, gateStale, allGateChecksPassed } = ctx;
  const lines: string[] = [];

  lines.push(
    `Case ${app.id} (${app.masked_name}): ${app.channel}, ₹${app.sum_assured_lakh} Lakhs, Age ${app.age}, Stage "${app.stage}", Triage "${app.triage_tag}", Reinsurer "${app.reinsurer_status}", Revision ${app.revision}.`,
  );

  const failedTriage = triage.checks.filter((c) => !c.passed);
  if (failedTriage.length > 0) {
    lines.push(
      `Triage rules not met: ${failedTriage.map((c) => `${c.label} (${c.reason})`).join('; ')}.`,
    );
  } else {
    lines.push('All 7 applicant triage rules pass.');
  }

  const unverifiedLabs = labValues.filter(
    (l) => l.status !== 'verified' || l.confidence < 0.98 || l.scan_quality !== 'good',
  );
  if (unverifiedLabs.length > 0) {
    lines.push(
      `Flagged lab values needing manual PDF check: ${unverifiedLabs
        .map((l) => `${l.name} = ${l.value} ${l.unit} (Page ${l.page}, Line ${l.line}, conf ${l.confidence.toFixed(2)}, scan ${l.scan_quality})`)
        .join('; ')}.`,
    );
  } else if (labValues.length === 0) {
    if (app.triage_tag === 'Waiver Candidate' && app.reinsurer_status === 'Approved') {
      lines.push('No lab PDF required: medical tests are waived by reinsurer approval.');
    } else if (app.triage_tag === 'Waiver Candidate') {
      lines.push(
        `No lab PDF uploaded yet because this is a Waiver Candidate with reinsurer status "${app.reinsurer_status}".`,
      );
    } else {
      lines.push('No diagnostic lab PDF has been uploaded yet (awaiting clinic report).');
    }
  } else {
    lines.push(`All ${labValues.length} extracted lab values are verified with >= 0.98 confidence.`);
  }

  if (gateStale) {
    lines.push('Gate status is stale for the current revision—click "Re-verify Gate" before releasing.');
  } else if (allGateChecksPassed) {
    if (app.triage_tag === 'Waiver Candidate' && app.reinsurer_status !== 'Approved') {
      lines.push('Waiver release is blocked by Safety Rule 5 until Reinsurer Status is "Approved".');
    } else if (user.role === 'underwriter' || user.role === 'ops') {
      lines.push(
        'All 5 gate checks pass. You can release to the Batch Queue in Step 3 (or Refer to Reinsurer).',
      );
    } else {
      lines.push('All 5 gate checks pass. Only Underwriter or Ops roles can release to the Batch Queue.');
    }
  } else {
    const failedGate = gateChecks.filter((g) => g.passed === 0);
    lines.push(
      `Blocking gate checks: ${failedGate.map((g) => `${g.check_key}: ${g.detail}`).join('; ')}.`,
    );
  }

  if (user.role === 'underwriter' || user.role === 'ops') {
    if (unverifiedLabs.length > 0) {
      lines.push(
        'Recommended next step: Open Verification Gate → Step 2 (Refine / Nudge), verify the flagged value against the PDF on the left, and click "Save & Re-verify".',
      );
    } else if (app.triage_tag === 'Waiver Candidate' && app.reinsurer_status !== 'Approved') {
      lines.push(
        'Recommended next step: Open Verification Gate → Step 3 (Release) and use "Refer to Reinsurer" (reason >= 10 chars) to request waiver approval.',
      );
    }
  }

  return lines.join('\n\n');
}

export function buildOfflineAssistantAnswer(req: AssistantRequest): string {
  const q = req.question.toLowerCase();

  if (q.includes('write') && (q.includes('whatsapp') || q.includes('sms') || q.includes('message'))) {
    return [
      'Safety Rule 8 prohibits free-text or AI-generated messages to customers.',
      'To send an appointment reminder, open a case → Verification Gate → Step 2 (Refine / Nudge) and select one of the three pre-approved templates (Clinic Appointment Slot Reminder, Home Phlebotomy Scheduling Offer, or Reschedule Prevention Follow-up), then queue it in Step 3.',
    ].join('\n\n');
  }

  if (q.includes('approve') || q.includes('decline') || q.includes('should i issue')) {
    return [
      'Assistive use only: Crestview Underwriting Desk never approves, declines, or prices a policy.',
      req.caseContext
        ? summarizeCaseOffline(req.caseContext, req.user)
        : 'A qualified human underwriter verifies all evidence and releases triage records to the Nightly Policy Admin Batch.',
    ].join('\n\n');
  }

  if (q.includes('spend') || q.includes('cost') || q.includes('inr') || q.includes('usd')) {
    if (req.workspaceContext?.costSummary) {
      const c = req.workspaceContext.costSummary;
      const modelBreakdown = Object.entries(c.byModel)
        .map(([m, stats]) => `${m}: ${stats.calls} call(s), ₹${stats.costInr.toFixed(2)}`)
        .join('; ');
      return [
        `Total recorded spend on Cost Lens: ₹${c.totalInr.toFixed(2)} ($${c.totalUsd.toFixed(2)} USD @ ₹${c.inrPerUsd}/USD) across ${c.totalCalls} logged model call(s).`,
        modelBreakdown ? `Breakdown by model: ${modelBreakdown}.` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    }
    return 'Cost Lens spend totals are only available for Chief Underwriting Officer (cuo) and Admin roles (Not available for your role).';
  }

  if (q.includes('reschedule') || q.includes('board') || q.includes('how many') || q.includes('waiver candidate')) {
    if (req.workspaceContext?.boardSummary) {
      const b = req.workspaceContext.boardSummary;
      const colSummary = Object.entries(b.byColumn)
        .map(([col, cnt]) => `${col}: ${cnt}`)
        .join(', ');
      return [
        `Triage Board summary (${b.totalApplications} total applications): ${colSummary}.`,
        `Reschedule Risk cases (${b.rescheduleRiskIds.length}): ${b.rescheduleRiskIds.join(', ') || 'None'}.`,
        `Waiver Candidate cases (${b.waiverCandidateIds.length}): ${b.waiverCandidateIds.join(', ') || 'None'}.`,
      ].join('\n\n');
    }
  }

  if (q.includes('queue') || q.includes('action')) {
    if (req.workspaceContext?.actionQueueSummary) {
      const aq = req.workspaceContext.actionQueueSummary;
      if (aq.totalQueued === 0) {
        return 'The Action Queue currently has 0 queued actions. Release a verified case from Verification Gate Step 3 to populate it.';
      }
      return `Action Queue has ${aq.totalQueued} queued record(s). Latest: ${aq.recentActions
        .map((a) => `${a.application_id} (${a.action_type} — ${a.status})`)
        .join('; ')}.`;
    }
    return 'Action Queue is not available for your role.';
  }

  if (req.caseContext && (q.includes('case') || q.includes('cv-') || q.includes('this') || q.includes('why') || q.includes('next') || q.includes('block') || q.includes('pdf') || q.includes('gate') || q.includes('lab') || q.includes('waiver') || q.includes('reinsurer'))) {
    return summarizeCaseOffline(req.caseContext, req.user);
  }

  if (q.includes('role') || q.includes('can i do') || q.includes('permission')) {
    return `${ROLE_CAPABILITIES[req.user.role]}\n\nCurrent screen: ${describeScreen(req.currentRoute)}`;
  }

  if (q.includes('dpia') || q.includes('outage') || q.includes('model') || q.includes('gemini')) {
    return [
      `Gateway status: DPIA is "${req.dpiaStatus}"${req.outageSimulated ? ' and outage simulation is ACTIVE ("Fallback to manual PDF queue")' : ''}.`,
      `Configured extraction models: primary ${req.promptConfig.primaryModel}, fallback ${req.promptConfig.fallbackModel} (blocked until DPIA is approved and PROVIDER_MODE=live).`,
      req.caseContext ? summarizeCaseOffline(req.caseContext, req.user) : describeScreen(req.currentRoute),
    ].join('\n\n');
  }

  if (q.includes('rule lab') || q.includes('back-test') || q.includes('backtest')) {
    return 'Rule Lab (Admin only) lets you edit Medical Waiver Thresholds, Fraud Rules, Lab Extraction Prompts, and Citation Gate Checks. "Save version" stays disabled until "Run back-test set" passes on the exact current text across 50 synthetic cases within 1 hour, and reinsurer sign-off is required before production activation.';
  }

  const parts = [
    ROLE_CAPABILITIES[req.user.role],
    describeScreen(req.currentRoute),
  ];
  if (req.caseContext) {
    parts.push(summarizeCaseOffline(req.caseContext, req.user));
  } else {
    parts.push('Tip: Click any application card on the Triage Board and ask me about that specific case!');
  }
  return parts.join('\n\n');
}

function buildLlmSystemInstruction(user: SafeUser): string {
  return [
    'You are the Crestview Underwriting Desk Assistant helping internal Crestview Life Insurance staff navigate the workspace.',
    `Active user role: ${user.role} (${user.channel_hub}).`,
    ROLE_CAPABILITIES[user.role],
    'STRICT SAFETY RULES (NEVER VIOLATE):',
    '1. Assistive guidance only. NEVER recommend approving, declining, or loading a policy. State clearly that a qualified human underwriter makes every policy decision.',
    '2. NEVER compose free-text customer SMS/WhatsApp messages. Direct users to the three pre-approved templates in Step 2 (Refine / Nudge).',
    '3. When citing lab values, ALWAYS include their exact PDF page, line, confidence, and whether they are verified or "Unverified — Manual Check Required".',
    '4. Only reference capabilities and data permitted for the user role above. When live workspace metrics (spend, board counts, queue, audit, rules, health) are included in the prompt, cite those exact figures directly rather than telling the user to look them up themselves.',
    '5. Keep answers concise, clear, and structured in short bullet points or paragraphs.',
    'Return ONLY valid JSON: {"answer": "<your helpful markdown/text response>"}.',
  ].join('\n');
}

function buildLlmPrompt(req: AssistantRequest): string {
  const sections: string[] = [
    `Current screen: ${req.currentRoute} (${describeScreen(req.currentRoute)})`,
    `DPIA status: ${req.dpiaStatus}, Outage simulated: ${req.outageSimulated}`,
  ];

  if (req.workspaceContext) {
    sections.push(`Role-Scoped Live Workspace Data:\n${JSON.stringify(req.workspaceContext, null, 2)}`);
  }

  if (req.caseContext) {
    const c = req.caseContext;
    sections.push(
      `Open Application Context:\n${JSON.stringify(
        {
          id: c.application.id,
          masked_name: c.application.masked_name,
          age: c.application.age,
          channel: c.application.channel,
          sum_assured_lakh: c.application.sum_assured_lakh,
          triage_tag: c.application.triage_tag,
          reinsurer_status: c.application.reinsurer_status,
          stage: c.application.stage,
          days_elapsed: c.application.days_elapsed,
          revision: c.application.revision,
          triageChecks: c.triage.checks,
          labValues: c.labValues,
          gateChecks: c.gateChecks,
          gateStale: c.gateStale,
          allGateChecksPassed: c.allGateChecksPassed,
        },
        null,
        2,
      )}`,
    );
  }

  if (req.history.length > 0) {
    const recent = req.history.slice(-4);
    sections.push(
      `Recent conversation:\n${recent.map((m) => `${m.role}: ${m.text}`).join('\n')}`,
    );
  }

  sections.push(`User question: ${req.question}`);
  return sections.join('\n\n');
}

export async function answerDeskAssistant(req: AssistantRequest): Promise<AssistantResponse> {
  const safetyNote = 'Assistive use only. A qualified human underwriter makes every policy decision.';

  // Safety Rule 6 & Outage fallback: never call live Gemini unless DPIA is approved, live mode is active, and no outage is simulated
  if (!req.liveLlmAllowed || req.dpiaStatus !== 'approved' || req.outageSimulated || !req.geminiInvoker) {
    const reason = req.outageSimulated
      ? 'offline-assistant (outage fallback)'
      : req.dpiaStatus !== 'approved'
        ? 'offline-assistant (DPIA pending)'
        : 'offline-assistant';

    return {
      answer: buildOfflineAssistantAnswer(req),
      mode: 'offline',
      model: reason,
      fallbackUsed: false,
      latencyMs: 12,
      costInr: 0,
      safetyNote,
    };
  }

  const systemInstruction = buildLlmSystemInstruction(req.user);
  const prompt = buildLlmPrompt(req);
  const inrPerUsd = req.inrPerUsd ?? 84.5;
  const startMs = Date.now();

  try {
    const res = await invokeGeminiJson(req.geminiInvoker, {
      model: req.promptConfig.primaryModel,
      systemInstruction,
      prompt,
      temperature: 0.2,
    });
    const parsed = assistantJsonSchema.parse(JSON.parse(res.text));
    const latencyMs = Math.max(1, Date.now() - startMs);
    const usage: GeminiUsage = res.usage ?? {
      promptTokens: Math.ceil((systemInstruction.length + prompt.length) / 4),
      outputTokens: Math.ceil(res.text.length / 4),
      thoughtsTokens: 0,
    };
    return {
      answer: parsed.answer,
      mode: 'live',
      model: req.promptConfig.primaryModel,
      fallbackUsed: false,
      usage,
      latencyMs,
      costInr: calculateGeminiCostInr(req.promptConfig.primaryModel, usage, inrPerUsd),
      safetyNote,
    };
  } catch {
    try {
      const resFallback = await invokeGeminiJson(req.geminiInvoker, {
        model: req.promptConfig.fallbackModel,
        systemInstruction,
        prompt,
        temperature: 0.2,
      });
      const parsed = assistantJsonSchema.parse(JSON.parse(resFallback.text));
      const latencyMs = Math.max(1, Date.now() - startMs);
      const usage: GeminiUsage = resFallback.usage ?? {
        promptTokens: Math.ceil((systemInstruction.length + prompt.length) / 4),
        outputTokens: Math.ceil(resFallback.text.length / 4),
        thoughtsTokens: 0,
      };
      return {
        answer: parsed.answer,
        mode: 'live',
        model: `${req.promptConfig.fallbackModel} (fallback)`,
        fallbackUsed: true,
        usage,
        latencyMs,
        costInr: calculateGeminiCostInr(req.promptConfig.fallbackModel, usage, inrPerUsd),
        safetyNote,
      };
    } catch {
      return {
        answer: buildOfflineAssistantAnswer(req),
        mode: 'offline',
        model: 'offline-assistant (model fallback)',
        fallbackUsed: true,
        latencyMs: Math.max(1, Date.now() - startMs),
        costInr: 0,
        safetyNote,
      };
    }
  }
}
