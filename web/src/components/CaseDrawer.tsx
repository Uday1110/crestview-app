import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch, type SafeUser } from '../api/client';
import { VerificationGateDrawer } from './VerificationGateDrawer';

export interface ApplicationBundle {
  application: {
    id: string;
    masked_name: string;
    age: number;
    channel: 'Bancassurance' | 'Online' | 'Agency';
    sum_assured_lakh: number;
    kyc_tenure_months: number;
    triage_tag: 'Waiver Candidate' | 'Medical Required';
    reinsurer_status: 'Not requested' | 'Pending' | 'Approved';
    owner_team: 'Underwriting' | 'Operations' | 'Distribution';
    rule_version: string;
    stage: string;
    board_column: string;
    days_elapsed: number;
    reschedule_risk: number;
    consent_recorded: number;
    extraction_passes: number;
    revision: number;
    refer_reason: string | null;
  };
  triage: {
    classification: string;
    allRulesPassed: boolean;
    reinsurerApproved: boolean;
    reason: string;
    checks: Array<{
      key: string;
      label: string;
      passed: boolean;
      reason: string;
    }>;
  };
  documents: Array<{
    id: string;
    kind: string;
    status: 'verified' | 'received' | 'pending';
    source_pdf_name: string;
    locked: number;
  }>;
  labValues: Array<{
    id: string;
    name: string;
    value: string;
    unit: string;
    page: number;
    line: number;
    confidence: number;
    scan_quality: 'good' | 'low';
    flag: string | null;
    status: 'verified' | 'unverified';
  }>;
  gateChecks: Array<{
    id: string;
    check_key: string;
    passed: number;
    detail: string;
    evaluated_at: string;
    revision: number;
  }>;
  gateStale: boolean;
  allGateChecksPassed: boolean;
  pdfFixture: {
    applicationId: string;
    fileName: string;
    syntheticLabel: string;
    pages: Array<{
      pageNumber: number;
      lines: Array<{ lineNumber: number; text: string }>;
    }>;
  } | null;
  preapprovedTemplates: Array<{
    key: string;
    label: string;
    channel: string;
    body: string;
  }>;
  assistiveNote: string;
}

export function CaseDrawer({
  applicationId,
  user,
  onClose,
}: {
  applicationId: string;
  user: SafeUser;
  onClose: () => void;
}) {
  const [openGate, setOpenGate] = useState(false);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['application', applicationId],
    queryFn: () => apiFetch<ApplicationBundle>(`/api/applications/${applicationId}`),
  });

  if (query.isLoading) {
    return (
      <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Case Drawer">
        <div className="drawer-panel">
          <div className="drawer-header">
            <strong>Loading {applicationId}...</strong>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Case Drawer">
        <div className="drawer-panel">
          <div className="drawer-header">
            <strong>{applicationId}</strong>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
          <div className="drawer-body">
            <div className="inline-alert inline-alert-error">
              {(query.error as Error)?.message ?? 'Unable to load application'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const bundle = query.data;
  const app = bundle.application;
  const canOpenGate = user.role === 'underwriter' || user.role === 'ops';

  if (openGate && canOpenGate) {
    return (
      <VerificationGateDrawer
        bundle={bundle}
        user={user}
        onUpdated={(next) => {
          queryClient.setQueryData(['application', applicationId], next);
        }}
        onBack={() => setOpenGate(false)}
        onClose={onClose}
      />
    );
  }

  const verifiedOrReceivedDocs = bundle.documents.filter(
    (d) => d.status === 'verified' || d.status === 'received',
  );
  const pendingDocs = bundle.documents.filter((d) => d.status === 'pending');

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label={`Case Drawer ${app.id}`}>
      <div className="drawer-panel">
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>{app.id}</h2>
              <span className="badge badge-info">{app.stage}</span>
              <span className={`badge ${app.triage_tag === 'Waiver Candidate' ? 'badge-success' : 'badge-info'}`}>
                {app.triage_tag}
              </span>
            </div>
            <div style={{ fontWeight: 600, marginTop: '4px' }}>{app.masked_name}</div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Age {app.age} · {app.channel} · ₹{app.sum_assured_lakh} Lakhs · Rule {app.rule_version} · Owner: <strong>{app.owner_team}</strong>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="drawer-body">
          <div className="locked-note" style={{ marginBottom: '14px' }}>
            🔒 {bundle.assistiveNote}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <span className={`badge ${app.reinsurer_status === 'Approved' ? 'badge-success' : 'badge-warning'}`}>
              Reinsurer Status: {app.reinsurer_status}
            </span>
            <span className="badge">Revision: {app.revision}</span>
            {app.reschedule_risk === 1 && <span className="badge badge-warning">Reschedule Risk</span>}
          </div>

          <section style={{ marginBottom: '18px' }}>
            <h3 style={{ fontSize: 'var(--text-md)', marginBottom: '6px' }}>
              Seven Triage Checks ({bundle.triage.classification})
            </h3>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginBottom: '10px' }}>
              {bundle.triage.reason}
            </div>
            <div style={{ display: 'grid', gap: '6px' }}>
              {bundle.triage.checks.map((chk) => (
                <div key={chk.key} className="card" style={{ padding: '8px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      {chk.passed ? '✓' : '✕'} {chk.label}
                    </span>
                    <span className={`badge ${chk.passed ? 'badge-success' : 'badge-error'}`}>
                      {chk.passed ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {chk.reason}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 style={{ fontSize: 'var(--text-md)', marginBottom: '8px' }}>Evidence Ledger</h3>

            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              Verified / Received
            </div>
            <div style={{ display: 'grid', gap: '6px', marginBottom: '12px' }}>
              {verifiedOrReceivedDocs.map((doc) => (
                <div key={doc.id} className="card" style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      {doc.locked ? '🔒 ' : ''}{doc.kind}
                    </div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                      {doc.source_pdf_name}
                    </div>
                  </div>
                  <span className={`badge ${doc.status === 'verified' ? 'badge-success' : 'badge-info'}`}>
                    {doc.status === 'verified' ? 'Verified' : 'Ready for verification'}
                  </span>
                </div>
              ))}

              {bundle.labValues
                .filter((l) => l.status === 'unverified')
                .map((lab) => (
                  <div key={lab.id} className="card" style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                        {lab.name} Value ({lab.value} {lab.unit})
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                        Page {lab.page}, Line {lab.line} · Confidence {lab.confidence.toFixed(2)}
                      </div>
                    </div>
                    <span className="badge badge-warning">Flagged for review</span>
                  </div>
                ))}
            </div>

            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
              Pending
            </div>
            {pendingDocs.length === 0 ? (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>No pending items.</div>
            ) : (
              <div style={{ display: 'grid', gap: '6px' }}>
                {pendingDocs.map((doc) => (
                  <div key={doc.id} className="card" style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>{doc.kind}</span>
                    <span className="badge badge-warning">Pending</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="drawer-footer">
          {canOpenGate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setOpenGate(true)}
            >
              Open Verification Gate
            </button>
          ) : (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge badge-info">View only for your role.</span>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                Verification Gate: Not available for your role
              </span>
            </div>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
