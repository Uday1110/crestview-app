import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, requireRoles, writeAuditEvent, type AppContext } from '../auth/session.js';
import { getSyntheticPdfFixture } from '../db/syntheticPdfs.js';
import {
  areAllGateChecksPassed,
  evaluateGateChecks,
  isGateStale,
  MAX_EXTRACTION_PASSES,
  SyntheticExtractionAdapter,
  type ExtractionResult,
} from '../domain/gate.js';
import {
  GeminiExtractionAdapter,
  parseExtractionPromptConfig,
  type ExtractionPromptConfig,
} from '../domain/geminiAdapter.js';
import { evaluateTriage } from '../domain/triage.js';
import {
  PREAPPROVED_TEMPLATES,
  type ApplicationRecord,
  type DocumentRecord,
  type GateCheckRecord,
  type LabValueRecord,
  type PreapprovedTemplateKey,
} from '../domain/types.js';

const syntheticAdapter = new SyntheticExtractionAdapter();

function getActivePromptConfig(ctx: AppContext): ExtractionPromptConfig {
  const row = ctx.db
    .prepare(
      `SELECT content FROM rule_versions WHERE rule_set = 'extraction_prompts' ORDER BY version DESC LIMIT 1`,
    )
    .get() as { content: string } | undefined;
  return parseExtractionPromptConfig(row?.content);
}

const editLabSchema = z.object({
  value: z.string().trim().min(1).max(32),
  confirmVerified: z.boolean().default(true),
});

const releaseSchema = z.object({
  action_type: z.enum(['medical_requirement_triage', 'preapproved_nudge']),
  template_key: z.string().optional(),
  expected_revision: z.number().int().positive().optional(),
  release_as_waiver: z.boolean().optional(),
});

const referSchema = z.object({
  reason: z.string().trim().min(10, 'Referral reason must be at least 10 characters'),
});

