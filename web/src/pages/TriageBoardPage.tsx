import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiFetch, type SafeUser } from '../api/client';
import { CaseDrawer } from '../components/CaseDrawer';
import { useAssistantContext } from '../context/AssistantContext';

export interface TriageBoardApp {
  id: string;
  masked_name: string;
  age: number;
  channel: 'Bancassurance' | 'Online' | 'Agency';
  sum_assured_lakh: number;
  kyc_tenure_months: number;
  triage_tag: 'Waiver Candidate' | 'Medical Required';
  reinsurer_status: 'Not requested' | 'Pending' | 'Approved';
  owner_team: string;
  rule_version: string;
  stage: string;
  board_column: string;
  days_elapsed: number;
  reschedule_risk: number;
  revision: number;
}

interface ApplicationsResponse {
  applications: TriageBoardApp[];
  metrics: {
    medianTurnaroundDays: number;
    proposedTargetDays: number;
    daysWaitingForMedicals: number;
    otherProcessDays: number;
    dropOutRatePct: number;
    proposedDropOutTargetPct: number;
    dropOutDuringMedicalWaitPct: number;
    targetNote: string;
  };
}

const COLUMNS = [
  'New Intake & Triage',
  'Awaiting Medicals (Clinic)',
  'Lab PDF Received — Verify',
  'Ready for Decision',
] as const;

const CHANNELS = ['All', 'Bancassurance', 'Online', 'Agency'] as const;

function getStageBadgeClass(stage: string): string {
  switch (stage) {
    case 'Ready for Decision':
    case 'Released to Policy Queue':
      return 'badge-success';
    case 'Needs Verification':
      return 'badge-warning';
    case 'Deferred / Referred':
      return 'badge-error';
    default:
      return 'badge-info';
  }
}

