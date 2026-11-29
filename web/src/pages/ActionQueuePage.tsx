import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';
import { formatIST } from '../utils/time';

interface ActionRow {
  id: string;
  application_id: string;
  action_type: 'medical_requirement_triage' | 'preapproved_nudge';
  template_key: string | null;
  status: string;
  released_by: string;
  released_by_name: string;
  released_at: string;
  masked_name: string;
  channel: string;
  sum_assured_lakh: number;
}

interface ActionAuditResponse {
  action: ActionRow;
  events: Array<{
    id: string;
    actor_name: string | null;
    actor_role: string | null;
    action: string;
    entity_type: string;
    entity_id: string;
    payload: string;
    created_at: string;
  }>;
  immutabilityNote: string;
}

export function ActionQueuePage() {
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['actions'],
    queryFn: () =>
      apiFetch<{ actions: ActionRow[]; retentionNote: string }>('/api/actions'),
  });

  const auditQuery = useQuery({
    queryKey: ['action-audit', selectedActionId],
    enabled: selectedActionId !== null,
    queryFn: () => apiFetch<ActionAuditResponse>(`/api/actions/${selectedActionId}/audit`),
  });

  if (query.isLoading) return <div className="card">Loading action queue...</div>;
  if (query.isError) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        {(query.error as Error).message}
      </div>
    );
  }

  const actions = query.data?.actions ?? [];

  return (
    <div>
      <div className="inline-alert inline-alert-info">
        {query.data?.retentionNote ??
          'Records wait here for the scheduled batch window and are fully reconstructable for 8-year audit.'}
      </div>

      {actions.length === 0 ? (
        <div className="card">No actions have been released to the batch queue yet.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Application ID</th>
                <th>Action Type</th>
                <th>Released By</th>
                <th>Released At (IST)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {actions.map((row) => (
                <tr
                  key={row.id}
                  className="clickable-row"
                  onClick={() => setSelectedActionId(row.id)}
                >
                  <td>
                    <strong>{row.application_id}</strong>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                      {row.masked_name}
                    </div>
                  </td>
                  <td>
                    {row.action_type === 'medical_requirement_triage'
                      ? 'Medical Requirement Triage'
                      : 'Pre-Approved WhatsApp Nudge'}
                  </td>
                  <td>{row.released_by_name}</td>
                  <td>{formatIST(row.released_at)}</td>
                  <td>
                    <span className="badge badge-success">{row.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedActionId && (
        <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Action Audit Trail">
          <div className="drawer-panel">
            <div className="drawer-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>Action Audit Trail</h2>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                  Action ID: {selectedActionId}
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedActionId(null)}>
                Close
              </button>
            </div>
            <div className="drawer-body">
              <div className="locked-note" style={{ marginBottom: '12px' }}>
                🔒 Audit records are immutable and cannot be edited.
              </div>
              {auditQuery.isLoading && <div className="card">Loading audit trail...</div>}
              {auditQuery.isError && (
                <div className="inline-alert inline-alert-error">
                  {(auditQuery.error as Error).message}
                </div>
              )}
              {auditQuery.data && (
                <div style={{ display: 'grid', gap: '8px' }}>
                  {auditQuery.data.events.map((ev) => (
                    <div key={ev.id} className="card" style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{ev.action}</strong>
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                          {formatIST(ev.created_at)}
                        </span>
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        Actor: {ev.actor_name ?? ev.entity_id} ({ev.actor_role ?? 'system'})
                      </div>
                      <pre
                        style={{
                          margin: '6px 0 0',
                          fontSize: '11px',
                          background: 'var(--bg-subtle)',
                          padding: '6px',
                          borderRadius: '4px',
                          overflowX: 'auto',
                        }}
                      >
                        {ev.payload}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