function computeLabDigest(app: ApplicationRecord, labs: LabValueRecord[]): string {
  const payload = JSON.stringify({
    applicationId: app.id,
    revision: app.revision,
    labs: labs
      .map((l) => ({ id: l.id, name: l.name, value: l.value, status: l.status }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function saveGateEvaluation(
  ctx: AppContext,
  app: ApplicationRecord,
  labs: LabValueRecord[],
): GateCheckRecord[] {
  const pdfFixture = getSyntheticPdfFixture(app.id);
  const evals = evaluateGateChecks({
    application: app,
    labValues: labs,
    pdfFixture,
  });
  const nowIso = ctx.now().toISOString();

  const insert = ctx.db.prepare(
    `INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  // Replace checks for this exact revision if already evaluated at this revision
  ctx.db
    .prepare('DELETE FROM gate_checks WHERE application_id = ? AND revision = ?')
    .run(app.id, app.revision);

  const saved: GateCheckRecord[] = [];
  for (const item of evals) {
    const id = `gc-${crypto.randomUUID()}`;
    const passedInt = item.passed ? 1 : 0;
    insert.run(id, app.id, item.check_key, passedInt, item.detail, nowIso, app.revision);
    saved.push({
      id,
      application_id: app.id,
      check_key: item.check_key,
      passed: passedInt,
      detail: item.detail,
      evaluated_at: nowIso,
      revision: app.revision,
    });
  }
  return saved;
}

function loadApplicationBundle(ctx: AppContext, id: string) {
  const app = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
    | ApplicationRecord
    | undefined;
  if (!app) return null;

  const documents = ctx.db
    .prepare('SELECT * FROM documents WHERE application_id = ? ORDER BY id')
    .all(id) as DocumentRecord[];
  const labValues = ctx.db
    .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
    .all(id) as LabValueRecord[];
  const gateChecks = ctx.db
    .prepare('SELECT * FROM gate_checks WHERE application_id = ? ORDER BY revision DESC, id')
    .all(id) as GateCheckRecord[];

  const latestRevision =
    gateChecks.length > 0 ? Math.max(...gateChecks.map((g) => g.revision)) : 0;
  const currentGateChecks = gateChecks.filter((g) => g.revision === latestRevision);
  const gateStale = isGateStale(app.revision, gateChecks);
  const allGateChecksPassed = areAllGateChecksPassed(app.revision, gateChecks);
  const triage = evaluateTriage(app);
  const pdfFixture = getSyntheticPdfFixture(app.id);

  const actions = ctx.db
    .prepare(
      `SELECT a.*, u.name AS released_by_name
       FROM actions a
       JOIN users u ON u.id = a.released_by
       WHERE a.application_id = ?
       ORDER BY a.created_at DESC`,
    )
    .all(id);

  return {
    application: app,
    triage,
    documents,
    labValues,
    gateChecks: currentGateChecks,
    gateStale,
    allGateChecksPassed,
    pdfFixture,
    actions,
    preapprovedTemplates: Object.values(PREAPPROVED_TEMPLATES),
    assistiveNote: 'Assistive use only. A qualified human underwriter makes every policy decision.',
  };
}

export function registerApplicationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/applications', { preHandler: requireAuth(ctx) }, async (request) => {
    const query = request.query as { channel?: string; q?: string };
    let sql = 'SELECT * FROM applications WHERE 1=1';
    const params: unknown[] = [];

    if (query.channel && query.channel !== 'All') {
      sql += ' AND channel = ?';
      params.push(query.channel);
    }
    if (query.q && query.q.trim().length > 0) {
      sql += ' AND (lower(id) LIKE ? OR lower(masked_name) LIKE ? OR lower(triage_tag) LIKE ?)';
      const term = `%${query.q.trim().toLowerCase()}%`;
      params.push(term, term, term);
    }
    sql += ' ORDER BY id ASC';

    const rows = ctx.db.prepare(sql).all(...params) as ApplicationRecord[];
    const items = rows.map((row) => ({
      ...row,
      triageEvaluation: evaluateTriage(row),
    }));

    return {
      applications: items,
      metrics: {
        medianTurnaroundDays: 19,
        proposedTargetDays: 5,
        daysWaitingForMedicals: 11,
        otherProcessDays: 8,
        dropOutRatePct: 27,
        proposedDropOutTargetPct: 12,
        dropOutDuringMedicalWaitPct: 70,
        targetNote: 'proposed, to confirm with sponsor',
      },
    };
  });

  app.get('/api/applications/:id', { preHandler: requireAuth(ctx) }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const bundle = loadApplicationBundle(ctx, id);
    if (!bundle) {
      return reply.status(404).send({ error: 'Application not found' });
    }
    return bundle;
  });

  app.get('/api/applications/:id/pdf', { preHandler: requireAuth(ctx) }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const appRow = ctx.db.prepare('SELECT id, masked_name FROM applications WHERE id = ?').get(id) as
      | { id: string; masked_name: string }
      | undefined;
    if (!appRow) {
      return reply.status(404).send({ error: 'Application not found' });
    }
    const fixture = getSyntheticPdfFixture(id);
    if (!fixture) {
      return {
        applicationId: id,
        fileName: `${id}_synthetic_placeholder.pdf`,
        syntheticLabel: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY (NO LAB UPLOAD YET)',
        pages: [
          {
            pageNumber: 1,
            lines: [
              { lineNumber: 1, text: 'SYNTHETIC DIAGNOSTIC PDF — DEMO FIXTURE ONLY' },
              { lineNumber: 2, text: `Case ${id} (${appRow.masked_name}) — Awaiting lab report upload` },
            ],
          },
        ],
      };
    }
    return fixture;
  });

  app.post(
    '/api/applications/:id/extract',
    { preHandler: requireRoles(ctx, ['underwriter', 'ops']) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const nextPass = Math.min(appRow.extraction_passes + 1, MAX_EXTRACTION_PASSES);
      const existingLabs = ctx.db
        .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
        .all(id) as LabValueRecord[];
      const pdfFixture = getSyntheticPdfFixture(id);
      const promptConfig = getActivePromptConfig(ctx);

      const outageRow = ctx.db
        .prepare("SELECT value FROM system_config WHERE key = 'outage_simulated'")
        .get() as { value: string } | undefined;
      const outageSimulated = outageRow?.value === 'true';

      const wantLiveLlm = ctx.providerMode() === 'live';

      if (wantLiveLlm && ctx.dpiaStatus() !== 'approved') {
        return reply.status(403).send({ error: 'Blocked until DPIA approved' });
      }
      if (wantLiveLlm && outageSimulated) {
        return reply.status(503).send({
          error: 'Fallback to manual PDF queue — In-Region Private AI Gateway outage simulated',
        });
      }

      if (!pdfFixture) {
        return reply.status(400).send({
          error: `No diagnostic lab PDF has been uploaded for ${id} yet; extraction applies after a lab PDF is received.`,
        });
      }

      let result: ExtractionResult;
      if (wantLiveLlm && ctx.geminiInvoker) {
        const fxRow = ctx.db
          .prepare("SELECT value FROM system_config WHERE key = 'inr_per_usd'")
          .get() as { value: string } | undefined;
        const parsedFx = fxRow ? Number(fxRow.value) : 84.5;
        const inrPerUsd = Number.isFinite(parsedFx) && parsedFx > 0 ? parsedFx : 84.5;
        const geminiAdapter = new GeminiExtractionAdapter(
          ctx.geminiInvoker,
          () => promptConfig,
          inrPerUsd,
        );
        try {
          result = await geminiAdapter.extract({
            applicationId: id,
            passNumber: nextPass,
            existingLabs,
            pdfFixture,
          });
        } catch (err) {
          return reply.status(502).send({
            error: `Fallback to manual PDF queue — ${err instanceof Error ? err.message : 'LLM extraction failed'}`,
          });
        }
      } else {
        result = await syntheticAdapter.extract({
          applicationId: id,
          passNumber: nextPass,
          existingLabs,
          pdfFixture,
        });
      }

      const nowIso = ctx.now().toISOString();

      ctx.db.transaction(() => {
        ctx.db
          .prepare('UPDATE applications SET extraction_passes = ? WHERE id = ?')
          .run(nextPass, id);

        for (const lab of result.labs) {
          const exists = ctx.db.prepare('SELECT id FROM lab_values WHERE id = ?').get(lab.id);
          if (exists) {
            ctx.db
              .prepare(
                `UPDATE lab_values
                 SET value = ?, unit = ?, page = ?, line = ?, confidence = ?, scan_quality = ?, flag = ?, status = ?
                 WHERE id = ?`,
              )
              .run(
                lab.value,
                lab.unit,
                lab.page,
                lab.line,
                lab.confidence,
                lab.scan_quality,
                lab.flag,
                lab.status,
                lab.id,
              );
          } else {
            ctx.db
              .prepare(
                `INSERT INTO lab_values (id, application_id, name, value, unit, page, line, confidence, scan_quality, flag, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                lab.id,
                id,
                lab.name,
                lab.value,
                lab.unit,
                lab.page,
                lab.line,
                lab.confidence,
                lab.scan_quality,
                lab.flag,
                lab.status,
              );
          }
        }

        const updatedApp = ctx.db
          .prepare('SELECT * FROM applications WHERE id = ?')
          .get(id) as ApplicationRecord;
        saveGateEvaluation(ctx, updatedApp, result.labs);

        ctx.db
          .prepare(
            `INSERT INTO cost_entries (
              id, application_id, step_name, endpoint, model, outcome, scan_quality_flag, latency_ms, cost_inr, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            `cost-${crypto.randomUUID()}`,
            id,
            `PDF Extraction Pass ${nextPass}`,
            result.endpoint,
            result.model,
            result.belowThreshold ? 'flagged' : 'verified',
            result.belowThreshold ? 'low' : 'good',
            result.latencyMs,
            result.costInr,
            nowIso,
          );

        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'EXTRACTION_PASS_RUN',
          entityType: 'application',
          entityId: id,
          payload: {
            passNumber: nextPass,
            maxPasses: MAX_EXTRACTION_PASSES,
            model: result.model,
            fallbackUsed: Boolean(result.fallbackUsed),
            promptTone: result.promptTone ?? promptConfig.promptTone,
            belowThreshold: result.belowThreshold,
            blockingMessage: result.blockingMessage,
            usage: result.usage,
          },
          createdAt: nowIso,
        });
      })();

      const bundle = loadApplicationBundle(ctx, id)!;
      return {
        ...bundle,
        extraction: {
          passNumber: result.passNumber,
          maxPasses: result.maxPasses,
          model: result.model,
          fallbackUsed: Boolean(result.fallbackUsed),
          promptTone: result.promptTone ?? promptConfig.promptTone,
          belowThreshold: result.belowThreshold,
          blockingMessage: result.blockingMessage,
          usage: result.usage,
        },
      };
    },
  );

  app.patch(
    '/api/applications/:id/labs/:labId',
    { preHandler: requireRoles(ctx, ['underwriter', 'ops']) },
    async (request, reply) => {
      const { id, labId } = request.params as { id: string; labId: string };
      const parsed = editLabSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Valid lab value is required' });
      }

      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const labRow = ctx.db
        .prepare('SELECT * FROM lab_values WHERE id = ? AND application_id = ?')
        .get(labId, id) as LabValueRecord | undefined;
      if (!labRow) {
        return reply.status(404).send({ error: 'Lab value not found' });
      }

      const nowIso = ctx.now().toISOString();
      const newRevision = appRow.revision + 1;

      ctx.db.transaction(() => {
        ctx.db
          .prepare(
            `UPDATE lab_values
             SET value = ?, confidence = 1.0, scan_quality = 'good', flag = NULL, status = 'verified'
             WHERE id = ?`,
          )
          .run(parsed.data.value, labId);

        ctx.db
          .prepare('UPDATE applications SET revision = ? WHERE id = ?')
          .run(newRevision, id);

        // Invalidate any active override codes on edit
        ctx.db
          .prepare(
            'UPDATE override_codes SET invalidated_at = ? WHERE application_id = ? AND invalidated_at IS NULL',
          )
          .run(nowIso, id);

        const updatedApp = ctx.db
          .prepare('SELECT * FROM applications WHERE id = ?')
          .get(id) as ApplicationRecord;
        const updatedLabs = ctx.db
          .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
          .all(id) as LabValueRecord[];

        const checks = saveGateEvaluation(ctx, updatedApp, updatedLabs);
        const allPass = checks.every((c) => c.passed === 1);
        if (allPass && updatedApp.board_column === 'Lab PDF Received — Verify') {
          ctx.db
            .prepare(
              `UPDATE applications SET stage = 'Ready for Decision', board_column = 'Ready for Decision' WHERE id = ?`,
            )
            .run(id);
        }

        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'LAB_VALUE_CORRECTED',
          entityType: 'lab_value',
          entityId: labId,
          payload: {
            applicationId: id,
            labName: labRow.name,
            previousValue: labRow.value,
            newValue: parsed.data.value,
            page: labRow.page,
            line: labRow.line,
            newRevision,
          },
          createdAt: nowIso,
        });
      })();

      return loadApplicationBundle(ctx, id);
    },
  );

  app.post(
    '/api/applications/:id/new-evidence',
    { preHandler: requireRoles(ctx, ['underwriter', 'ops', 'admin']) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const nowIso = ctx.now().toISOString();
      const newRevision = appRow.revision + 1;

      ctx.db.transaction(() => {
        ctx.db.prepare('UPDATE applications SET revision = ? WHERE id = ?').run(newRevision, id);
        ctx.db
          .prepare(
            'UPDATE override_codes SET invalidated_at = ? WHERE application_id = ? AND invalidated_at IS NULL',
          )
          .run(nowIso, id);

        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'NEW_DIAGNOSTIC_EVIDENCE_ARRIVED',
          entityType: 'application',
          entityId: id,
          payload: { previousRevision: appRow.revision, newRevision },
          createdAt: nowIso,
        });
      })();

      return loadApplicationBundle(ctx, id);
    },
  );

  app.post(
    '/api/applications/:id/verify',
    { preHandler: requireRoles(ctx, ['underwriter', 'ops']) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const labs = ctx.db
        .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
        .all(id) as LabValueRecord[];
      const nowIso = ctx.now().toISOString();

      ctx.db.transaction(() => {
        const checks = saveGateEvaluation(ctx, appRow, labs);
        const allPass = checks.every((c) => c.passed === 1);
        if (
          allPass &&
          appRow.stage !== 'Released to Policy Queue' &&
          appRow.stage !== 'Deferred / Referred'
        ) {
          ctx.db
            .prepare(
              `UPDATE applications SET stage = 'Ready for Decision', board_column = 'Ready for Decision' WHERE id = ?`,
            )
            .run(id);
        }
        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'GATE_VERIFIED',
          entityType: 'application',
          entityId: id,
          payload: { revision: appRow.revision, allPassed: allPass },
          createdAt: nowIso,
        });
      })();

      return loadApplicationBundle(ctx, id);
    },
  );

  app.post(
    '/api/applications/:id/release',
    { preHandler: requireRoles(ctx, ['underwriter', 'ops']) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = releaseSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid release payload' });
      }

      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const { action_type, template_key, expected_revision, release_as_waiver } = parsed.data;

      if (action_type === 'preapproved_nudge') {
        if (!template_key || !(template_key in PREAPPROVED_TEMPLATES)) {
          return reply.status(400).send({
            error: 'Pre-approved template key is required; free-text customer messages are prohibited',
          });
        }
      }

      const gateChecks = ctx.db
        .prepare('SELECT * FROM gate_checks WHERE application_id = ?')
        .all(id) as GateCheckRecord[];

      if (
        (expected_revision !== undefined && expected_revision !== appRow.revision) ||
        isGateStale(appRow.revision, gateChecks)
      ) {
        return reply.status(409).send({
          stale: true,
          error: 'New diagnostic evidence arrived after this check ran. Re-verify before releasing.',
        });
      }

      if (!areAllGateChecksPassed(appRow.revision, gateChecks)) {
        return reply.status(409).send({
          stale: false,
          error: 'All five verification gate checks must pass for the current revision before release.',
        });
      }

      // Safety rule 5: waiver cannot be released unless reinsurer status is "Approved"
      const isWaiverRelease =
        release_as_waiver === true ||
        (action_type === 'medical_requirement_triage' && appRow.triage_tag === 'Waiver Candidate');
      if (isWaiverRelease && appRow.reinsurer_status !== 'Approved') {
        return reply.status(409).send({
          error: `Waiver cannot be released while reinsurer status is "${appRow.reinsurer_status}" (must be "Approved").`,
        });
      }

      const nowIso = ctx.now().toISOString();
      const actionId = `act-${crypto.randomUUID()}`;
      const queueStatus =
        action_type === 'medical_requirement_triage'
          ? 'Queued for Nightly Policy Batch'
          : 'Queued for Approved SMS/WhatsApp Gateway';

      ctx.db.transaction(() => {
        ctx.db
          .prepare(
            `INSERT INTO actions (
              id, application_id, action_type, template_key, status, released_by, released_at, invalidated_by_revision, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
          )
          .run(
            actionId,
            id,
            action_type,
            action_type === 'preapproved_nudge' ? (template_key as PreapprovedTemplateKey) : null,
            queueStatus,
            request.currentUser!.id,
            nowIso,
            nowIso,
          );

        ctx.db
          .prepare(
            `UPDATE applications SET stage = 'Released to Policy Queue', board_column = 'Completed' WHERE id = ?`,
          )
          .run(id);

        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'ACTION_RELEASED_TO_QUEUE',
          entityType: 'action',
          entityId: actionId,
          payload: {
            applicationId: id,
            action_type,
            template_key: template_key ?? null,
            queueStatus,
            revision: appRow.revision,
            releasedByName: request.currentUser!.name,
            releasedByRole: request.currentUser!.role,
          },
          createdAt: nowIso,
        });
      })();

      return {
        ok: true,
        actionId,
        queueStatus,
        bundle: loadApplicationBundle(ctx, id),
      };
    },
  );

  app.post(
    '/api/applications/:id/refer',
    { preHandler: requireRoles(ctx, ['underwriter', 'ops']) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = referSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .status(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Reason must be at least 10 characters' });
      }

      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const nowIso = ctx.now().toISOString();
      ctx.db.transaction(() => {
        const nextReinsurerStatus =
          appRow.reinsurer_status === 'Not requested' ? 'Pending' : appRow.reinsurer_status;

        ctx.db
          .prepare(
            `UPDATE applications
             SET stage = 'Deferred / Referred',
                 board_column = 'Completed',
                 reinsurer_status = ?,
                 refer_reason = ?
             WHERE id = ?`,
          )
          .run(nextReinsurerStatus, parsed.data.reason, id);

        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'REFERRED_TO_REINSURER',
          entityType: 'application',
          entityId: id,
          payload: {
            reason: parsed.data.reason,
            previousStage: appRow.stage,
            reinsurerStatus: nextReinsurerStatus,
          },
          createdAt: nowIso,
        });
      })();

      return loadApplicationBundle(ctx, id);
    },
  );

  app.post(
    '/api/applications/:id/override-code',
    { preHandler: requireRoles(ctx, ['underwriter']) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const labs = ctx.db
        .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
        .all(id) as LabValueRecord[];
      const contentDigest = computeLabDigest(appRow, labs);
      const now = ctx.now();
      const nowIso = now.toISOString();
      const expiresAt = new Date(now.getTime() + 120 * 1000).toISOString();
      const code = `CV-OVR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const recordId = `ovr-${crypto.randomUUID()}`;

      ctx.db.transaction(() => {
        ctx.db
          .prepare(
            'UPDATE override_codes SET invalidated_at = ? WHERE application_id = ? AND invalidated_at IS NULL',
          )
          .run(nowIso, id);

        ctx.db
          .prepare(
            `INSERT INTO override_codes (
              id, code, application_id, revision, content_digest, created_by, created_at, expires_at, invalidated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          )
          .run(recordId, code, id, appRow.revision, contentDigest, request.currentUser!.id, nowIso, expiresAt);

        writeAuditEvent(ctx.db, {
          actorId: request.currentUser!.id,
          action: 'OVERRIDE_CODE_GENERATED',
          entityType: 'application',
          entityId: id,
          payload: {
            codeId: recordId,
            revision: appRow.revision,
            contentDigest,
            expiresAt,
          },
          createdAt: nowIso,
        });
      })();

      return {
        id: recordId,
        code,
        applicationId: id,
        revision: appRow.revision,
        contentDigest,
        createdAt: nowIso,
        expiresAt,
        ttlSeconds: 120,
      };
    },
  );

  app.get(
    '/api/applications/:id/override-code/validate',
    { preHandler: requireAuth(ctx) },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { code } = request.query as { code?: string };
      if (!code) {
        return reply.status(400).send({ error: 'code query parameter is required' });
      }

      const appRow = ctx.db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
        | ApplicationRecord
        | undefined;
      if (!appRow) {
        return reply.status(404).send({ error: 'Application not found' });
      }

      const row = ctx.db
        .prepare('SELECT * FROM override_codes WHERE application_id = ? AND code = ? ORDER BY created_at DESC LIMIT 1')
        .get(id, code) as
        | {
            id: string;
            code: string;
            revision: number;
            content_digest: string;
            expires_at: string;
            invalidated_at: string | null;
          }
        | undefined;

      if (!row) {
        return { valid: false, reason: 'Code not found', remainingSeconds: 0 };
      }
      if (row.invalidated_at) {
        return {
          valid: false,
          reason: 'Invalidated by subsequent edit or new diagnostic evidence',
          remainingSeconds: 0,
        };
      }
      const labs = ctx.db
        .prepare('SELECT * FROM lab_values WHERE application_id = ? ORDER BY page, line')
        .all(id) as LabValueRecord[];
      const currentDigest = computeLabDigest(appRow, labs);
      if (row.revision !== appRow.revision || row.content_digest !== currentDigest) {
        return {
          valid: false,
          reason: 'Application revision or lab digest changed after code generation',
          remainingSeconds: 0,
        };
      }

      const nowMs = ctx.now().getTime();
      const expMs = new Date(row.expires_at).getTime();
      if (nowMs >= expMs) {
        return { valid: false, reason: 'Code expired', remainingSeconds: 0 };
      }

      return {
        valid: true,
        remainingSeconds: Math.ceil((expMs - nowMs) / 1000),
      };
    },
  );
}
