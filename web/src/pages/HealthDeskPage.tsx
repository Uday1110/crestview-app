import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, apiFetch } from '../api/client';
import { formatIST } from '../utils/time';

interface SystemHealthResponse {
  components: Array<{
    id: string;
    component: string;
    status: 'healthy' | 'degraded' | 'unavailable';
    updated_at: string;
  }>;
  dpiaStatus: 'approved' | 'pending';
  gatewayStatusLabel: string;
  outageSimulated: boolean;
}

function getHealthBadge(status: string): string {
  switch (status) {
    case 'healthy':
      return 'badge-success';
    case 'degraded':
      return 'badge-warning';
    default:
      return 'badge-error';
  }
}

export function HealthDeskPage() {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingEnabled, setPendingEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const query = useQuery({
    queryKey: ['system-health'],
    queryFn: () => apiFetch<SystemHealthResponse>('/api/system-health'),
  });

  if (query.isLoading) return <div className="card">Loading system health...</div>;
  if (query.isError) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        {(query.error as Error).message}
      </div>
    );
  }

  const data = query.data!;

  function handleRequestToggle() {
    setPendingEnabled(!data.outageSimulated);
    setConfirmOpen(true);
  }

  async function handleConfirmToggle() {
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/system-health/outage', {
        method: 'POST',
        body: JSON.stringify({ enabled: pendingEnabled, confirm: true }),
      });
      setConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['system-health'] });
      await queryClient.invalidateQueries({ queryKey: ['config-status'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to toggle outage simulation');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>Health Desk</h2>
        <button
          type="button"
          className={`btn ${data.outageSimulated ? 'btn-primary' : 'btn-danger'}`}
          onClick={handleRequestToggle}
        >
          {data.outageSimulated ? 'Clear simulated outage' : 'Simulate endpoint outage'}
        </button>
      </div>

      {error && (
        <div className="inline-alert inline-alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="metrics-strip">
        {data.components.map((comp) => {
          const isGateway = comp.component === 'In-Region Private AI Gateway';
          const statusLabel = comp.status.charAt(0).toUpperCase() + comp.status.slice(1);
          return (
            <div key={comp.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <strong>{comp.component}</strong>
                <span className={`badge ${getHealthBadge(comp.status)}`}>{statusLabel}</span>
              </div>

              {isGateway && (
                <div style={{ marginTop: '10px' }}>
                  <span className={`badge ${data.dpiaStatus === 'approved' ? 'badge-success' : 'badge-warning'}`}>
                    {data.gatewayStatusLabel}
                  </span>
                </div>
              )}

              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: '10px' }}>
                Updated: {formatIST(comp.updated_at)}
              </div>
            </div>
          );
        })}
      </div>

      {confirmOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm Outage Simulation">
          <div className="modal-dialog">
            <h3 style={{ marginTop: 0 }}>
              {pendingEnabled ? 'Confirm Endpoint Outage Simulation' : 'Clear Endpoint Outage Simulation'}
            </h3>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
              {pendingEnabled
                ? 'Enabling outage simulation marks the In-Region Private AI Gateway Unavailable and displays "Fallback to manual PDF queue" across every workspace screen.'
                : 'Clearing outage simulation restores the In-Region Private AI Gateway card to Healthy.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={submitting}
                onClick={handleConfirmToggle}
              >
                {submitting ? 'Applying...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
