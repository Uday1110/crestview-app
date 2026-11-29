export type Role = 'underwriter' | 'ops' | 'cuo' | 'admin';

export type Channel = 'Bancassurance' | 'Online' | 'Agency';

export type TriageTag = 'Waiver Candidate' | 'Medical Required';

export type ReinsurerStatus = 'Not requested' | 'Pending' | 'Approved';

export type OwnerTeam = 'Underwriting' | 'Operations' | 'Distribution';

export type VisibleStage =
  | 'Triage Pending'
  | 'Needs Verification'
  | 'Ready for Decision'
  | 'Released to Policy Queue'
  | 'Deferred / Referred';

export type BoardColumn =
  | 'New Intake & Triage'
  | 'Awaiting Medicals (Clinic)'
  | 'Lab PDF Received — Verify'
  | 'Ready for Decision'
  | 'Completed';

export const VISIBLE_STAGES: readonly VisibleStage[] = [
  'Triage Pending',
  'Needs Verification',
  'Ready for Decision',
  'Released to Policy Queue',
  'Deferred / Referred',
] as const;

export const BOARD_COLUMNS: readonly Exclude<BoardColumn, 'Completed'>[] = [
  'New Intake & Triage',
  'Awaiting Medicals (Clinic)',
  'Lab PDF Received — Verify',
  'Ready for Decision',
] as const;

export type RuleSet =
  | 'waiver_thresholds'
  | 'fraud_rules'
  | 'extraction_prompts'
  | 'citation_gate';

export type SystemHealthStatus = 'healthy' | 'degraded' | 'unavailable';

export const PREAPPROVED_TEMPLATES = {
  clinic_slot_reminder_en: {
    key: 'clinic_slot_reminder_en',
    label: 'Clinic Appointment Slot Reminder (Standard)',
    channel: 'WhatsApp / SMS',
    body: 'Dear Applicant, your diagnostic medical slot for Crestview Life application {{application_id}} is scheduled. Please carry valid photo ID. Reply HELP for support.',
  },
  home_visit_offer_en: {
    key: 'home_visit_offer_en',
    label: 'Home Phlebotomy Scheduling Offer (Standard)',
    channel: 'WhatsApp / SMS',
    body: 'Dear Applicant, complimentary home sample collection is available for Crestview Life application {{application_id}}. Choose a morning slot via the official Crestview portal.',
  },
  reschedule_nudge_en: {
    key: 'reschedule_nudge_en',
    label: 'Reschedule Prevention Follow-up (Standard)',
    channel: 'WhatsApp / SMS',
    body: 'Dear Applicant, to avoid processing delays on Crestview Life application {{application_id}}, please confirm or reschedule your pending diagnostic visit via the official link.',
  },
} as const;

export type PreapprovedTemplateKey = keyof typeof PREAPPROVED_TEMPLATES;

export const REINSURER_TEST_LIMITS: Record<string, { max: number; unit: string }> = {
  HbA1c: { max: 9.0, unit: '%' },
  'Fasting Glucose': { max: 180, unit: 'mg/dL' },
  'Serum Creatinine': { max: 1.8, unit: 'mg/dL' },
  'Cholesterol Total': { max: 280, unit: 'mg/dL' },
};

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
  password_hash: string;
  channel_hub: string;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  channel_hub: string;
}

export interface ApplicationRecord {
  id: string;
  masked_name: string;
  age: number;
  channel: Channel;
  sum_assured_lakh: number;
  kyc_tenure_months: number;
  smoker: number;
  adverse_disclosure: number;
  recent_increase_flag: number;
  triage_tag: TriageTag;
  reinsurer_status: ReinsurerStatus;
  owner_team: OwnerTeam;
  rule_version: string;
  stage: VisibleStage;
  board_column: BoardColumn;
  days_elapsed: number;
  reschedule_risk: number;
  consent_recorded: number;
  extraction_passes: number;
  revision: number;
  refer_reason: string | null;
  created_at: string;
}

export interface DocumentRecord {
  id: string;
  application_id: string;
  kind: string;
  status: 'verified' | 'received' | 'pending';
  source_pdf_name: string;
  locked: number;
}

export interface LabValueRecord {
  id: string;
  application_id: string;
  name: string;
  value: string;
  unit: string;
  page: number;
  line: number;
  confidence: number;
  scan_quality: 'good' | 'low';
  flag: string | null;
  status: 'verified' | 'unverified';
}

export interface GateCheckRecord {
  id: string;
  application_id: string;
  check_key: string;
  passed: number;
  detail: string;
  evaluated_at: string;
  revision: number;
}
