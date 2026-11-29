import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../api/client';
import { formatIST } from '../utils/time';

type RuleSet = 'waiver_thresholds' | 'fraud_rules' | 'extraction_prompts' | 'citation_gate';

const RULE_SET_LABELS: Record<RuleSet, string> = {
  waiver_thresholds: 'Medical Waiver Thresholds',
  fraud_rules: 'Fraud and Anti-Selection Rules',
  extraction_prompts: 'Lab Extraction Prompts',
  citation_gate: 'Citation Gate Checks',
};

const PROMPT_TONE_PRESETS: Record<
  string,
  { label: string; systemPrompt: string; temperature: number }
> = {
  'strict-clinical-citation': {
    label: 'Strict Clinical Citation (Recommended)',
    systemPrompt:
      'Extract diagnostic lab measurements verbatim from the provided PDF pages. Return exact page and line numbers. Flag any smudged, blurred, or low-contrast line with scan_quality="low" and confidence < 0.98. Never approve, decline, or recommend underwriting decisions.',
    temperature: 0,
  },
  'conservative-audit-first': {
    label: 'Conservative Audit-First',
    systemPrompt:
      'Extract lab values only when character legibility is unambiguous. On any borderline glyph or scan artifact, lower confidence below 0.95 and mark scan_quality="low" so a human underwriter verifies manually. Never recommend policy actions.',
    temperature: 0,
  },
  'concise-structured-json': {
    label: 'Concise Structured JSON',
    systemPrompt:
      'Return strictly valid JSON with test name, exact measured value, unit, page number, line number, confidence score, and scan_quality. Do not infer missing digits or make underwriting decisions.',
    temperature: 0,
  },
};

interface RulesResponse {
  versions: Array<{
    id: string;
    rule_set: RuleSet;
    content: string;
    version: number;
    created_at: string;
    backtest_passed_at: string | null;
    reinsurer_signoff: number;
  }>;
  backtests: Array<{
    id: string;
    content_hash: string;
    passed: number;
    total_cases: number;
    early_disclosure_risk_delta: number;
    summary: string;
    created_at: string;
  }>;
}

interface BacktestResult {
  id: string;
  contentHash: string;
  passed: boolean;
  totalCases: number;
  earlyDisclosureRiskDelta: number;
  summary: string;
  createdAt: string;
}

