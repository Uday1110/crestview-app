import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';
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

  if (query.isLoading) return <div className="card">Loading audit ledger...</div>;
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>Audit Ledger (Read-only)</h2>
        <span className="badge badge-info">Append-only audit trail</span>
      </div>

      {runs.length === 0 ? (
        <div className="card">No workflow runs recorded.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Run ID</th>
                <th>Application ID</th>
                <th>Step Sequence</th>
                <th>Attempts</th>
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
                  <td><strong>{run.id}</strong></td>
                  <td>{run.application_id}</td>
                  <td style={{ fontSize: 'var(--text-xs)' }}>
                    Intake Check → Triage Rules → PDF Extraction → Citation Gate → Human Sign-off
                  </td>
                  <td>{run.attempts}</td>
                  <td>
                    <span className={`badge ${run.outcome.includes('Blocked') ? 'badge-warning' : 'badge-success'}`}>
                      {run.outcome}
                    </span>
                  </td>
                  <td>{formatIST(run.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedRun && (
        <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Workflow Run Timeline">
          <div className="drawer-panel">
            <div className="drawer-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>
                  {selectedRun.id} · {selectedRun.application_id}
                </h2>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                  Outcome: {selectedRun.outcome} · {formatIST(selectedRun.created_at)}
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedRun(null)}>
                Close
              </button>
            </div>
            <div className="drawer-body">
              <div className="locked-note" style={{ marginBottom: '14px' }}>
                🔒 Read-only workflow timeline. Audit records are immutable and cannot be edited.
              </div>
              <div style={{ display: 'grid', gap: '10px' }}>
                {selectedRun.steps.map((s, idx) => (
                  <div key={`${s.step}-${idx}`} className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{idx + 1}. {s.step}</strong>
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
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
                      Citation: {s.citation}
                    </div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {formatIST(s.timestamp)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
