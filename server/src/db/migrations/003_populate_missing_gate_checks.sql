-- Populate initial gate_checks for any seeded applications missing them (e.g. lab-free waivers and clinic-pending cases)
INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
SELECT
  'gc-' || a.id || '-1',
  a.id,
  'citation_complete',
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved' THEN 1
    ELSE 0
  END,
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved'
      THEN 'Medicals waived by reinsurer approval — no lab PDF required'
    WHEN a.triage_tag = 'Waiver Candidate'
      THEN 'Awaiting reinsurer waiver approval (use Refer to Reinsurer) or diagnostic lab PDF'
    ELSE 'No diagnostic lab PDF uploaded yet — awaiting clinic medical report'
  END,
  a.created_at,
  a.revision
FROM applications a
WHERE NOT EXISTS (SELECT 1 FROM gate_checks g WHERE g.application_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM lab_values l WHERE l.application_id = a.id);

INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
SELECT
  'gc-' || a.id || '-2',
  a.id,
  'ocr_confidence',
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved' THEN 1
    ELSE 0
  END,
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved'
      THEN 'Medicals waived by reinsurer approval — no OCR scan required'
    WHEN a.triage_tag = 'Waiver Candidate'
      THEN 'No diagnostic lab PDF yet — awaiting reinsurer waiver approval or clinic upload'
    ELSE 'No diagnostic lab PDF uploaded yet for confidence verification'
  END,
  a.created_at,
  a.revision
FROM applications a
WHERE (SELECT COUNT(*) FROM gate_checks g WHERE g.application_id = a.id) = 1
  AND NOT EXISTS (SELECT 1 FROM lab_values l WHERE l.application_id = a.id);

INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
SELECT
  'gc-' || a.id || '-3',
  a.id,
  'disclosure_crosscheck',
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved' AND a.adverse_disclosure = 0 THEN 1
    ELSE 0
  END,
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved' AND a.adverse_disclosure = 0
      THEN 'Proposal disclosure clean; medicals waived by reinsurer approval'
    WHEN a.triage_tag = 'Waiver Candidate'
      THEN 'Awaiting reinsurer waiver approval or diagnostic lab PDF for cross-check'
    ELSE 'No diagnostic lab PDF available yet for proposal disclosure cross-check'
  END,
  a.created_at,
  a.revision
FROM applications a
WHERE (SELECT COUNT(*) FROM gate_checks g WHERE g.application_id = a.id) = 2
  AND NOT EXISTS (SELECT 1 FROM lab_values l WHERE l.application_id = a.id);

INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
SELECT
  'gc-' || a.id || '-4',
  a.id,
  'reinsurer_limits',
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status <> 'Approved' THEN 0
    ELSE 1
  END,
  CASE
    WHEN a.triage_tag = 'Waiver Candidate' AND a.reinsurer_status = 'Approved'
      THEN 'Reinsurer waiver treaty approved — no manual lab limits breached'
    WHEN a.triage_tag = 'Waiver Candidate'
      THEN 'Reinsurer status is "' || a.reinsurer_status || '" — waiver requires "Approved"'
    ELSE 'All extracted values are within configured reinsurer manual limits'
  END,
  a.created_at,
  a.revision
FROM applications a
WHERE (SELECT COUNT(*) FROM gate_checks g WHERE g.application_id = a.id) = 3
  AND NOT EXISTS (SELECT 1 FROM lab_values l WHERE l.application_id = a.id);

INSERT INTO gate_checks (id, application_id, check_key, passed, detail, evaluated_at, revision)
SELECT
  'gc-' || a.id || '-5',
  a.id,
  'dpdp_consent',
  a.consent_recorded,
  CASE
    WHEN a.consent_recorded = 1 THEN 'DPDP Act 2023 explicit health-data processing consent recorded'
    ELSE 'DPDP Act 2023 health-data consent missing — cannot process or release'
  END,
  a.created_at,
  a.revision
FROM applications a
WHERE (SELECT COUNT(*) FROM gate_checks g WHERE g.application_id = a.id) = 4
  AND NOT EXISTS (SELECT 1 FROM lab_values l WHERE l.application_id = a.id);
