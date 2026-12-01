import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, writeAuditEvent, type AppContext } from '../auth/session.js';
import { answerDeskAssistant, type AssistantCaseContext } from '../domain/assistant.js';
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

    const promptRow = ctx.db
      .prepare(
        "SELECT content FROM rule_versions WHERE rule_set = 'extraction_prompts' ORDER BY version DESC LIMIT 1",
      )
      .get() as { content: string } | undefined;
    const promptConfig = parseExtractionPromptConfig(promptRow?.content);

    const dpiaStatus = ctx.dpiaStatus();
    const liveLlmAllowed = ctx.providerMode() === 'live';

    const result = await answerDeskAssistant({
      user: request.currentUser!,
      question,
      currentRoute,
      caseContext,
      history,
      liveLlmAllowed,
      dpiaStatus,
      outageSimulated,
      promptConfig,
      geminiInvoker: ctx.geminiInvoker,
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
        },
        createdAt: nowIso,
      });
    })();

    return result;
  });
}
