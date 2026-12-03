import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, writeAuditEvent, type AppContext } from '../auth/session.js';
import {
  answerDeskAssistant,
  type AssistantCaseContext,
  type AssistantWorkspaceContext,
} from '../domain/assistant.js';
import { areAllGateChecksPassed, isGateStale } from '../domain/gate.js';
import { parseExtractionPromptConfig } from '../domain/geminiAdapter.js';
import { evaluateTriage } from '../domain/triage.js';
import type {
  ApplicationRecord,
  DocumentRecord,
  GateCheckRecord,
  LabValueRecord,
} from '../domain/types.js';

const askSchema = z.object({
  question: z.string().trim().min(1, 'Please enter a question').max(1000),
  currentRoute: z.string().max(120).optional().default('/triage-board'),
  applicationId: z.string().trim().min(1).max(64).optional().nullable(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(2000),
      }),
    )
    .max(12)
    .optional()
    .default([]),
});

function loadCaseContext(ctx: AppContext, applicationId: string): AssistantCaseContext | null {
  const appRow = ctx.db
    .prepare('SELECT * FROM applications WHERE id = ?')
    .get(applicationId) as ApplicationRecord | undefined;
  if (!appRow) return null;

  const documents = ctx.db
    .prepare('SELECT * FROM documents WHERE application_id = ? ORDER BY id')
    .all(applicationId) as DocumentRecord[];
  const labValues = ctx.db
    .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
    .all(applicationId) as LabValueRecord[];
  const gateChecks = ctx.db
    .prepare('SELECT * FROM gate_checks WHERE application_id = ? ORDER BY revision DESC, id')
    .all(applicationId) as GateCheckRecord[];

  const latestRevision =
    gateChecks.length > 0 ? Math.max(...gateChecks.map((g) => g.revision)) : 0;
  const currentGateChecks = gateChecks.filter((g) => g.revision === latestRevision);

  return {
    application: appRow,
    triage: evaluateTriage(appRow),
    documents,
    labValues,
    gateChecks: currentGateChecks,
    gateStale: isGateStale(appRow.revision, gateChecks),
    allGateChecksPassed: areAllGateChecksPassed(appRow.revision, gateChecks),
  };
}

function loadWorkspaceContext(ctx: AppContext, role: string): AssistantWorkspaceContext {
  const apps = ctx.db
    .prepare('SELECT id, board_column, days_elapsed, reschedule_risk, triage_tag FROM applications ORDER BY id')
    .all() as Array<{
    id: string;
    board_column: string;
    days_elapsed: number;
    reschedule_risk: number;
    triage_tag: string;
  }>;

  const byColumn: Record<string, number> = {};
  const rescheduleRiskIds: string[] = [];
  const waiverCandidateIds: string[] = [];
  for (const a of apps) {
    byColumn[a.board_column] = (byColumn[a.board_column] ?? 0) + 1;
    if (a.reschedule_risk === 1 || a.days_elapsed > 7) rescheduleRiskIds.push(a.id);
    if (a.triage_tag === 'Waiver Candidate') waiverCandidateIds.push(a.id);
  }

  const workspace: AssistantWorkspaceContext = {
    boardSummary: {
      totalApplications: apps.length,
      byColumn,
      rescheduleRiskIds,
      waiverCandidateIds,
    },
  };

  if (role === 'underwriter' || role === 'ops' || role === 'admin') {
    const actions = ctx.db
      .prepare('SELECT application_id, action_type, status, released_at FROM actions ORDER BY released_at DESC LIMIT 5')
      .all() as Array<{ application_id: string; action_type: string; status: string; released_at: string }>;
    const countRow = ctx.db.prepare('SELECT COUNT(*) AS cnt FROM actions').get() as { cnt: number };
    workspace.actionQueueSummary = {
      totalQueued: countRow.cnt,
      recentActions: actions,
    };
  }

  if (role === 'cuo' || role === 'admin') {
    const costRows = ctx.db
      .prepare('SELECT model, cost_inr FROM cost_entries')
      .all() as Array<{ model: string; cost_inr: number }>;
    const rateRow = ctx.db
      .prepare("SELECT value FROM system_config WHERE key = 'inr_per_usd'")
      .get() as { value: string } | undefined;
    const inrPerUsd = Number(rateRow?.value ?? '84.5');
    const totalInr = Number(costRows.reduce((acc, r) => acc + r.cost_inr, 0).toFixed(2));
    const totalUsd = Number((totalInr / inrPerUsd).toFixed(2));
    const byModel: Record<string, { calls: number; costInr: number }> = {};
    for (const r of costRows) {
      const entry = byModel[r.model] ?? { calls: 0, costInr: 0 };
      entry.calls += 1;
      entry.costInr = Number((entry.costInr + r.cost_inr).toFixed(2));
      byModel[r.model] = entry;
    }
    workspace.costSummary = {
      totalInr,
      totalUsd,
      inrPerUsd,
      totalCalls: costRows.length,
      byModel,
    };

    const runs = ctx.db
      .prepare('SELECT id, application_id, outcome, attempts FROM workflow_runs ORDER BY created_at DESC LIMIT 10')
      .all() as Array<{ id: string; application_id: string; outcome: string; attempts: number }>;
    const runCount = ctx.db.prepare('SELECT COUNT(*) AS cnt FROM workflow_runs').get() as { cnt: number };
    workspace.auditSummary = {
      totalRuns: runCount.cnt,
      runs,
    };
  }

  if (role === 'admin') {
    const latestRule = ctx.db
      .prepare('SELECT version, reinsurer_signoff FROM rule_versions ORDER BY version DESC LIMIT 1')
      .get() as { version: number; reinsurer_signoff: number } | undefined;
    const latestBt = ctx.db
      .prepare('SELECT passed FROM rule_backtests ORDER BY created_at DESC LIMIT 1')
      .get() as { passed: number } | undefined;
    workspace.ruleSummary = {
      latestVersion: latestRule?.version ?? 1,
      reinsurerSignoff: latestRule?.reinsurer_signoff === 1,
      lastBacktestPassed: latestBt ? latestBt.passed === 1 : null,
    };

    const components = ctx.db
      .prepare('SELECT component, status FROM system_health ORDER BY id ASC')
      .all() as Array<{ component: string; status: string }>;
    workspace.healthSummary = { components };
  }

  return workspace;
}

