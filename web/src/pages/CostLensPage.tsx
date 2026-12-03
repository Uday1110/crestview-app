import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';

/** Formats INR amounts with 4 decimals for sub-₹0.10 live token calls so micro-spend does not round to ₹0.00. */
function formatInr(amount: number): string {
  return `₹${amount > 0 && amount < 0.1 ? amount.toFixed(4) : amount.toFixed(2)}`;
}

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

  if (query.isLoading) return <div className="empty-state">Loading cost telemetry...</div>;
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
    <div>
      <section className="section-block">
        <div className="section-head">
          <span className="section-index">01</span>
          <h2 className="section-title">Recorded &amp; projected spend</h2>
          <span className="section-rule" />
        </div>

        <div className="metrics-strip">
          <div className="card">
            <div className="metric-title">Total Recorded Spend</div>
            <div className="metric-value">{formatInr(data.totalInr)}</div>
            <div className="metric-sub">
              ${data.totalUsd.toFixed(2)} USD @ ₹{data.inrPerUsd}/USD · Extraction passes logged: {data.entries.length}
            </div>
          </div>

          <div className="card">
            <div className="metric-title">
              Projected Cost / Application ({annualApps.toLocaleString('en-IN')}/yr)
            </div>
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
      </section>

      <section className="section-block">
        <div className="section-head">
          <span className="section-index">02</span>
          <h2 className="section-title">Assumptions &amp; daily spend</h2>
          <span className="section-rule" />
        </div>

        <div className="breakdown-grid">
          <div className="card">
            <div className="eyebrow" style={{ marginBottom: '16px' }}>
              Editable Volume &amp; Cost Assumptions
            </div>
            <div className="assumption-grid">
              <div>
                <label htmlFor="cost-annual-apps" className="field-label">
                  Annual Applications
                </label>
                <input
                  id="cost-annual-apps"
                  type="number"
                  className="input mono"
                  value={annualApps}
                  onChange={(e) => setAnnualApps(Math.max(1, Number(e.target.value)))}
                />
              </div>
              <div>
                <label htmlFor="cost-avg-passes" className="field-label">
                  Avg Passes / Case
                </label>
                <input
                  id="cost-avg-passes"
                  type="number"
                  step="0.05"
                  className="input mono"
                  value={avgPasses}
                  onChange={(e) => setAvgPasses(Math.max(1, Number(e.target.value)))}
                />
              </div>
              <div>
                <label htmlFor="cost-per-pass" className="field-label">
                  Cost / Pass (₹)
                </label>
                <input
                  id="cost-per-pass"
                  type="number"
                  step="0.1"
                  className="input mono"
                  value={costPerPassInr}
                  onChange={(e) => setCostPerPassInr(Math.max(0, Number(e.target.value)))}
                />
              </div>
              <div>
                <label htmlFor="cost-clinic" className="field-label">
                  Clinic Medical Cost (₹, assumption)
                </label>
                <input
                  id="cost-clinic"
                  type="number"
                  className="input mono"
                  value={clinicCostInr}
                  onChange={(e) => setClinicCostInr(Math.max(0, Number(e.target.value)))}
                />
              </div>
              <div>
                <label htmlFor="cost-waiver-share" className="field-label">
                  Waiver Share (% assumption)
                </label>
                <input
                  id="cost-waiver-share"
                  type="number"
                  max={100}
                  min={0}
                  className="input mono"
                  value={waiverSharePct}
                  onChange={(e) =>
                    setWaiverSharePct(Math.min(100, Math.max(0, Number(e.target.value))))
                  }
                />
              </div>
            </div>
          </div>

          <div className="card">
            <div className="eyebrow" style={{ marginBottom: '16px' }}>
              Daily Spend (₹ INR)
            </div>
            {data.dailySpend.length === 0 ? (
              <div className="empty-state empty-state-inline">No daily spend entries yet.</div>
            ) : (
              <div>
                {data.dailySpend.map((d) => (
                  <div key={d.date} className="spend-row">
                    <span>{d.date}</span>
                    <div className="bar-track">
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
      </section>

      <section className="section-block">
        <div className="section-head">
          <span className="section-index">03</span>
          <h2 className="section-title">Extraction pass ledger</h2>
          <span className="section-rule" />
          <span className="section-note">{data.entries.length} entries</span>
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
                <th className="num">Latency</th>
                <th className="num">Cost (₹)</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <div className="check-label">{entry.step_name}</div>
                    <div className="cell-sub mono">{entry.application_id}</div>
                  </td>
                  <td className="num">{entry.endpoint}</td>
                  <td className="num">{entry.model}</td>
                  <td>
                    <span className={`badge ${entry.outcome === 'verified' ? 'badge-success' : 'badge-warning'}`}>
                      {entry.outcome}
                    </span>
                  </td>
                  <td>{entry.scan_quality_flag}</td>
                  <td className="num">{entry.latency_ms} ms</td>
                  <td className="num">{formatInr(entry.cost_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
