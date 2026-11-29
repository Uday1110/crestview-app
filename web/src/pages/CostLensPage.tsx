import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';

interface CostResponse {
  entries: Array<{
    id: string;
    application_id: string;
    step_name: string;
    endpoint: string;
    model: string;
    outcome: string;
    scan_quality_flag: string;
    latency_ms: number;
    cost_inr: number;
    created_at: string;
  }>;
  totalInr: number;
  totalUsd: number;
  inrPerUsd: number;
  dailySpend: Array<{ date: string; costInr: number }>;
  assumptions: {
    annualApplications: number;
    avgPassesPerCase: number;
    avgCostPerPassInr: number;
    avoidedClinicMedicalCostInr: number;
    waiverSharePct: number;
    note: string;
  };
}

export function CostLensPage() {
  const [annualApps, setAnnualApps] = useState(210000);
  const [avgPasses, setAvgPasses] = useState(1.25);
  const [costPerPassInr, setCostPerPassInr] = useState(3.5);
  const [clinicCostInr, setClinicCostInr] = useState(1850);
  const [waiverSharePct, setWaiverSharePct] = useState(28);

  const query = useQuery({
    queryKey: ['costs'],
    queryFn: () => apiFetch<CostResponse>('/api/costs'),
  });

  if (query.isLoading) return <div className="card">Loading cost telemetry...</div>;
  if (query.isError) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        {(query.error as Error).message}
      </div>
    );
  }

  const data = query.data!;
  const projectedPerAppInr = avgPasses * costPerPassInr;
  const projectedAnnualAiInr = annualApps * projectedPerAppInr;
  const avoidedAnnualClinicInr = annualApps * (waiverSharePct / 100) * clinicCostInr;
  const maxDaily = Math.max(...data.dailySpend.map((d) => d.costInr), 1);

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <div className="metrics-strip">
        <div className="card">
          <div className="metric-title">Total Recorded Spend</div>
          <div className="metric-value">
            ₹{data.totalInr.toFixed(2)}{' '}
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', fontWeight: 500 }}>
              (${data.totalUsd.toFixed(2)} USD @ ₹{data.inrPerUsd}/USD)
            </span>
          </div>
          <div className="metric-sub">Extraction passes logged: {data.entries.length}</div>
        </div>

        <div className="card">
          <div className="metric-title">Projected Cost / Application ({annualApps.toLocaleString('en-IN')}/yr)</div>
          <div className="metric-value">₹{projectedPerAppInr.toFixed(2)} / app</div>
          <div className="metric-sub">
            Annual AI run-rate: ₹{(projectedAnnualAiInr / 100000).toFixed(2)} Lakhs
          </div>
        </div>

        <div className="card">
          <div className="metric-title">Avoided clinic medical costs (assumption, to validate)</div>
          <div className="metric-value">₹{(avoidedAnnualClinicInr / 10000000).toFixed(2)} Cr / yr</div>
          <div className="metric-sub">
            Assumes {waiverSharePct}% waiver share × ₹{clinicCostInr} clinic medical cost
          </div>
        </div>
      </div>

      <div className="breakdown-grid">
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 'var(--text-md)' }}>Editable Volume &amp; Cost Assumptions</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label style={{ fontSize: 'var(--text-xs)' }}>
              Annual Applications
              <input
                type="number"
                className="input"
                value={annualApps}
                onChange={(e) => setAnnualApps(Math.max(1, Number(e.target.value)))}
              />
            </label>
            <label style={{ fontSize: 'var(--text-xs)' }}>
              Avg Passes / Case
              <input
                type="number"
                step="0.05"
                className="input"
                value={avgPasses}
                onChange={(e) => setAvgPasses(Math.max(1, Number(e.target.value)))}
              />
            </label>
            <label style={{ fontSize: 'var(--text-xs)' }}>
              Cost / Pass (₹)
              <input
                type="number"
                step="0.1"
                className="input"
                value={costPerPassInr}
                onChange={(e) => setCostPerPassInr(Math.max(0, Number(e.target.value)))}
              />
            </label>
            <label style={{ fontSize: 'var(--text-xs)' }}>
              Clinic Medical Cost (₹, assumption)
              <input
                type="number"
                className="input"
                value={clinicCostInr}
                onChange={(e) => setClinicCostInr(Math.max(0, Number(e.target.value)))}
              />
            </label>
            <label style={{ fontSize: 'var(--text-xs)' }}>
              Waiver Share (% assumption)
              <input
                type="number"
                max={100}
                min={0}
                className="input"
                value={waiverSharePct}
                onChange={(e) => setWaiverSharePct(Math.min(100, Math.max(0, Number(e.target.value))))}
              />
            </label>
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 'var(--text-md)' }}>Daily Spend (₹ INR)</h3>
          {data.dailySpend.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>No daily spend entries yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: '8px' }}>
              {data.dailySpend.map((d) => (
                <div key={d.date} style={{ display: 'grid', gridTemplateColumns: '96px 1fr 64px', alignItems: 'center', gap: '8px', fontSize: 'var(--text-xs)' }}>
                  <span>{d.date}</span>
                  <div className="bar-track" style={{ margin: 0 }}>
                    <div
                      className="bar-segment-primary"
                      style={{ width: `${Math.round((d.costInr / maxDaily) * 100)}%` }}
                    />
                  </div>
                  <strong style={{ textAlign: 'right' }}>₹{d.costInr.toFixed(2)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Step Name</th>
              <th>Endpoint</th>
              <th>Model</th>
              <th>Outcome</th>
              <th>Scan Quality Flag</th>
              <th>Latency</th>
              <th>Cost (₹)</th>
            </tr>
          </thead>
          <tbody>
            {data.entries.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <strong>{entry.step_name}</strong>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    {entry.application_id}
                  </div>
                </td>
                <td>{entry.endpoint}</td>
                <td>{entry.model}</td>
                <td>
                  <span className={`badge ${entry.outcome === 'verified' ? 'badge-success' : 'badge-warning'}`}>
                    {entry.outcome}
                  </span>
                </td>
                <td>{entry.scan_quality_flag}</td>
                <td>{entry.latency_ms} ms</td>
                <td>₹{entry.cost_inr.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
