import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, type SafeUser } from '../api/client';
import type { ApplicationBundle } from './CaseDrawer';
import { OverrideDialog } from './OverrideDialog';

export function VerificationGateDrawer({
  bundle,
  user,
  onUpdated,
  onBack,
  onClose,
}: {
  bundle: ApplicationBundle;
  user: SafeUser;
  onUpdated: (next: ApplicationBundle) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(bundle.labValues.map((l) => [l.id, l.value])),
  );
  const [actionType, setActionType] = useState<'medical_requirement_triage' | 'preapproved_nudge'>(
    'medical_requirement_triage',
  );
  const [templateKey, setTemplateKey] = useState<string>(
    bundle.preapprovedTemplates[0]?.key ?? 'clinic_slot_reminder_en',
  );
  const [showConfirmRelease, setShowConfirmRelease] = useState(false);
  const [showReferDialog, setShowReferDialog] = useState(false);
  const [referReason, setReferReason] = useState('');
  const [showOverride, setShowOverride] = useState(false);
  const [staleReleaseError, setStaleReleaseError] = useState<boolean>(false);
  const [lastExtractionMeta, setLastExtractionMeta] = useState<{
    model?: string;
    fallbackUsed?: boolean;
    promptTone?: string;
  } | null>(null);

  const app = bundle.application;
  const isBusy = busyMessage !== null;
  const passCount = Math.max(1, app.extraction_passes || 1);
  const hasUnverifiedOrLow = bundle.labValues.some(
    (l) => l.confidence < 0.98 || l.scan_quality !== 'good' || l.status !== 'verified',
  );
  const showThreePassBlocker = app.extraction_passes >= 3 && hasUnverifiedOrLow;
  const isStale = bundle.gateStale || staleReleaseError;

  const isWaiverNotApproved =
    app.triage_tag === 'Waiver Candidate' &&
    actionType === 'medical_requirement_triage' &&
    app.reinsurer_status !== 'Approved';

  const canRelease =
    !isBusy &&
    !isStale &&
    bundle.allGateChecksPassed &&
    !isWaiverNotApproved &&
    app.stage !== 'Released to Policy Queue' &&
    app.stage !== 'Deferred / Referred';

  const citedLines = new Set(bundle.labValues.map((l) => `${l.page}:${l.line}`));

  async function refreshQueries() {
    await queryClient.invalidateQueries({ queryKey: ['applications'] });
    await queryClient.invalidateQueries({ queryKey: ['application', app.id] });
    await queryClient.invalidateQueries({ queryKey: ['actions'] });
  }

  async function handleRunExtraction() {
    setError(null);
    setStatusBanner(null);
    setBusyMessage('Extracting and verifying...');
    try {
      const next = await apiFetch<
        ApplicationBundle & {
          extraction?: { model?: string; fallbackUsed?: boolean; promptTone?: string };
        }
      >(`/api/applications/${app.id}/extract`, {
        method: 'POST',
      });
      setStaleReleaseError(false);
      setLastExtractionMeta(next.extraction ?? null);
      onUpdated(next);
      await refreshQueries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Extraction pass failed');
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleReverifyGate() {
    setError(null);
    setStatusBanner('Re-running checks...');
    setBusyMessage('Extracting and verifying...');
    try {
      const next = await apiFetch<ApplicationBundle>(`/api/applications/${app.id}/verify`, {
        method: 'POST',
      });
      setStaleReleaseError(false);
      setStatusBanner('Gate checks re-verified for current revision.');
      onUpdated(next);
      await refreshQueries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to verify gate');
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleSaveLabValue(labId: string) {
    const newVal = (editValues[labId] ?? '').trim();
    if (!newVal) {
      setError('Lab value cannot be empty.');
      return;
    }
    setError(null);
    setStatusBanner('Re-running checks...');
    setBusyMessage('Extracting and verifying...');
    try {
      const next = await apiFetch<ApplicationBundle>(
        `/api/applications/${app.id}/labs/${labId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ value: newVal, confirmVerified: true }),
        },
      );
      setStaleReleaseError(false);
      setStatusBanner('Re-running checks complete — lab value verified and revision updated.');
      onUpdated(next);
      await refreshQueries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update lab value');
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleConfirmRelease() {
    setError(null);
    setBusyMessage('Extracting and verifying...');
    try {
      const res = await apiFetch<{ bundle: ApplicationBundle }>(
        `/api/applications/${app.id}/release`,
        {
          method: 'POST',
          body: JSON.stringify({
            action_type: actionType,
            template_key: actionType === 'preapproved_nudge' ? templateKey : undefined,
            expected_revision: app.revision,
          }),
        },
      );
      setShowConfirmRelease(false);
      setStatusBanner('Action queued for batch processing.');
      onUpdated(res.bundle);
      await refreshQueries();
    } catch (err) {
      setShowConfirmRelease(false);
      if (err instanceof ApiError && err.status === 409 && err.data.stale === true) {
        setStaleReleaseError(true);
      }
      setError(err instanceof ApiError ? err.message : 'Failed to release action');
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleRefer() {
    setError(null);
    setBusyMessage('Extracting and verifying...');
    try {
      const next = await apiFetch<ApplicationBundle>(`/api/applications/${app.id}/refer`, {
        method: 'POST',
        body: JSON.stringify({ reason: referReason }),
      });
      setShowReferDialog(false);
      setStatusBanner('Application referred to reinsurer and moved to Deferred / Referred.');
      onUpdated(next);
      await refreshQueries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to refer application');
    } finally {
      setBusyMessage(null);
    }
  }

  const selectedTemplate = bundle.preapprovedTemplates.find((t) => t.key === templateKey);

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Verification & Action Gate">
      <div className="drawer-panel drawer-panel-wide">
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={onBack}>
                ← Case Drawer
              </button>
              <h2 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>
                Verification &amp; Action Gate · {app.id}
              </h2>
              <span className="badge badge-info">Rev {app.revision}</span>
              <span className="badge">{app.stage}</span>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
              {app.masked_name} · {app.channel} · ₹{app.sum_assured_lakh} Lakhs · Reinsurer: {app.reinsurer_status}
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="drawer-body">
          <div className="locked-note" style={{ marginBottom: '14px' }}>
            🔒 Assistive use only. A qualified human underwriter makes every policy decision.
          </div>

          <div className="stepper" role="tablist" aria-label="Verification gate steps">
            <button
              type="button"
              className={`step-pill ${step === 1 ? 'active' : ''}`}
              onClick={() => setStep(1)}
            >
              1. Verify Evidence
            </button>
            <button
              type="button"
              className={`step-pill ${step === 2 ? 'active' : ''}`}
              onClick={() => setStep(2)}
            >
              2. Refine / Nudge
            </button>
            <button
              type="button"
              className={`step-pill ${step === 3 ? 'active' : ''}`}
              onClick={() => setStep(3)}
            >
              3. Release
            </button>
          </div>

          {isBusy && (
            <div className="inline-alert inline-alert-info" role="status">
              ⏳ {busyMessage}
            </div>
          )}

          {statusBanner && !isBusy && (
            <div className="inline-alert inline-alert-success" role="status">
              {statusBanner}
            </div>
          )}

          {error && (
            <div className="inline-alert inline-alert-error" role="alert">
              {error}
            </div>
          )}

          {isStale && (
            <div className="inline-alert inline-alert-warning" role="alert">
              <strong>New diagnostic evidence arrived after this check ran. Re-verify before releasing.</strong>
              <div style={{ marginTop: '8px' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={handleReverifyGate}
                  disabled={isBusy}
                >
                  Re-verify Gate
                </button>
              </div>
            </div>
          )}

          {showThreePassBlocker && (
            <div className="inline-alert inline-alert-error" role="alert">
              Automated extraction confidence below threshold. Manual PDF reading required before decision.
            </div>
          )}

          {step === 1 && (
            <div className="gate-split">
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                  <strong>Source Diagnostic PDF (Synthetic)</strong>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    {lastExtractionMeta?.model && (
                      <span className={`badge ${lastExtractionMeta.fallbackUsed ? 'badge-warning' : 'badge-info'}`}>
                        {lastExtractionMeta.model}
                        {lastExtractionMeta.fallbackUsed ? ' (Fallback)' : ''}
                      </span>
                    )}
                    <span className="badge">Extraction Pass {passCount} of 3</span>
                  </div>
                </div>

                {bundle.pdfFixture ? (
                  <div className="pdf-viewer" aria-label="Synthetic diagnostic PDF text">
                    <div style={{ fontWeight: 700, marginBottom: '8px', color: 'var(--brand-primary)' }}>
                      {bundle.pdfFixture.syntheticLabel}
                    </div>
                    {bundle.pdfFixture.pages.map((page) => (
                      <div key={page.pageNumber}>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                          Page {page.pageNumber}
                        </div>
                        {page.lines.map((line) => {
                          const isCited = citedLines.has(`${page.pageNumber}:${line.lineNumber}`);
                          return (
                            <div
                              key={line.lineNumber}
                              className={`pdf-line ${isCited ? 'pdf-line-cited' : ''}`}
                            >
                              <span style={{ color: 'var(--text-muted)', minWidth: '24px' }}>
                                L{line.lineNumber}
                              </span>
                              <span>{line.text}</span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="card">
                    {app.triage_tag === 'Waiver Candidate' && app.reinsurer_status === 'Approved'
                      ? 'Medical tests waived by reinsurer approval — no diagnostic lab PDF required.'
                      : app.triage_tag === 'Waiver Candidate'
                        ? 'Waiver Candidate — no diagnostic lab PDF required yet. Use Refer to Reinsurer in Step 3 to request reinsurer waiver approval.'
                        : 'Awaiting diagnostic lab PDF from clinic. Use Step 2/3 to release a Pre-Approved Clinic Nudge if needed.'}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleRunExtraction}
                    disabled={isBusy || !bundle.pdfFixture}
                    title={!bundle.pdfFixture ? 'No diagnostic lab PDF received yet' : undefined}
                  >
                    {isBusy ? 'Extracting and verifying' : 'Run Extraction Pass'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleReverifyGate}
                    disabled={isBusy}
                  >
                    Re-verify Gate
                  </button>
                  {user.role === 'underwriter' ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setShowOverride(true)}
                      disabled={isBusy}
                    >
                      Underwriter Override Code
                    </button>
                  ) : (
                    <span className="badge">Override code: Not available for your role</span>
                  )}
                </div>
              </div>

              <div>
                <strong style={{ display: 'block', marginBottom: '8px' }}>
                  Extracted Lab Values &amp; Citations
                </strong>
                {bundle.labValues.length === 0 ? (
                  <div className="card" style={{ marginBottom: '12px' }}>
                    No lab values extracted yet.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: '8px', marginBottom: '14px' }}>
                    {bundle.labValues.map((lab) => {
                      const flagged =
                        lab.status !== 'verified' || lab.confidence < 0.98 || lab.scan_quality !== 'good';
                      return (
                        <div key={lab.id} className="card" style={{ padding: '10px 12px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong>
                              {lab.name}: {lab.value} {lab.unit}
                            </strong>
                            <span className={`badge ${flagged ? 'badge-warning' : 'badge-success'}`}>
                              {flagged ? 'Unverified — Manual Check Required' : 'Verified'}
                            </span>
                          </div>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
                            Citation: Page {lab.page}, Line {lab.line} · Confidence: {lab.confidence.toFixed(2)} · Scan: {lab.scan_quality}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <strong style={{ display: 'block', marginBottom: '8px' }}>
                  Five Gate Checks (Rev {app.revision})
                </strong>
                <div style={{ display: 'grid', gap: '8px' }}>
                  {bundle.gateChecks.map((chk) => (
                    <div key={chk.id} className="card" style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                          {chk.passed ? '✓' : '✕'} {chk.check_key.replace(/_/g, ' ')}
                        </span>
                        <span className={`badge ${chk.passed ? 'badge-success' : 'badge-error'}`}>
                          {chk.passed ? 'Pass' : 'Fail'}
                        </span>
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        {chk.detail}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div style={{ display: 'grid', gap: '16px' }}>
              <div className="card">
                <h3 style={{ marginTop: 0, fontSize: 'var(--text-md)' }}>
                  Correct Flagged Lab Values Against Source PDF
                </h3>
                {bundle.labValues.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)', margin: 0 }}>No extracted lab values to edit.</p>
                ) : (
                  <div style={{ display: 'grid', gap: '12px' }}>
                    {bundle.labValues.map((lab) => (
                      <div
                        key={lab.id}
                        data-testid={`lab-edit-row-${lab.name}`}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1.2fr 1fr auto',
                          gap: '10px',
                          alignItems: 'center',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>{lab.name} ({lab.unit})</div>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                            Page {lab.page}, Line {lab.line} · Current status: {lab.status} (conf {lab.confidence.toFixed(2)})
                          </div>
                        </div>
                        <input
                          type="text"
                          className="input"
                          aria-label={`Edit ${lab.name}`}
                          value={editValues[lab.id] ?? lab.value}
                          onChange={(e) =>
                            setEditValues((prev) => ({ ...prev, [lab.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleSaveLabValue(lab.id)}
                        >
                          {isBusy ? 'Extracting and verifying' : 'Save & Re-verify'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card">
                <h3 style={{ marginTop: 0, fontSize: 'var(--text-md)' }}>
                  Pre-Approved Appointment Nudge Template (No Free Text)
                </h3>
                <select
                  className="select"
                  aria-label="Pre-approved appointment template"
                  value={templateKey}
                  onChange={(e) => setTemplateKey(e.target.value)}
                >
                  {bundle.preapprovedTemplates.map((tpl) => (
                    <option key={tpl.key} value={tpl.key}>
                      {tpl.label} ({tpl.channel})
                    </option>
                  ))}
                </select>
                {selectedTemplate && (
                  <div
                    style={{
                      marginTop: '10px',
                      padding: '10px',
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      fontSize: 'var(--text-xs)',
                    }}
                  >
                    <strong>Template preview:</strong>{' '}
                    {selectedTemplate.body.replace('{{application_id}}', app.id)}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div style={{ display: 'grid', gap: '16px' }}>
              <div className="card">
                <h3 style={{ marginTop: 0, fontSize: 'var(--text-md)' }}>Select Release Action</h3>
                <div style={{ display: 'grid', gap: '10px' }}>
                  <label style={{ display: 'flex', gap: '8px', alignItems: 'center', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="release-action"
                      checked={actionType === 'medical_requirement_triage'}
                      onChange={() => setActionType('medical_requirement_triage')}
                    />
                    <span>
                      <strong>Confirm Medical Requirement Triage</strong> (Queues to Nightly Policy Admin Batch)
                    </span>
                  </label>
                  <label style={{ display: 'flex', gap: '8px', alignItems: 'center', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="release-action"
                      checked={actionType === 'preapproved_nudge'}
                      onChange={() => setActionType('preapproved_nudge')}
                    />
                    <span>
                      <strong>Release Pre-Approved Clinic Nudge</strong> (Queues to Approved SMS/WhatsApp Gateway)
                    </span>
                  </label>
                </div>

                {isWaiverNotApproved && (
                  <div className="inline-alert inline-alert-warning" style={{ marginTop: '12px', marginBottom: 0 }}>
                    Waiver item cannot be released while reinsurer status is "{app.reinsurer_status}" (must be "Approved").
                  </div>
                )}

                {!bundle.allGateChecksPassed && (
                  <div className="inline-alert inline-alert-warning" style={{ marginTop: '12px', marginBottom: 0 }}>
                    All five gate checks must pass on the current revision before releasing. Return to Step 1 or Step 2 to resolve flagged items.
                  </div>
                )}

                <div style={{ display: 'flex', gap: '10px', marginTop: '16px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!canRelease}
                    onClick={() => setShowConfirmRelease(true)}
                  >
                    Release to Batch Queue
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={isBusy}
                    onClick={() => setShowReferDialog(true)}
                  >
                    Refer to Reinsurer
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
            Step {step} of 3 · All 5 checks passed: {bundle.allGateChecksPassed ? 'Yes' : 'No'}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {step > 1 && (
              <button type="button" className="btn btn-sm" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>
                Previous Step
              </button>
            )}
            {step < 3 && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep((s) => (s + 1) as 2 | 3)}>
                Next Step
              </button>
            )}
          </div>
        </div>
      </div>

      {showConfirmRelease && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm Release">
          <div className="modal-dialog">
            <h3 style={{ marginTop: 0 }}>Confirm Human-Approved Queue Release</h3>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
              This queues the action for the nightly Policy Admin batch or the approved messaging vendor. A human underwriter remains accountable for this record.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button type="button" className="btn" onClick={() => setShowConfirmRelease(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isBusy}
                onClick={handleConfirmRelease}
              >
                {isBusy ? 'Extracting and verifying' : 'Confirm Release'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showReferDialog && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Refer to Reinsurer">
          <div className="modal-dialog">
            <h3 style={{ marginTop: 0 }}>Refer to Reinsurer</h3>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
              Provide a clinical or underwriting referral reason (minimum 10 characters).
            </p>
            <textarea
              className="textarea"
              rows={3}
              value={referReason}
              onChange={(e) => setReferReason(e.target.value)}
              placeholder="Reason for reinsurer referral..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button type="button" className="btn" onClick={() => setShowReferDialog(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={isBusy || referReason.trim().length < 10}
                onClick={handleRefer}
              >
                Submit Referral
              </button>
            </div>
          </div>
        </div>
      )}

      {showOverride && (
        <OverrideDialog
          applicationId={app.id}
          revision={app.revision}
          onClose={() => setShowOverride(false)}
        />
      )}
    </div>
  );
}
