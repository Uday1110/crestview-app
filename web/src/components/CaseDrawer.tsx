import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch, type SafeUser } from '../api/client';
import { useFocusTrap } from '../utils/useFocusTrap';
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
  const panelRef = useFocusTrap<HTMLDivElement>();

  const query = useQuery({
    queryKey: ['application', applicationId],
    queryFn: () => apiFetch<ApplicationBundle>(`/api/applications/${applicationId}`),
  });

  if (query.isLoading) {
    return (
      <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Case Drawer">
        <div className="drawer-panel" ref={panelRef}>
          <div className="drawer-header">
            <h2 className="drawer-title-mono">Loading {applicationId}...</h2>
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
        <div className="drawer-panel" ref={panelRef}>
          <div className="drawer-header">
            <h2 className="drawer-title-mono">{applicationId}</h2>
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
      <div className="drawer-panel" ref={panelRef}>
        <div className="drawer-header">
          <div>
            <div className="eyebrow">Case file</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
              <h2 className="drawer-title-mono">{app.id}</h2>
              <span className="badge badge-info">{app.stage}</span>
              <span className={`badge ${app.triage_tag === 'Waiver Candidate' ? 'badge-success' : 'badge-info'}`}>
                {app.triage_tag}
              </span>
            </div>
            <div className="app-card-name" style={{ marginTop: '6px' }}>{app.masked_name}</div>
            <div className="drawer-subline">
              Age {app.age} · {app.channel} · ₹{app.sum_assured_lakh} Lakhs · Rule {app.rule_version} · Owner: {app.owner_team}
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="drawer-body">
          <div className="locked-note" style={{ marginBottom: '20px' }}>
            {bundle.assistiveNote}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '24px' }}>
            <span className={`badge ${app.reinsurer_status === 'Approved' ? 'badge-success' : 'badge-warning'}`}>
              Reinsurer Status: {app.reinsurer_status}
            </span>
            <span className="badge badge-mono">Revision: {app.revision}</span>
            {app.reschedule_risk === 1 && <span className="badge badge-warning">Reschedule Risk</span>}
          </div>

          <section className="section-block">
            <div className="section-head">
              <span className="section-index">01</span>
              <h3 className="section-title">Seven Triage Checks ({bundle.triage.classification})</h3>
              <span className="section-rule" />
            </div>
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
              {bundle.triage.reason}
            </p>
            <div className="data-list">
              {bundle.triage.checks.map((chk) => (
                <div key={chk.key}>
                  <div className="check-row">
                    <span className="check-label">{chk.label}</span>
                    <span className={`badge ${chk.passed ? 'badge-success' : 'badge-error'}`}>
                      {chk.passed ? 'Pass' : 'Fail'}
                    </span>
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {chk.reason}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="section-block">
            <div className="section-head">
              <span className="section-index">02</span>
              <h3 className="section-title">Evidence Ledger</h3>
              <span className="section-rule" />
            </div>

            <div className="eyebrow" style={{ marginBottom: '2px' }}>Verified / Received</div>
            <div className="data-list" style={{ marginBottom: '20px' }}>
              {verifiedOrReceivedDocs.map((doc) => (
                <div key={doc.id} className="check-row">
                  <div>
                    <div className="check-label">{doc.kind}</div>
                    <div className="detail-line" style={{ marginTop: '2px' }}>
                      {doc.source_pdf_name}
                      {doc.locked ? ' · Locked' : ''}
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
                  <div key={lab.id} className="check-row">
                    <div>
                      <div className="check-label">
                        {lab.name} Value ({lab.value} {lab.unit})
                        <span className="cite-tag">P{lab.page}-L{lab.line}</span>
                      </div>
                      <div className="detail-line" style={{ marginTop: '2px' }}>
                        Confidence {lab.confidence.toFixed(2)}
                      </div>
                    </div>
                    <span className="badge badge-warning">Flagged for review</span>
                  </div>
                ))}
            </div>

            <div className="eyebrow" style={{ marginBottom: '2px' }}>Pending</div>
            {pendingDocs.length === 0 ? (
              <div className="empty-state empty-state-inline">No pending items.</div>
            ) : (
              <div className="data-list">
                {pendingDocs.map((doc) => (
                  <div key={doc.id} className="check-row">
                    <span className="check-label">{doc.kind}</span>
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
            <div className="action-row">
              <span className="badge badge-info">View only for your role.</span>
              <span className="disabled-reason">Verification Gate: Not available for your role</span>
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
