import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';
import { useFocusTrap } from '../utils/useFocusTrap';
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

  if (query.isLoading) return <div className="empty-state">Loading action queue...</div>;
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
      <div className="section-head">
        <span className="section-index">01</span>
        <h2 className="section-title">Action Queue</h2>
        <span className="section-rule" />
        <span className="section-note">{actions.length} released</span>
      </div>

      <div className="inline-alert inline-alert-info">
        {query.data?.retentionNote ??
          'Records wait here for the scheduled batch window and are fully reconstructable for 8-year audit.'}
      </div>

      {actions.length === 0 ? (
        <div className="empty-state">No actions have been released to the batch queue yet.</div>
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
                    <div className="cell-id">{row.application_id}</div>
                    <div className="cell-sub">{row.masked_name}</div>
                  </td>
                  <td>
                    {row.action_type === 'medical_requirement_triage'
                      ? 'Medical Requirement Triage'
                      : 'Pre-Approved WhatsApp Nudge'}
                  </td>
                  <td>{row.released_by_name}</td>
                  <td className="num">{formatIST(row.released_at)}</td>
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
        <AuditTrailDrawer
          actionId={selectedActionId}
          isLoading={auditQuery.isLoading}
          error={auditQuery.isError ? (auditQuery.error as Error).message : null}
          events={auditQuery.data?.events ?? null}
          onClose={() => setSelectedActionId(null)}
        />
      )}
    </div>
  );
}

function AuditTrailDrawer({
  actionId,
  isLoading,
  error,
  events,
  onClose,
}: {
  actionId: string;
  isLoading: boolean;
  error: string | null;
  events: ActionAuditResponse['events'] | null;
  onClose: () => void;
}) {
  const panelRef = useFocusTrap<HTMLDivElement>();

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Action Audit Trail">
      <div className="drawer-panel" ref={panelRef}>
        <div className="drawer-header">
          <div>
            <div className="eyebrow">Immutable record</div>
            <h2 className="drawer-title" style={{ marginTop: '4px' }}>Action Audit Trail</h2>
            <div className="drawer-subline">Action ID: {actionId}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="drawer-body">
          <div className="locked-note" style={{ marginBottom: '20px' }}>
            Audit records are immutable and cannot be edited.
          </div>
          {isLoading && <div className="empty-state">Loading audit trail...</div>}
          {error && <div className="inline-alert inline-alert-error">{error}</div>}
          {events && (
            <div className="data-list">
              {events.map((ev) => (
                <div key={ev.id}>
                  <div className="check-row">
                    <span className="check-label">{ev.action}</span>
                    <span className="detail-line" style={{ marginTop: 0 }}>
                      {formatIST(ev.created_at)}
                    </span>
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    Actor: {ev.actor_name ?? ev.entity_id} ({ev.actor_role ?? 'system'})
                  </div>
                  <pre className="audit-payload">{ev.payload}</pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