export function registerAssistantRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/assistant/ask', { preHandler: requireAuth(ctx) }, async (request, reply) => {
    const parsed = askSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }

    const { question, currentRoute, applicationId, history } = parsed.data;
    let caseContext: AssistantCaseContext | null = null;
    if (applicationId) {
      caseContext = loadCaseContext(ctx, applicationId);
      if (!caseContext) {
        return reply.status(404).send({ error: `Application ${applicationId} not found` });
      }
    }

    const outageRow = ctx.db
      .prepare("SELECT value FROM system_config WHERE key = 'outage_simulated'")
      .get() as { value: string } | undefined;
    const outageSimulated = outageRow?.value === 'true';

    const fxRow = ctx.db
      .prepare("SELECT value FROM system_config WHERE key = 'inr_per_usd'")
      .get() as { value: string } | undefined;
    const parsedFx = fxRow ? Number(fxRow.value) : 84.5;
    const inrPerUsd = Number.isFinite(parsedFx) && parsedFx > 0 ? parsedFx : 84.5;

    const promptRow = ctx.db
      .prepare(
        "SELECT content FROM rule_versions WHERE rule_set = 'extraction_prompts' ORDER BY version DESC LIMIT 1",
      )
      .get() as { content: string } | undefined;
    const promptConfig = parseExtractionPromptConfig(promptRow?.content);

    const dpiaStatus = ctx.dpiaStatus();
    const liveLlmAllowed = ctx.providerMode() === 'live';
    const workspaceContext = loadWorkspaceContext(ctx, request.currentUser!.role);

    const result = await answerDeskAssistant({
      user: request.currentUser!,
      question,
      currentRoute,
      caseContext,
      workspaceContext,
      history,
      liveLlmAllowed,
      dpiaStatus,
      outageSimulated,
      promptConfig,
      geminiInvoker: ctx.geminiInvoker,
      inrPerUsd,
    });

    const nowIso = ctx.now().toISOString();

    ctx.db.transaction(() => {
      if (result.mode === 'live' && result.costInr > 0) {
        ctx.db
          .prepare(
            `INSERT INTO cost_entries (
              id, application_id, step_name, endpoint, model, outcome, scan_quality_flag, latency_ms, cost_inr, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            `cost-${crypto.randomUUID()}`,
            caseContext?.application.id ?? 'CV-2026-4101',
            'Desk Assistant Guidance',
            'gemini-api (in-region-configured)',
            result.model,
            result.fallbackUsed ? 'fallback' : 'verified',
            'good',
            result.latencyMs,
            result.costInr,
            nowIso,
          );
      }

      writeAuditEvent(ctx.db, {
        actorId: request.currentUser!.id,
        action: 'ASSISTANT_QUERY',
        entityType: caseContext ? 'application' : 'workspace',
        entityId: caseContext?.application.id ?? currentRoute,
        payload: {
          role: request.currentUser!.role,
          route: currentRoute,
          mode: result.mode,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          usage: result.usage,
        },
        createdAt: nowIso,
      });
    })();

    return result;
  });
}