export function TriageBoardPage({ user }: { user: SafeUser }) {
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>('All');
  const [search, setSearch] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const { setActiveApplicationId } = useAssistantContext();

  useEffect(() => {
    setActiveApplicationId(selectedAppId);
    return () => setActiveApplicationId(null);
  }, [selectedAppId, setActiveApplicationId]);

  const query = useQuery({
    queryKey: ['applications', channel, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (channel !== 'All') params.set('channel', channel);
      if (search.trim()) params.set('q', search.trim());
      return apiFetch<ApplicationsResponse>(`/api/applications?${params.toString()}`);
    },
  });

  if (query.isLoading) {
    return <div className="empty-state">Loading triage board...</div>;
  }

  if (query.isError) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        {(query.error as Error).message}
      </div>
    );
  }

  const applications = query.data?.applications ?? [];
  const metrics = query.data?.metrics;

  return (
    <div>
      <section className="section-block">
        <div className="section-head">
          <span className="section-index">01</span>
          <h2 className="section-title">Throughput</h2>
          <span className="section-rule" />
        </div>

        <div className="metrics-strip">
          <div className="card">
            <div className="metric-title">Median Turnaround</div>
            <div className="metric-value">{metrics?.medianTurnaroundDays ?? 19} days</div>
            <div className="metric-sub">
              Proposed target: {metrics?.proposedTargetDays ?? 5} days ({metrics?.targetNote ?? 'proposed, to confirm with sponsor'})
            </div>
          </div>
          <div className="card">
            <div className="metric-title">Days Waiting for Medicals</div>
            <div className="metric-value">
              {metrics?.daysWaitingForMedicals ?? 11} of {metrics?.medianTurnaroundDays ?? 19} days
            </div>
            <div className="metric-sub">Primary bottleneck across non-waived proposals</div>
          </div>
          <div className="card">
            <div className="metric-title">Drop-out Rate</div>
            <div className="metric-value">{metrics?.dropOutRatePct ?? 27}%</div>
            <div className="metric-sub">
              Proposed target: under {metrics?.proposedDropOutTargetPct ?? 12}% ({metrics?.targetNote ?? 'proposed, to confirm with sponsor'})
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-head">
          <span className="section-index">02</span>
          <h2 className="section-title">Where the time goes</h2>
          <span className="section-rule" />
        </div>

        <div className="breakdown-grid">
          <div className="card">
            <div className="eyebrow">Where the days go</div>
            <div className="bar-track" aria-label="Turnaround days breakdown">
              <div className="bar-segment-primary" style={{ width: '58%' }} title="11d medical wait" />
              <div className="bar-segment-muted" style={{ width: '42%' }} title="8d other steps" />
            </div>
            <div className="bar-legend">
              <span>11 days: Medical wait (clinic booking &amp; reports)</span>
              <span>8 days: Intake, triage &amp; admin</span>
            </div>
          </div>

          <div className="card">
            <div className="eyebrow">Where drop-outs happen</div>
            <div className="bar-track" aria-label="Drop-out breakdown">
              <div className="bar-segment-primary" style={{ width: '70%' }} title="70% during medical wait" />
              <div className="bar-segment-muted" style={{ width: '30%' }} title="30% other stages" />
            </div>
            <div className="bar-legend">
              <span>70% during the medical wait</span>
              <span>30% intake &amp; post-decision</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-head">
          <span className="section-index">03</span>
          <h2 className="section-title">Triage Board</h2>
          <span className="section-rule" />
          <span className="section-note">{applications.length} applications</span>
        </div>

        <div className="board-toolbar">
          <div className="channel-pills" role="group" aria-label="Channel filter">
            {CHANNELS.map((c) => (
              <button
                key={c}
                type="button"
                className={`filter-link ${channel === c ? 'active' : ''}`}
                aria-pressed={channel === c}
                onClick={() => setChannel(c)}
              >
                {c}
              </button>
            ))}
          </div>

          <div style={{ width: '280px', maxWidth: '100%' }}>
            <label htmlFor="board-search" className="field-label">
              Search
            </label>
            <input
              id="board-search"
              type="search"
              className="input"
              placeholder="Search ID, masked name, or tag..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search applications"
            />
          </div>
        </div>

        <div className="kanban-grid">
          {COLUMNS.map((col) => {
            const cards = applications.filter((a) => a.board_column === col);
            return (
              <section key={col} className="kanban-column" aria-label={col}>
                <div className="kanban-col-header">
                  <span className="kanban-col-name">{col}</span>
                  <span className="kanban-col-count">{String(cards.length).padStart(2, '0')}</span>
                </div>

                {cards.length === 0 ? (
                  <div className="empty-state empty-state-inline">No applications in this stage.</div>
                ) : (
                  cards.map((card) => {
                    const hasRescheduleRisk = card.reschedule_risk === 1 || card.days_elapsed > 7;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        className="app-card"
                        onClick={() => setSelectedAppId(card.id)}
                      >
                        <div className="app-card-top">
                          <span className="app-card-id">{card.id}</span>
                          <span className="app-card-elapsed">{card.days_elapsed}d elapsed</span>
                        </div>

                        <div className="app-card-name">{card.masked_name}</div>
                        <div className="app-card-meta">
                          {card.channel} · ₹{card.sum_assured_lakh} Lakhs
                        </div>

                        <div className="app-card-badges">
                          <span className={`badge ${getStageBadgeClass(card.stage)}`}>{card.stage}</span>
                          <span className={`badge ${card.triage_tag === 'Waiver Candidate' ? 'badge-success' : 'badge-info'}`}>
                            {card.triage_tag}
                          </span>
                          <span className={`badge ${card.reinsurer_status === 'Approved' ? 'badge-success' : 'badge-warning'}`}>
                            Reinsurer: {card.reinsurer_status}
                          </span>
                          {hasRescheduleRisk && <span className="badge badge-warning">Reschedule Risk</span>}
                        </div>
                      </button>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
      </section>

      {selectedAppId && (
        <CaseDrawer
          applicationId={selectedAppId}
          user={user}
          onClose={() => setSelectedAppId(null)}
        />
      )}
    </div>
  );
}
