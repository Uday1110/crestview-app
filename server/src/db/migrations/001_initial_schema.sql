CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('underwriter', 'ops', 'cuo', 'admin')),
  password_hash TEXT NOT NULL,
  channel_hub TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_activity_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  masked_name TEXT NOT NULL,
  age INTEGER NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('Bancassurance', 'Online', 'Agency')),
  sum_assured_lakh REAL NOT NULL,
  kyc_tenure_months INTEGER NOT NULL,
  smoker INTEGER NOT NULL CHECK (smoker IN (0, 1)),
  adverse_disclosure INTEGER NOT NULL CHECK (adverse_disclosure IN (0, 1)),
  recent_increase_flag INTEGER NOT NULL CHECK (recent_increase_flag IN (0, 1)),
  triage_tag TEXT NOT NULL CHECK (triage_tag IN ('Waiver Candidate', 'Medical Required')),
  reinsurer_status TEXT NOT NULL CHECK (reinsurer_status IN ('Not requested', 'Pending', 'Approved')),
  owner_team TEXT NOT NULL CHECK (owner_team IN ('Underwriting', 'Operations', 'Distribution')),
  rule_version TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (
    stage IN (
      'Triage Pending',
      'Needs Verification',
      'Ready for Decision',
      'Released to Policy Queue',
      'Deferred / Referred'
    )
  ),
  board_column TEXT NOT NULL CHECK (
    board_column IN (
      'New Intake & Triage',
      'Awaiting Medicals (Clinic)',
      'Lab PDF Received — Verify',
      'Ready for Decision',
      'Completed'
    )
  ),
  days_elapsed INTEGER NOT NULL,
  reschedule_risk INTEGER NOT NULL CHECK (reschedule_risk IN (0, 1)),
  consent_recorded INTEGER NOT NULL CHECK (consent_recorded IN (0, 1)),
  extraction_passes INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  refer_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('verified', 'received', 'pending')),
  source_pdf_name TEXT NOT NULL,
  locked INTEGER NOT NULL CHECK (locked IN (0, 1)) DEFAULT 1
);

CREATE TABLE IF NOT EXISTS lab_values (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  unit TEXT NOT NULL,
  page INTEGER NOT NULL,
  line INTEGER NOT NULL,
  confidence REAL NOT NULL,
  scan_quality TEXT NOT NULL CHECK (scan_quality IN ('good', 'low')),
  flag TEXT,
  status TEXT NOT NULL CHECK (status IN ('verified', 'unverified'))
);

CREATE TABLE IF NOT EXISTS gate_checks (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  check_key TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  detail TEXT NOT NULL,
  evaluated_at TEXT NOT NULL,
  revision INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('medical_requirement_triage', 'preapproved_nudge')),
  template_key TEXT,
  status TEXT NOT NULL,
  released_by TEXT NOT NULL REFERENCES users(id),
  released_at TEXT NOT NULL,
  invalidated_by_revision INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  steps TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS prevent_audit_update
BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit is append-only');
END;

CREATE TRIGGER IF NOT EXISTS prevent_audit_delete
BEFORE DELETE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit is append-only');
END;

CREATE TABLE IF NOT EXISTS cost_entries (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  step_name TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  outcome TEXT NOT NULL,
  scan_quality_flag TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  cost_inr REAL NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rule_versions (
  id TEXT PRIMARY KEY,
  rule_set TEXT NOT NULL CHECK (
    rule_set IN ('waiver_thresholds', 'fraud_rules', 'extraction_prompts', 'citation_gate')
  ),
  content TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  backtest_passed_at TEXT,
  reinsurer_signoff INTEGER NOT NULL CHECK (reinsurer_signoff IN (0, 1)) DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rule_backtests (
  id TEXT PRIMARY KEY,
  rule_set TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  total_cases INTEGER NOT NULL,
  early_disclosure_risk_delta REAL NOT NULL,
  summary TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS override_codes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  content_digest TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  invalidated_at TEXT
);

CREATE TABLE IF NOT EXISTS system_health (
  id TEXT PRIMARY KEY,
  component TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('healthy', 'degraded', 'unavailable')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
