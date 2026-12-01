import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import type { GeminiInvoker } from './domain/geminiAdapter.js';

const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'CrestviewDemo!2026';

describe('Crestview Underwriting Desk API', () => {
  let db: Database.Database;
  let app: FastifyInstance;
  let registeredRoutes: string[];
  let currentNow: Date;
  let dpiaMode: 'pending' | 'approved';

  beforeEach(async () => {
    currentNow = new Date('2026-11-28T10:30:00.000Z');
    dpiaMode = 'pending';
    db = openDatabase(':memory:');
    runMigrations(db);
    seedDatabase(db, { now: currentNow });
    const built = buildApp({
      db,
      now: () => currentNow,
      dpiaStatus: () => dpiaMode,
      autoSeed: false,
    });
    app = built.app;
    registeredRoutes = built.registeredRoutes;
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  async function loginAs(email: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: DEMO_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { user: Record<string, unknown> };
    expect(body.user).not.toHaveProperty('password_hash');
    const setCookie = res.headers['set-cookie'];
    const cookieStr = Array.isArray(setCookie) ? setCookie[0]! : String(setCookie);
    return cookieStr.split(';')[0]!;
  }

  it('logs in all four roles without returning password_hash', async () => {
    for (const [email, expectedRole] of [
      ['underwriter@crestviewlife.in', 'underwriter'],
      ['ops@crestviewlife.in', 'ops'],
      ['cuo@crestviewlife.in', 'cuo'],
      ['admin@crestviewlife.in', 'admin'],
    ] as const) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password: DEMO_PASSWORD },
      });
      expect(res.statusCode).toBe(200);
      const data = res.json() as { user: Record<string, unknown> };
      expect(data.user.role).toBe(expectedRole);
      expect(data.user.password_hash).toBeUndefined();
      expect(JSON.stringify(data)).not.toContain('scrypt:');
    }
  });

  it('expires sessions after 30 minutes of inactivity', async () => {
    const cookie = await loginAs('underwriter@crestviewlife.in');

    // 29 minutes later -> still active
    currentNow = new Date(currentNow.getTime() + 29 * 60 * 1000);
    const activeRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(activeRes.statusCode).toBe(200);

    // 31 minutes of idle time later -> expired
    currentNow = new Date(currentNow.getTime() + 31 * 60 * 1000);
    const expiredRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(expiredRes.statusCode).toBe(401);
  });

  it('allows underwriter and ops to release, while cuo and admin receive 403', async () => {
    const cuoCookie = await loginAs('cuo@crestviewlife.in');
    const adminCookie = await loginAs('admin@crestviewlife.in');
    const uwCookie = await loginAs('underwriter@crestviewlife.in');
    const opsCookie = await loginAs('ops@crestviewlife.in');

    const cuoRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4112/release',
      headers: { cookie: cuoCookie },
      payload: { action_type: 'medical_requirement_triage' },
    });
    expect(cuoRes.statusCode).toBe(403);

    const adminRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4112/release',
      headers: { cookie: adminCookie },
      payload: { action_type: 'medical_requirement_triage' },
    });
    expect(adminRes.statusCode).toBe(403);

    // Underwriter releases CV-2026-4112 (all 5 gate checks pass)
    const uwRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4112/release',
      headers: { cookie: uwCookie },
      payload: { action_type: 'medical_requirement_triage', expected_revision: 1 },
    });
    expect(uwRes.statusCode).toBe(200);
    expect(uwRes.json().queueStatus).toBe('Queued for Nightly Policy Batch');

    // Ops releases CV-2026-4108 with pre-approved nudge
    const opsRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4108/release',
      headers: { cookie: opsCookie },
      payload: {
        action_type: 'preapproved_nudge',
        template_key: 'clinic_slot_reminder_en',
        expected_revision: 1,
      },
    });
    expect(opsRes.statusCode).toBe(200);
    expect(opsRes.json().queueStatus).toBe('Queued for Approved SMS/WhatsApp Gateway');
  });

  it('prevents releasing a waiver when reinsurer status is Not requested or Pending', async () => {
    const uwCookie = await loginAs('underwriter@crestviewlife.in');

    // Give CV-2026-4101 (Not requested) and CV-2026-4102 (Pending) verified lab values and passing gate
    for (const appId of ['CV-2026-4101', 'CV-2026-4102']) {
      db.prepare(
        `INSERT INTO lab_values (id, application_id, name, value, unit, page, line, confidence, scan_quality, flag, status)
         VALUES (?, ?, 'Fasting Glucose', '90', 'mg/dL', 1, 4, 0.99, 'good', NULL, 'verified')`,
      ).run(`lab-${appId}`, appId);

      const verifyRes = await app.inject({
        method: 'POST',
        url: `/api/applications/${appId}/verify`,
        headers: { cookie: uwCookie },
      });
      expect(verifyRes.statusCode).toBe(200);

      const releaseRes = await app.inject({
        method: 'POST',
        url: `/api/applications/${appId}/release`,
        headers: { cookie: uwCookie },
        payload: { action_type: 'medical_requirement_triage', release_as_waiver: true },
      });
      expect(releaseRes.statusCode).toBe(409);
      expect(releaseRes.json().error).toMatch(/reinsurer status/i);
    }
  });

  it('rejects release with stale revision (409 with stale=true)', async () => {
    const uwCookie = await loginAs('underwriter@crestviewlife.in');

    // Simulate new diagnostic evidence arriving on CV-2026-4112 (increments revision to 2)
    const evRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4112/new-evidence',
      headers: { cookie: uwCookie },
    });
    expect(evRes.statusCode).toBe(200);

    const releaseRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4112/release',
      headers: { cookie: uwCookie },
      payload: { action_type: 'medical_requirement_triage', expected_revision: 1 },
    });
    expect(releaseRes.statusCode).toBe(409);
    expect(releaseRes.json().stale).toBe(true);
  });

  it('rejects Refer to Reinsurer with reason under 10 characters', async () => {
    const uwCookie = await loginAs('underwriter@crestviewlife.in');

    const badRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/refer',
      headers: { cookie: uwCookie },
      payload: { reason: 'too short' },
    });
    expect(badRes.statusCode).toBe(400);

    const goodRes = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/refer',
      headers: { cookie: uwCookie },
      payload: { reason: 'HbA1c scan smudge requires reinsurer CMO review' },
    });
    expect(goodRes.statusCode).toBe(200);
    expect(goodRes.json().application.stage).toBe('Deferred / Referred');
  });

  it('enforces append-only audit_events via SQLite UPDATE and DELETE triggers', () => {
    expect(() =>
      db.prepare("UPDATE audit_events SET action = 'TAMPERED' WHERE id = 'aud-seed-1'").run(),
    ).toThrow(/audit is append-only/);

    expect(() =>
      db.prepare("DELETE FROM audit_events WHERE id = 'aud-seed-1'").run(),
    ).toThrow(/audit is append-only/);
  });

  it('rejects Rule Lab save with 409 without a passing back-test for exact content within 1 hour', async () => {
    const adminCookie = await loginAs('admin@crestviewlife.in');
    const rulesRes = await app.inject({
      method: 'GET',
      url: '/api/rules',
      headers: { cookie: adminCookie },
    });
    expect(rulesRes.statusCode).toBe(200);

    const versions = rulesRes.json().versions as Array<{ rule_set: string; content: string }>;
    const candidates = Object.fromEntries(versions.map((v) => [v.rule_set, v.content])) as Record<
      'waiver_thresholds' | 'fraud_rules' | 'extraction_prompts' | 'citation_gate',
      string
    >;

    // Saving without back-test -> 409
    const noBacktestRes = await app.inject({
      method: 'POST',
      url: '/api/rules/versions',
      headers: { cookie: adminCookie },
      payload: { candidates },
    });
    expect(noBacktestRes.statusCode).toBe(409);

    // Run passing back-test
    const btRes = await app.inject({
      method: 'POST',
      url: '/api/rules/backtest',
      headers: { cookie: adminCookie },
      payload: { candidates },
    });
    expect(btRes.statusCode).toBe(200);
    expect(btRes.json().passed).toBe(true);

    // Modified content without re-running back-test -> 409
    const changedValueCandidates = {
      ...candidates,
      waiver_thresholds: candidates.waiver_thresholds.replace('35', '34'),
    };
    const mismatchRes = await app.inject({
      method: 'POST',
      url: '/api/rules/versions',
      headers: { cookie: adminCookie },
      payload: { candidates: changedValueCandidates },
    });
    expect(mismatchRes.statusCode).toBe(409);

    // Advance clock > 1 hour while keeping session alive at 25-min intervals -> back-test expired -> 409
    currentNow = new Date(currentNow.getTime() + 25 * 60 * 1000);
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: adminCookie } });
    currentNow = new Date(currentNow.getTime() + 25 * 60 * 1000);
    await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: adminCookie } });
    currentNow = new Date(currentNow.getTime() + 11 * 60 * 1000);

    const expiredSaveRes = await app.inject({
      method: 'POST',
      url: '/api/rules/versions',
      headers: { cookie: adminCookie },
      payload: { candidates },
    });
    expect(expiredSaveRes.statusCode).toBe(409);

    // Re-run backtest now and save within 1 hour -> 200
    const bt2 = await app.inject({
      method: 'POST',
      url: '/api/rules/backtest',
      headers: { cookie: adminCookie },
      payload: { candidates },
    });
    expect(bt2.statusCode).toBe(200);

    const saveOk = await app.inject({
      method: 'POST',
      url: '/api/rules/versions',
      headers: { cookie: adminCookie },
      payload: { candidates },
    });
    expect(saveOk.statusCode).toBe(200);
    expect(saveOk.json().version).toBe(2);
    expect(saveOk.json().reinsurerSignoff).toBe(false);
  });

  it('requires confirm=true for outage toggle (returns 400 otherwise)', async () => {
    const adminCookie = await loginAs('admin@crestviewlife.in');

    const missingConfirm = await app.inject({
      method: 'POST',
      url: '/api/system-health/outage',
      headers: { cookie: adminCookie },
      payload: { enabled: true },
    });
    expect(missingConfirm.statusCode).toBe(400);

    const falseConfirm = await app.inject({
      method: 'POST',
      url: '/api/system-health/outage',
      headers: { cookie: adminCookie },
      payload: { enabled: true, confirm: false },
    });
    expect(falseConfirm.statusCode).toBe(400);

    const validToggle = await app.inject({
      method: 'POST',
      url: '/api/system-health/outage',
      headers: { cookie: adminCookie },
      payload: { enabled: true, confirm: true },
    });
    expect(validToggle.statusCode).toBe(200);
    expect(validToggle.json().outageSimulated).toBe(true);
  });

  it('expires override codes after 120 seconds and invalidates on edit or new evidence', async () => {
    const uwCookie = await loginAs('underwriter@crestviewlife.in');

    // Non-underwriter cannot generate override code
    const opsCookie = await loginAs('ops@crestviewlife.in');
    const opsAttempt = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/override-code',
      headers: { cookie: opsCookie },
    });
    expect(opsAttempt.statusCode).toBe(403);

    const gen1 = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/override-code',
      headers: { cookie: uwCookie },
    });
    expect(gen1.statusCode).toBe(200);
    const code1 = gen1.json().code as string;

    // Valid at +119s
    currentNow = new Date(currentNow.getTime() + 119 * 1000);
    const val1 = await app.inject({
      method: 'GET',
      url: `/api/applications/CV-2026-4104/override-code/validate?code=${code1}`,
      headers: { cookie: uwCookie },
    });
    expect(val1.json().valid).toBe(true);

    // Expired at +121s
    currentNow = new Date(currentNow.getTime() + 2 * 1000);
    const valExpired = await app.inject({
      method: 'GET',
      url: `/api/applications/CV-2026-4104/override-code/validate?code=${code1}`,
      headers: { cookie: uwCookie },
    });
    expect(valExpired.json().valid).toBe(false);
    expect(valExpired.json().reason).toBe('Code expired');

    // Generate fresh code, then edit a lab value -> immediately invalidated
    const gen2 = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/override-code',
      headers: { cookie: uwCookie },
    });
    const code2 = gen2.json().code as string;

    await app.inject({
      method: 'PATCH',
      url: '/api/applications/CV-2026-4104/labs/lab-4104-2',
      headers: { cookie: uwCookie },
      payload: { value: '5.6', confirmVerified: true },
    });

    const valAfterEdit = await app.inject({
      method: 'GET',
      url: `/api/applications/CV-2026-4104/override-code/validate?code=${code2}`,
      headers: { cookie: uwCookie },
    });
    expect(valAfterEdit.json().valid).toBe(false);

    // Generate third code, then simulate new evidence -> immediately invalidated
    const gen3 = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/override-code',
      headers: { cookie: uwCookie },
    });
    const code3 = gen3.json().code as string;

    await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4104/new-evidence',
      headers: { cookie: uwCookie },
    });

    const valAfterEvidence = await app.inject({
      method: 'GET',
      url: `/api/applications/CV-2026-4104/override-code/validate?code=${code3}`,
      headers: { cookie: uwCookie },
    });
    expect(valAfterEvidence.json().valid).toBe(false);
  });

  it('contains no route names with approve, decline, or decide (except release queuing)', () => {
    for (const route of registeredRoutes) {
      const lower = route.toLowerCase();
      expect(lower).not.toContain('approve');
      expect(lower).not.toContain('decline');
      expect(lower).not.toContain('decide');
    }
    expect(registeredRoutes.some((r) => r.includes('/api/applications/:id/release'))).toBe(true);
  });

  it('returns 403 (never 404) for forbidden API and screen routes', async () => {
    const uwCookie = await loginAs('underwriter@crestviewlife.in');
    const cuoCookie = await loginAs('cuo@crestviewlife.in');
    const opsCookie = await loginAs('ops@crestviewlife.in');

    // Underwriter cannot access Audit Ledger, Cost Lens, Rule Lab, Health Desk
    for (const url of [
      '/api/audit',
      '/api/costs',
      '/api/rules',
      '/api/system-health',
      '/audit-ledger',
      '/cost-lens',
      '/rule-lab',
      '/health-desk',
    ]) {
      const res = await app.inject({ method: 'GET', url, headers: { cookie: uwCookie } });
      expect(res.statusCode).toBe(403);
    }

    // CUO cannot access Action Queue, Rule Lab, Health Desk
    for (const url of [
      '/api/actions',
      '/api/rules',
      '/api/system-health',
      '/action-queue',
      '/rule-lab',
      '/health-desk',
    ]) {
      const res = await app.inject({ method: 'GET', url, headers: { cookie: cuoCookie } });
      expect(res.statusCode).toBe(403);
    }

    // Ops cannot access Audit Ledger, Cost Lens, Rule Lab, Health Desk
    for (const url of ['/api/audit', '/api/costs', '/api/rules', '/api/system-health']) {
      const res = await app.inject({ method: 'GET', url, headers: { cookie: opsCookie } });
      expect(res.statusCode).toBe(403);
    }
  });

  it('blocks AI gateway until DPIA_STATUS is approved and rejects free-text nudges', async () => {
    const statusPending = await app.inject({ method: 'GET', url: '/api/config/status' });
    expect(statusPending.json().gatewayStatusLabel).toBe('Blocked until DPIA approved');
    expect(statusPending.json().dpiaBadge).toBe('DPIA pending');

    dpiaMode = 'approved';
    const statusApproved = await app.inject({ method: 'GET', url: '/api/config/status' });
    expect(statusApproved.json().dpiaBadge).toBe('DPIA approved · India residency');
    expect(statusApproved.json().gatewayStatusLabel).not.toBe('Blocked until DPIA approved');

    const opsCookie = await loginAs('ops@crestviewlife.in');
    const badNudge = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4108/release',
      headers: { cookie: opsCookie },
      payload: {
        action_type: 'preapproved_nudge',
        template_key: 'custom free text hello customer',
        expected_revision: 1,
      },
    });
    expect(badNudge.statusCode).toBe(400);
  });

  it('blocks live LLM extraction until DPIA is approved, then uses Gemini primary + fallback', async () => {
    const liveDb = openDatabase(':memory:');
    runMigrations(liveDb);
    seedDatabase(liveDb, { now: currentNow });

    let liveDpia: 'pending' | 'approved' = 'pending';
    const invokerCalls: string[] = [];
    const mockInvoker: GeminiInvoker = {
      async generateJson({ model }) {
        invokerCalls.push(model);
        if (model === 'gemini-3.5-flash-lite') {
          throw new Error('Primary rate limited');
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

    const liveBuilt = buildApp({
      db: liveDb,
      now: () => currentNow,
      dpiaStatus: () => liveDpia,
      providerMode: () => 'live',
      geminiInvoker: mockInvoker,
      autoSeed: false,
    });
    await liveBuilt.app.ready();

    const loginRes = await liveBuilt.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'underwriter@crestviewlife.in', password: DEMO_PASSWORD },
    });
    const cookie = String(loginRes.headers['set-cookie']).split(';')[0]!;

    // DPIA pending -> blocked with 403
    const blockedRes = await liveBuilt.app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4108/extract',
      headers: { cookie },
    });
    expect(blockedRes.statusCode).toBe(403);
    expect(blockedRes.json().error).toBe('Blocked until DPIA approved');
    expect(invokerCalls).toEqual([]);

    // DPIA approved -> primary fails -> fallback gemini-3.5-flash succeeds
    liveDpia = 'approved';
    const okRes = await liveBuilt.app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4108/extract',
      headers: { cookie },
    });
    expect(okRes.statusCode).toBe(200);
    expect(invokerCalls).toEqual(['gemini-3.5-flash-lite', 'gemini-3.5-flash']);
    expect(okRes.json().extraction.model).toBe('gemini-3.5-flash (fallback)');
    expect(okRes.json().extraction.fallbackUsed).toBe(true);

    await liveBuilt.app.close();
    liveDb.close();
  });

  it('allows releasing an approved lab-free waiver (CV-2026-4106) while keeping CV-2026-4101 blocked', async () => {
    const uwCookie = await loginAs('underwriter@crestviewlife.in');

    // CV-2026-4101 (Not requested) cannot be released
    const blocked4101 = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4101/release',
      headers: { cookie: uwCookie },
      payload: { action_type: 'medical_requirement_triage', expected_revision: 1 },
    });
    expect(blocked4101.statusCode).toBe(409);

    // CV-2026-4106 (Waiver Candidate + Approved, no lab PDF) passes gate and can be released
    const release4106 = await app.inject({
      method: 'POST',
      url: '/api/applications/CV-2026-4106/release',
      headers: { cookie: uwCookie },
      payload: { action_type: 'medical_requirement_triage', expected_revision: 1 },
    });
    expect(release4106.statusCode).toBe(200);
    expect(release4106.json().queueStatus).toBe('Queued for Nightly Policy Batch');
  });

  it('requires auth for Desk Assistant and audits contextual responses', async () => {
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/assistant/ask',
      payload: { question: 'What should I do?' },
    });
    expect(unauth.statusCode).toBe(401);

    const uwCookie = await loginAs('underwriter@crestviewlife.in');
    const askRes = await app.inject({
      method: 'POST',
      url: '/api/assistant/ask',
      headers: { cookie: uwCookie },
      payload: {
        question: 'Why is this case blocked?',
        currentRoute: '/triage-board',
        applicationId: 'CV-2026-4104',
      },
    });
    expect(askRes.statusCode).toBe(200);
    expect(askRes.json().mode).toBe('offline');
    expect(askRes.json().answer).toContain('CV-2026-4104');
    expect(askRes.json().answer).toContain('HbA1c');

    const auditRow = db
      .prepare("SELECT * FROM audit_events WHERE action = 'ASSISTANT_QUERY' AND entity_id = 'CV-2026-4104'")
      .get();
    expect(auditRow).toBeDefined();

    // RBAC on live workspace telemetry: admin sees total recorded spend, underwriter does not
    const adminCookie = await loginAs('admin@crestviewlife.in');
    const adminCostRes = await app.inject({
      method: 'POST',
      url: '/api/assistant/ask',
      headers: { cookie: adminCookie },
      payload: { question: 'What is the total recorded spend?', currentRoute: '/cost-lens' },
    });
    expect(adminCostRes.statusCode).toBe(200);
    expect(adminCostRes.json().answer).toContain('₹17.50');

    const uwCostRes = await app.inject({
      method: 'POST',
      url: '/api/assistant/ask',
      headers: { cookie: uwCookie },
      payload: { question: 'What is the total recorded spend?', currentRoute: '/triage-board' },
    });
    expect(uwCostRes.statusCode).toBe(200);
    expect(uwCostRes.json().answer).not.toContain('₹17.50');
    expect(uwCostRes.json().answer).toContain('Not available for your role');
  });
});
