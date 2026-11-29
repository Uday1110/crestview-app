import '../env.js';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { hashPassword } from '../auth/password.js';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrate.js';
import { writeSyntheticPdfFiles } from './syntheticPdfs.js';

export function seedDatabase(db: Database.Database, options?: { now?: Date }): void {
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0) {
    return;
  }

  const now = options?.now ?? new Date('2026-11-28T10:30:00.000Z');
  const isoNow = now.toISOString();
  const seedPassword = process.env.SEED_PASSWORD ?? 'CrestviewDemo!2026';
  const passwordHash = hashPassword(seedPassword);

  writeSyntheticPdfFiles();

  const insertAll = db.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, channel_hub)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertUser.run(
      'usr-underwriter',
      'underwriter@crestviewlife.in',
      'Meera Kulkarni',
      'underwriter',
      passwordHash,
      'Mumbai Hub',
    );
    insertUser.run(
      'usr-ops',
      'ops@crestviewlife.in',
      'Rohan Deshmukh',
      'ops',
      passwordHash,
      'Bancassurance Desk',
    );
    insertUser.run(
      'usr-cuo',
      'cuo@crestviewlife.in',
      'Ananya Menon',
      'cuo',
      passwordHash,
      'Bengaluru Hub',
    );
    insertUser.run(
      'usr-admin',
      'admin@crestviewlife.in',
      'Vikramaditya Rao',
      'admin',
      passwordHash,
      'Bengaluru Hub',
    );

    const insertApp = db.prepare(`
      INSERT INTO applications (
        id, masked_name, age, channel, sum_assured_lakh, kyc_tenure_months,
        smoker, adverse_disclosure, recent_increase_flag, triage_tag, reinsurer_status,
        owner_team, rule_version, stage, board_column, days_elapsed, reschedule_risk,
        consent_recorded, extraction_passes, revision, refer_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const apps = [
      [
        'CV-2026-4101', 'Aarav Sharma (Masked)', 31, 'Bancassurance', 75, 24,
        0, 0, 0, 'Waiver Candidate', 'Not requested',
        'Underwriting', 'v1.0', 'Triage Pending', 'New Intake & Triage', 2, 0, 1, 0, 1, null, isoNow,
      ],
      [
        'CV-2026-4102', 'Applicant K.M. (Masked)', 34, 'Bancassurance', 90, 18,
        0, 0, 0, 'Waiver Candidate', 'Pending',
        'Underwriting', 'v1.0', 'Triage Pending', 'New Intake & Triage', 4, 0, 1, 0, 1, null, isoNow,
      ],
      [
        'CV-2026-4103', 'Applicant S.V. (Masked)', 39, 'Online', 125, 6,
        0, 0, 0, 'Medical Required', 'Not requested',
        'Operations', 'v1.0', 'Triage Pending', 'Awaiting Medicals (Clinic)', 9, 1, 1, 0, 1, null, isoNow,
      ],
      [
        'CV-2026-4104', 'Priya Nair (Masked)', 38, 'Bancassurance', 85, 16,
        0, 0, 0, 'Medical Required', 'Not requested',
        'Underwriting', 'v1.0', 'Needs Verification', 'Lab PDF Received — Verify', 11, 1, 1, 1, 1, null, isoNow,
      ],
      [
        'CV-2026-4105', 'Applicant D.P. (Masked)', 42, 'Agency', 150, 14,
        1, 0, 0, 'Medical Required', 'Not requested',
        'Operations', 'v1.0', 'Triage Pending', 'Awaiting Medicals (Clinic)', 12, 1, 1, 0, 1, null, isoNow,
      ],
      [
        'CV-2026-4106', 'Applicant N.G. (Masked)', 33, 'Bancassurance', 60, 30,
        0, 0, 0, 'Waiver Candidate', 'Approved',
        'Underwriting', 'v1.0', 'Ready for Decision', 'Ready for Decision', 3, 0, 1, 1, 1, null, isoNow,
      ],
      [
        'CV-2026-4107', 'Applicant V.R. (Masked)', 44, 'Online', 110, 10,
        0, 1, 0, 'Medical Required', 'Not requested',
        'Underwriting', 'v1.0', 'Needs Verification', 'Lab PDF Received — Verify', 8, 1, 1, 1, 1, null, isoNow,
      ],
      [
        'CV-2026-4108', 'Applicant T.B. (Masked)', 29, 'Bancassurance', 80, 20,
        0, 0, 0, 'Waiver Candidate', 'Approved',
        'Underwriting', 'v1.0', 'Ready for Decision', 'Ready for Decision', 2, 0, 1, 1, 1, null, isoNow,
      ],
      [
        'CV-2026-4109', 'Applicant A.J. (Masked)', 35, 'Agency', 95, 15,
        0, 0, 1, 'Medical Required', 'Not requested',
        'Distribution', 'v1.0', 'Triage Pending', 'New Intake & Triage', 3, 0, 1, 0, 1, null, isoNow,
      ],
      [
        'CV-2026-4110', 'Applicant P.S. (Masked)', 41, 'Bancassurance', 140, 36,
        0, 0, 0, 'Medical Required', 'Not requested',
        'Underwriting', 'v1.0', 'Needs Verification', 'Lab PDF Received — Verify', 6, 0, 1, 1, 1, null, isoNow,
      ],
      [
        'CV-2026-4111', 'Applicant R.D. (Masked)', 32, 'Online', 65, 18,
        0, 0, 0, 'Medical Required', 'Not requested',
        'Operations', 'v1.0', 'Triage Pending', 'Awaiting Medicals (Clinic)', 5, 0, 1, 0, 1, null, isoNow,
      ],
      [
        'CV-2026-4112', 'Applicant M.K. (Masked)', 37, 'Agency', 100, 22,
        0, 0, 0, 'Medical Required', 'Not requested',
        'Underwriting', 'v1.0', 'Ready for Decision', 'Ready for Decision', 5, 0, 1, 1, 1, null, isoNow,
      ],
    ];

    for (const row of apps) {
      insertApp.run(...row);
    }

    const insertDoc = db.prepare(`
      INSERT INTO documents (id, application_id, kind, status, source_pdf_name, locked)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const docEntries: Array<[string, string, string, 'verified' | 'received' | 'pending', string, number]> = [
      ['doc-4101-1', 'CV-2026-4101', 'Proposal Form', 'verified', 'CV-2026-4101_proposal.pdf', 1],
      ['doc-4101-2', 'CV-2026-4101', 'KYC', 'verified', 'CV-2026-4101_kyc.pdf', 1],
      ['doc-4101-3', 'CV-2026-4101', 'Reinsurer Referral', 'pending', 'CV-2026-4101_referral.pdf', 1],

      ['doc-4102-1', 'CV-2026-4102', 'Proposal Form', 'verified', 'CV-2026-4102_proposal.pdf', 1],
      ['doc-4102-2', 'CV-2026-4102', 'KYC', 'verified', 'CV-2026-4102_kyc.pdf', 1],
      ['doc-4102-3', 'CV-2026-4102', 'Reinsurer Referral', 'pending', 'CV-2026-4102_referral.pdf', 1],

      ['doc-4103-1', 'CV-2026-4103', 'Proposal Form', 'verified', 'CV-2026-4103_proposal.pdf', 1],
      ['doc-4103-2', 'CV-2026-4103', 'KYC', 'verified', 'CV-2026-4103_kyc.pdf', 1],
      ['doc-4103-3', 'CV-2026-4103', 'Clinic Appointment', 'pending', 'clinic_booking_4103.pdf', 1],

      ['doc-4104-1', 'CV-2026-4104', 'Proposal Form', 'verified', 'CV-2026-4104_proposal.pdf', 1],
      ['doc-4104-2', 'CV-2026-4104', 'KYC', 'verified', 'CV-2026-4104_kyc.pdf', 1],
      ['doc-4104-3', 'CV-2026-4104', 'Diagnostic Lab PDF (Apollo)', 'received', 'CV-2026-4104_synthetic_lab_report.pdf', 1],

      ['doc-4105-1', 'CV-2026-4105', 'Proposal Form', 'verified', 'CV-2026-4105_proposal.pdf', 1],
      ['doc-4105-2', 'CV-2026-4105', 'Clinic Appointment', 'pending', 'clinic_booking_4105.pdf', 1],

      ['doc-4106-1', 'CV-2026-4106', 'Proposal Form', 'verified', 'CV-2026-4106_proposal.pdf', 1],
      ['doc-4106-2', 'CV-2026-4106', 'KYC', 'verified', 'CV-2026-4106_kyc.pdf', 1],

      ['doc-4107-1', 'CV-2026-4107', 'Proposal Form', 'verified', 'CV-2026-4107_proposal.pdf', 1],
      ['doc-4107-2', 'CV-2026-4107', 'Diagnostic PDF', 'received', 'CV-2026-4107_synthetic_lab_report.pdf', 1],

      ['doc-4108-1', 'CV-2026-4108', 'Proposal Form', 'verified', 'CV-2026-4108_proposal.pdf', 1],
      ['doc-4108-2', 'CV-2026-4108', 'Diagnostic PDF', 'verified', 'CV-2026-4108_synthetic_lab_report.pdf', 1],

      ['doc-4109-1', 'CV-2026-4109', 'Proposal Form', 'verified', 'CV-2026-4109_proposal.pdf', 1],
      ['doc-4109-2', 'CV-2026-4109', 'Clinic Appointment', 'pending', 'clinic_booking_4109.pdf', 1],

      ['doc-4110-1', 'CV-2026-4110', 'Proposal Form', 'verified', 'CV-2026-4110_proposal.pdf', 1],
      ['doc-4110-2', 'CV-2026-4110', 'Diagnostic PDF', 'received', 'CV-2026-4110_synthetic_lab_report.pdf', 1],

      ['doc-4111-1', 'CV-2026-4111', 'Proposal Form', 'verified', 'CV-2026-4111_proposal.pdf', 1],
      ['doc-4111-2', 'CV-2026-4111', 'Clinic Appointment', 'pending', 'clinic_booking_4111.pdf', 1],

      ['doc-4112-1', 'CV-2026-4112', 'Proposal Form', 'verified', 'CV-2026-4112_proposal.pdf', 1],
      ['doc-4112-2', 'CV-2026-4112', 'Diagnostic PDF', 'verified', 'CV-2026-4112_synthetic_lab_report.pdf', 1],
    ];
    for (const d of docEntries) {
      insertDoc.run(...d);
    }

    const insertLab = db.prepare(`
      INSERT INTO lab_values (
        id, application_id, name, value, unit, page, line, confidence, scan_quality, flag, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const labs: Array<[string, string, string, string, string, number, number, number, 'good' | 'low', string | null, 'verified' | 'unverified']> = [
      ['lab-4104-1', 'CV-2026-4104', 'Fasting Glucose', '96', 'mg/dL', 1, 6, 0.99, 'good', null, 'verified'],
      ['lab-4104-2', 'CV-2026-4104', 'HbA1c', '7.1', '%', 1, 7, 0.84, 'low', 'Unverified — Manual Check Required', 'unverified'],
      ['lab-4104-3', 'CV-2026-4104', 'Serum Creatinine', '0.88', 'mg/dL', 1, 8, 0.99, 'good', null, 'verified'],

      ['lab-4107-1', 'CV-2026-4107', 'Cholesterol Total', '212', 'mg/dL', 1, 5, 0.99, 'good', null, 'verified'],
      ['lab-4107-2', 'CV-2026-4107', 'Serum Creatinine', '1.05', 'mg/dL', 1, 6, 0.94, 'low', 'Unverified — Manual Check Required', 'unverified'],

      ['lab-4108-1', 'CV-2026-4108', 'Fasting Glucose', '89', 'mg/dL', 1, 4, 0.99, 'good', null, 'verified'],
      ['lab-4108-2', 'CV-2026-4108', 'HbA1c', '5.2', '%', 1, 5, 0.99, 'good', null, 'verified'],

      ['lab-4110-1', 'CV-2026-4110', 'Fasting Glucose', '92', 'mg/dL', 1, 4, 0.99, 'good', null, 'verified'],
      ['lab-4110-2', 'CV-2026-4110', 'HbA1c', '5.4', '%', 1, 5, 0.99, 'good', null, 'verified'],

      ['lab-4112-1', 'CV-2026-4112', 'Fasting Glucose', '94', 'mg/dL', 1, 4, 0.99, 'good', null, 'verified'],
      ['lab-4112-2', 'CV-2026-4112', 'Cholesterol Total', '184', 'mg/dL', 1, 5, 0.98, 'good', null, 'verified'],
    ];
    for (const l of labs) {
      insertLab.run(...l);
    }

    const insertGate = db.prepare(`
      INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const seedGates: Array<[string, string, string, number, string, string, number]> = [
      ['gc-4104-1', 'CV-2026-4104', 'citation_complete', 1, 'All 3 lab values carry page and line citations', isoNow, 1],
      ['gc-4104-2', 'CV-2026-4104', 'ocr_confidence', 0, 'HbA1c confidence 0.84 (< 0.98) and low scan quality', isoNow, 1],
      ['gc-4104-3', 'CV-2026-4104', 'disclosure_crosscheck', 0, 'HbA1c 7.1% requires manual cross-check against clean proposal disclosure', isoNow, 1],
      ['gc-4104-4', 'CV-2026-4104', 'reinsurer_limits', 1, 'All extracted values within reinsurer manual limits', isoNow, 1],
      ['gc-4104-5', 'CV-2026-4104', 'dpdp_consent', 1, 'DPDP Act 2023 health-data consent recorded', isoNow, 1],

      ['gc-4108-1', 'CV-2026-4108', 'citation_complete', 1, 'All 2 lab values carry page and line citations', isoNow, 1],
      ['gc-4108-2', 'CV-2026-4108', 'ocr_confidence', 1, 'All lab values >= 0.98 OCR confidence with good scan quality', isoNow, 1],
      ['gc-4108-3', 'CV-2026-4108', 'disclosure_crosscheck', 1, 'No non-disclosure red flags detected', isoNow, 1],
      ['gc-4108-4', 'CV-2026-4108', 'reinsurer_limits', 1, 'All extracted values within reinsurer manual limits', isoNow, 1],
      ['gc-4108-5', 'CV-2026-4108', 'dpdp_consent', 1, 'DPDP Act 2023 health-data consent recorded', isoNow, 1],

      ['gc-4112-1', 'CV-2026-4112', 'citation_complete', 1, 'All 2 lab values carry page and line citations', isoNow, 1],
      ['gc-4112-2', 'CV-2026-4112', 'ocr_confidence', 1, 'All lab values >= 0.98 OCR confidence with good scan quality', isoNow, 1],
      ['gc-4112-3', 'CV-2026-4112', 'disclosure_crosscheck', 1, 'No non-disclosure red flags detected', isoNow, 1],
      ['gc-4112-4', 'CV-2026-4112', 'reinsurer_limits', 1, 'All extracted values within reinsurer manual limits', isoNow, 1],
      ['gc-4112-5', 'CV-2026-4112', 'dpdp_consent', 1, 'DPDP Act 2023 health-data consent recorded', isoNow, 1],
    ];
    for (const g of seedGates) {
      insertGate.run(...g);
    }

    const insertWorkflow = db.prepare(`
      INSERT INTO workflow_runs (id, application_id, steps, attempts, outcome, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const wfSteps4104 = JSON.stringify([
      { step: 'Intake Check', status: 'passed', citation: 'CV-2026-4104 Proposal + KYC', timestamp: '2026-11-28T06:15:00.000Z' },
      { step: 'Triage Rules', status: 'passed', citation: 'Rule Set v1.0 (Medical Required: Age 38 > 35)', timestamp: '2026-11-28T06:16:00.000Z' },
      { step: 'PDF Extraction', status: 'flagged', citation: 'CV-2026-4104_synthetic_lab_report.pdf p.1 l.7', timestamp: '2026-11-28T09:10:00.000Z' },
      { step: 'Citation Gate', status: 'blocked', citation: 'HbA1c confidence 0.84 < 0.98', timestamp: '2026-11-28T09:11:00.000Z' },
      { step: 'Human Sign-off', status: 'pending', citation: 'Awaiting qualified human underwriter verification', timestamp: '2026-11-28T09:11:00.000Z' },
    ]);
    const wfSteps4108 = JSON.stringify([
      { step: 'Intake Check', status: 'passed', citation: 'CV-2026-4108 Proposal + KYC', timestamp: '2026-11-27T08:00:00.000Z' },
      { step: 'Triage Rules', status: 'passed', citation: 'Rule Set v1.0 (Waiver Candidate, Reinsurer Approved)', timestamp: '2026-11-27T08:02:00.000Z' },
      { step: 'PDF Extraction', status: 'passed', citation: 'CV-2026-4108_synthetic_lab_report.pdf p.1 l.4-5', timestamp: '2026-11-27T11:20:00.000Z' },
      { step: 'Citation Gate', status: 'passed', citation: '5/5 gate checks passed (rev 1)', timestamp: '2026-11-27T11:21:00.000Z' },
      { step: 'Human Sign-off', status: 'pending', citation: 'Ready for underwriter release', timestamp: '2026-11-27T11:21:00.000Z' },
    ]);
    const wfSteps4112 = JSON.stringify([
      { step: 'Intake Check', status: 'passed', citation: 'CV-2026-4112 Proposal + KYC', timestamp: '2026-11-26T09:30:00.000Z' },
      { step: 'Triage Rules', status: 'passed', citation: 'Rule Set v1.0 (Medical Required: SA 100L boundary)', timestamp: '2026-11-26T09:31:00.000Z' },
      { step: 'PDF Extraction', status: 'passed', citation: 'CV-2026-4112_synthetic_lab_report.pdf p.1 l.4-5', timestamp: '2026-11-26T14:00:00.000Z' },
      { step: 'Citation Gate', status: 'passed', citation: '5/5 gate checks passed (rev 1)', timestamp: '2026-11-26T14:01:00.000Z' },
      { step: 'Human Sign-off', status: 'pending', citation: 'Ready for underwriter release', timestamp: '2026-11-26T14:01:00.000Z' },
    ]);

    insertWorkflow.run('RUN-9001', 'CV-2026-4104', wfSteps4104, 1, 'Blocked — Manual Check Required', '2026-11-28T09:11:00.000Z');
    insertWorkflow.run('RUN-9002', 'CV-2026-4108', wfSteps4108, 1, 'Gate Passed — Ready for Release', '2026-11-27T11:21:00.000Z');
    insertWorkflow.run('RUN-9003', 'CV-2026-4112', wfSteps4112, 1, 'Gate Passed — Ready for Release', '2026-11-26T14:01:00.000Z');

    const insertAudit = db.prepare(`
      INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertAudit.run(
      'aud-seed-1',
      'usr-admin',
      'SEED_INITIALIZED',
      'system',
      'crestview-desk',
      JSON.stringify({ message: 'Synthetic underwriting dataset initialized' }),
      isoNow,
    );
    insertAudit.run(
      'aud-seed-2',
      'usr-underwriter',
      'EXTRACTION_FLAGGED',
      'application',
      'CV-2026-4104',
      JSON.stringify({ pass: 1, flaggedField: 'HbA1c', confidence: 0.84, scanQuality: 'low' }),
      '2026-11-28T09:11:00.000Z',
    );

    const insertCost = db.prepare(`
      INSERT INTO cost_entries (
        id, application_id, step_name, endpoint, model, outcome, scan_quality_flag, latency_ms, cost_inr, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const costRows: Array<[string, string, string, string, string, string, string, number, number, string]> = [
      ['cost-1', 'CV-2026-4104', 'PDF Extraction Pass 1', 'in-region-mumbai-private', 'synthetic-doc-extract-v1', 'flagged', 'low', 840, 4.2, '2026-11-28T09:10:00.000Z'],
      ['cost-2', 'CV-2026-4107', 'PDF Extraction Pass 1', 'in-region-mumbai-private', 'synthetic-doc-extract-v1', 'flagged', 'low', 790, 3.85, '2026-11-28T07:45:00.000Z'],
      ['cost-3', 'CV-2026-4108', 'PDF Extraction Pass 1', 'in-region-mumbai-private', 'synthetic-doc-extract-v1', 'verified', 'good', 610, 3.1, '2026-11-27T11:20:00.000Z'],
      ['cost-4', 'CV-2026-4110', 'PDF Extraction Pass 1', 'in-region-mumbai-private', 'synthetic-doc-extract-v1', 'verified', 'good', 655, 3.4, '2026-11-27T15:10:00.000Z'],
      ['cost-5', 'CV-2026-4112', 'PDF Extraction Pass 1', 'in-region-mumbai-private', 'synthetic-doc-extract-v1', 'verified', 'good', 590, 2.95, '2026-11-26T14:00:00.000Z'],
    ];
    for (const c of costRows) {
      insertCost.run(...c);
    }

    const insertRule = db.prepare(`
      INSERT INTO rule_versions (id, rule_set, content, version, created_by, created_at, backtest_passed_at, reinsurer_signoff)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertRule.run(
      'rv-waiver-1',
      'waiver_thresholds',
      JSON.stringify({
        maxSumAssuredLakhExclusive: 100,
        maxAgeInclusive: 35,
        minBancassuranceKycMonths: 12,
        requireNonSmoker: true,
        requireCleanDisclosure: true,
        requireNoRecentIncrease: true,
        randomAuditPercent: 5,
      }, null, 2),
      1,
      'usr-admin',
      isoNow,
      null,
      0,
    );
    insertRule.run(
      'rv-fraud-1',
      'fraud_rules',
      JSON.stringify({
        antiSelectionLookbackDays: 180,
        flagRecentSumAssuredIncrease: true,
        flagAdverseDisclosureMismatch: true,
        earlyNonDisclosureRiskCeilingPct: 1.5,
      }, null, 2),
      1,
      'usr-admin',
      isoNow,
      null,
      0,
    );
    insertRule.run(
      'rv-prompts-1',
      'extraction_prompts',
      JSON.stringify({
        adapter: 'gemini-dual-model',
        primaryModel: 'gemini-3.5-flash-lite',
        fallbackModel: 'gemini-3.5-flash',
        promptTone: 'strict-clinical-citation',
        systemPrompt:
          'Extract diagnostic lab measurements verbatim from the provided PDF pages. Return exact page and line numbers. Flag any smudged, blurred, or low-contrast line with scan_quality="low" and confidence < 0.98. Never approve, decline, or recommend underwriting decisions.',
        temperature: 0,
        requirePageAndLineCitation: true,
        minConfidenceThreshold: 0.98,
        maxExtractionPasses: 3,
      }, null, 2),
      1,
      'usr-admin',
      isoNow,
      null,
      0,
    );
    insertRule.run(
      'rv-citation-1',
      'citation_gate',
      JSON.stringify({
        enforceCitationPresence: true,
        minOcrConfidence: 0.98,
        requireDpdpConsent: true,
        reinsurerManualLimits: {
          HbA1c: 9.0,
          'Fasting Glucose': 180,
          'Serum Creatinine': 1.8,
          'Cholesterol Total': 280,
        },
      }, null, 2),
      1,
      'usr-admin',
      isoNow,
      null,
      0,
    );

    const insertHealth = db.prepare(`
      INSERT INTO system_health (id, component, status, updated_at)
      VALUES (?, ?, ?, ?)
    `);
    insertHealth.run('hlth-1', 'In-Region Private AI Gateway', 'healthy', isoNow);
    insertHealth.run('hlth-2', 'Diagnostic Email PDF Ingestor', 'healthy', isoNow);
    insertHealth.run('hlth-3', 'Nightly Policy Admin Batch Connector', 'healthy', isoNow);

    const insertConfig = db.prepare(`
      INSERT INTO system_config (key, value, updated_at)
      VALUES (?, ?, ?)
    `);
    insertConfig.run('outage_simulated', 'false', isoNow);
    insertConfig.run('inr_per_usd', '84.5', isoNow);
  });

  insertAll();
}

// Allow running directly via `tsx src/db/seed.ts`
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() ?? '');
if (isMain || process.argv.some((a) => a.endsWith('seed.ts'))) {
  const db = openDatabase();
  runMigrations(db);
  seedDatabase(db);
  const count = (db.prepare('SELECT COUNT(*) AS cnt FROM applications').get() as { cnt: number }).cnt;
  console.log(`Crestview seed complete. Applications in database: ${count}`);
  db.close();
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}