export function RuleLabPage() {
  const queryClient = useQueryClient();
  const [candidates, setCandidates] = useState<Record<RuleSet, string>>({
    waiver_thresholds: '',
    fraud_rules: '',
    extraction_prompts: '',
    citation_gate: '',
  });
  const [lastBacktest, setLastBacktest] = useState<BacktestResult | null>(null);
  const [testedSnapshot, setTestedSnapshot] = useState<string | null>(null);
  const [runningBacktest, setRunningBacktest] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['rules'],
    queryFn: () => apiFetch<RulesResponse>('/api/rules'),
  });

  useEffect(() => {
    if (!query.data) return;
    const latest: Partial<Record<RuleSet, string>> = {};
    for (const row of query.data.versions) {
      if (!latest[row.rule_set]) {
        latest[row.rule_set] = row.content;
      }
    }
    setCandidates((prev) => ({
      waiver_thresholds: prev.waiver_thresholds || latest.waiver_thresholds || '{}',
      fraud_rules: prev.fraud_rules || latest.fraud_rules || '{}',
      extraction_prompts: prev.extraction_prompts || latest.extraction_prompts || '{}',
      citation_gate: prev.citation_gate || latest.citation_gate || '{}',
    }));
  }, [query.data]);

  if (query.isLoading) return <div className="card">Loading rule lab...</div>;
  if (query.isError) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        {(query.error as Error).message}
      </div>
    );
  }

  const currentSnapshot = JSON.stringify(candidates);
  const canSave =
    !saving &&
    !runningBacktest &&
    lastBacktest !== null &&
    lastBacktest.passed &&
    testedSnapshot === currentSnapshot;

  async function handleBacktest() {
    setError(null);
    setSaveMessage(null);
    setRunningBacktest(true);
    try {
      const result = await apiFetch<BacktestResult>('/api/rules/backtest', {
        method: 'POST',
        body: JSON.stringify({ candidates }),
      });
      setLastBacktest(result);
      setTestedSnapshot(JSON.stringify(candidates));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Back-test failed');
    } finally {
      setRunningBacktest(false);
    }
  }

  async function handleSave() {
    setError(null);
    setSaveMessage(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ version: number; reinsurerSignoff: boolean }>(
        '/api/rules/versions',
        {
          method: 'POST',
          body: JSON.stringify({ candidates }),
        },
      );
      setSaveMessage(
        `Saved candidate rule version v${res.version} (reinsurer sign-off: pending before production activation).`,
      );
      await queryClient.invalidateQueries({ queryKey: ['rules'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save rule version');
    } finally {
      setSaving(false);
    }
  }

  const versionNumbers = Array.from(new Set((query.data?.versions ?? []).map((v) => v.version)));

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>Rule Lab</h2>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
            Reinsurer sign-off is required before any saved version can be activated in production.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            className="btn"
            disabled={runningBacktest}
            onClick={handleBacktest}
          >
            {runningBacktest ? 'Extracting and verifying' : 'Run back-test set'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canSave}
            title={
              !canSave
                ? 'Run and pass back-test on current edits; reinsurer sign-off required before production activation'
                : 'Save version'
            }
            onClick={handleSave}
          >
            {saving ? 'Saving...' : 'Save version'}
          </button>
        </div>
      </div>

      {!canSave && (
        <div className="inline-alert inline-alert-info" style={{ marginBottom: 0 }}>
          Save version is disabled until a back-test passes on the exact current configuration without increasing early non-disclosure risk. Reinsurer sign-off is required before production activation.
        </div>
      )}

      {error && (
        <div className="inline-alert inline-alert-error" role="alert" style={{ marginBottom: 0 }}>
          {error}
        </div>
      )}

      {saveMessage && (
        <div className="inline-alert inline-alert-success" role="status" style={{ marginBottom: 0 }}>
          {saveMessage}
        </div>
      )}

      {lastBacktest && (
        <div
          className={`inline-alert ${lastBacktest.passed ? 'inline-alert-success' : 'inline-alert-error'}`}
          style={{ marginBottom: 0 }}
        >
          <strong>{lastBacktest.passed ? 'Back-test PASS' : 'Back-test FAIL'}</strong> ({lastBacktest.totalCases} synthetic cases · {formatIST(lastBacktest.createdAt)}):{' '}
          {lastBacktest.summary}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: '16px', alignItems: 'start' }}>
        <aside className="card">
          <h3 style={{ marginTop: 0, fontSize: 'var(--text-sm)' }}>Version History</h3>
          <div style={{ display: 'grid', gap: '8px' }}>
            {versionNumbers.map((ver) => {
              const sample = query.data!.versions.find((v) => v.version === ver)!;
              return (
                <div
                  key={ver}
                  style={{
                    padding: '8px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-subtle)',
                    fontSize: 'var(--text-xs)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>Version v{ver}</strong>
                    <span className={`badge ${sample.reinsurer_signoff ? 'badge-success' : 'badge-warning'}`}>
                      {sample.reinsurer_signoff ? 'Signed off' : 'Pending sign-off'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>
                    {formatIST(sample.created_at)}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
          {(Object.keys(RULE_SET_LABELS) as RuleSet[]).map((key) => (
            <div key={key} className="card">
              <label htmlFor={`rule-${key}`} style={{ display: 'block', fontWeight: 700, fontSize: 'var(--text-sm)', marginBottom: '8px' }}>
                {RULE_SET_LABELS[key]}
              </label>
              {key === 'extraction_prompts' && (
                <div style={{ marginBottom: '8px' }}>
                  <label
                    htmlFor="prompt-tone-select"
                    style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginBottom: '4px' }}
                  >
                    Prompt Tone Preset (applies to primary &amp; fallback Gemini models)
                  </label>
                  <select
                    id="prompt-tone-select"
                    className="select"
                    value={(() => {
                      try {
                        const parsed = JSON.parse(candidates.extraction_prompts) as { promptTone?: string };
                        return parsed.promptTone ?? 'strict-clinical-citation';
                      } catch {
                        return 'strict-clinical-citation';
                      }
                    })()}
                    onChange={(e) => {
                      const tone = e.target.value;
                      const preset = PROMPT_TONE_PRESETS[tone];
                      if (!preset) return;
                      try {
                        const curr = JSON.parse(candidates.extraction_prompts) as Record<string, unknown>;
                        const updated = {
                          ...curr,
                          promptTone: tone,
                          systemPrompt: preset.systemPrompt,
                          temperature: preset.temperature,
                        };
                        setCandidates((prev) => ({
                          ...prev,
                          extraction_prompts: JSON.stringify(updated, null, 2),
                        }));
                      } catch {
                        // Leave raw editor untouched if user has invalid JSON in progress
                      }
                    }}
                  >
                    {Object.entries(PROMPT_TONE_PRESETS).map(([toneKey, preset]) => (
                      <option key={toneKey} value={toneKey}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <textarea
                id={`rule-${key}`}
                className="textarea"
                rows={10}
                style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}
                value={candidates[key]}
                onChange={(e) => setCandidates((prev) => ({ ...prev, [key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
