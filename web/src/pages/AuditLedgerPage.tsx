import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';
import { useFocusTrap } from '../utils/useFocusTrap';
import { formatIST } from '../utils/time';

interface WorkflowRun {
  id: string;
  application_id: string;
  steps: Array<{
    step: string;
    status: string;
    citation: string;
    timestamp: string;
  }>;
  attempts: number;
  outcome: string;
  created_at: string;
}

export function AuditLedgerPage() {
  const [selectedRun, setSelectedRun] = useState<WorkflowRun | null>(null);

  const query = useQuery({
    queryKey: ['audit-ledger'],
    queryFn: () => apiFetch<{ runs: WorkflowRun[]; events: unknown[] }>('/api/audit'),
  });

  if (query.isLoading) return <div className="empty-state">Loading audit ledger...</div>;
  if (query.isError) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        {(query.error as Error).message}
      </div>
    );
  }

  const runs = query.data?.runs ?? [];

  return (
    <div>
      <div className="section-head">
        <span className="section-index">01</span>
        <h2 className="section-title">Audit Ledger (Read-only)</h2>
        <span className="section-rule" />
        <span className="badge badge-info">Append-only audit trail</span>
      </div>

      {runs.length === 0 ? (
        <div className="empty-state">No workflow runs recorded.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Run ID</th>
                <th>Application ID</th>
                <th>Step Sequence</th>
                <th className="num">Attempts</th>
                <th>Outcome</th>
                <th>Timestamp (IST)</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr
                  key={run.id}
                  className="clickable-row"
                  onClick={() => setSelectedRun(run)}
                >
                  <td className="cell-id">{run.id}</td>
                  <td className="cell-id">{run.application_id}</td>
                  <td style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                    Intake Check → Triage Rules → PDF Extraction → Citation Gate → Human Sign-off
                  </td>
                  <td className="num">{run.attempts}</td>
                  <td>
                    <span className={`badge ${run.outcome.includes('Blocked') ? 'badge-warning' : 'badge-success'}`}>
                      {run.outcome}
                    </span>
                  </td>
                  <td className="num">{formatIST(run.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedRun && (
        <RunTimelineDrawer run={selectedRun} onClose={() => setSelectedRun(null)} />
      )}
    </div>
  );
}

function RunTimelineDrawer({ run, onClose }: { run: WorkflowRun; onClose: () => void }) {
  const panelRef = useFocusTrap<HTMLDivElement>();

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Workflow Run Timeline">
      <div className="drawer-panel" ref={panelRef}>
        <div className="drawer-header">
          <div>
            <div className="eyebrow">Workflow run</div>
            <h2 className="drawer-title-mono" style={{ marginTop: '4px' }}>
              {run.id} · {run.application_id}
            </h2>
            <div className="drawer-subline">
              Outcome: {run.outcome} · {formatIST(run.created_at)}
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="drawer-body">
          <div className="locked-note" style={{ marginBottom: '20px' }}>
            Read-only workflow timeline. Audit records are immutable and cannot be edited.
          </div>
          <div className="data-list">
            {run.steps.map((s, idx) => (
              <div key={`${s.step}-${idx}`}>
                <div className="check-row">
                  <span className="check-label">
                    <span className="section-index">{String(idx + 1).padStart(2, '0')}</span>{' '}
                    {s.step}
                  </span>
                  <span
                    className={`badge ${
                      s.status === 'passed'
                        ? 'badge-success'
                        : s.status === 'flagged' || s.status === 'blocked'
                          ? 'badge-error'
                          : 'badge-info'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <div className="detail-line">
                  Citation: {s.citation}
                  <br />
                  {formatIST(s.timestamp)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
