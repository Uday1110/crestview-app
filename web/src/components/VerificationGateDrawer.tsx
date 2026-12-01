import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, type SafeUser } from '../api/client';
import { useFocusTrap } from '../utils/useFocusTrap';
import type { ApplicationBundle } from './CaseDrawer';
import { OverrideDialog } from './OverrideDialog';

const STEPS = [
  { n: 1, label: 'Verify Evidence' },
  { n: 2, label: 'Refine / Nudge' },
  { n: 3, label: 'Release' },
] as const;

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
  const panelRef = useFocusTrap<HTMLDivElement>();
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

  // Every block on release is a compliance decision, so it is stated as text.
  const releaseBlockReason = (() => {
    if (isBusy) return 'Extraction and verification is still running.';
    if (isStale) return 'Gate checks are stale for this revision. Re-verify before releasing.';
    if (!bundle.allGateChecksPassed) return 'All five gate checks must pass on the current revision.';
    if (isWaiverNotApproved) return `Reinsurer status is "${app.reinsurer_status}" (must be "Approved").`;
    if (app.stage === 'Released to Policy Queue') return 'This application has already been released.';
    if (app.stage === 'Deferred / Referred') return 'This application is deferred or referred.';
    return null;
  })();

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
      <div className="drawer-panel drawer-panel-wide" ref={panelRef}>
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm btn-quiet" onClick={onBack}>
                ← Case Drawer
              </button>
              <span className="eyebrow">Gate</span>
            </div>
            <h2 className="drawer-title" style={{ marginTop: '6px' }}>
              Verification &amp; Action Gate
            </h2>
            <div className="drawer-subline">
              {app.id} · Rev {app.revision} · {app.stage}
              <br />
              {app.masked_name} · {app.channel} · ₹{app.sum_assured_lakh} Lakhs · Reinsurer: {app.reinsurer_status}
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="drawer-body">
          <div className="locked-note" style={{ marginBottom: '20px' }}>
            Assistive use only. A qualified human underwriter makes every policy decision.
          </div>

          <div className="stepper" role="group" aria-label="Verification gate steps">
            {STEPS.map((s, idx) => (
              <div key={s.n} style={{ display: 'contents' }}>
                {idx > 0 && <span className="step-line" aria-hidden="true" />}
                <button
                  type="button"
                  className={`step-pill ${step === s.n ? 'active' : ''}`}
                  aria-label={`${s.n}. ${s.label}`}
                  aria-current={step === s.n ? 'step' : undefined}
                  onClick={() => setStep(s.n)}
                >
                  <span className="step-num">{s.n}</span>
                  <span className="step-label">{s.label}</span>
                </button>
              </div>
            ))}
          </div>

          {isBusy && (
            <div className="inline-alert inline-alert-info" role="status">
              {busyMessage}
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
              <div style={{ marginTop: '10px' }}>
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
                <div className="section-head">
                  <span className="section-index">01</span>
                  <h3 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
                    Source Diagnostic PDF (Synthetic)
                  </h3>
                  <span className="section-rule" />
                  {lastExtractionMeta?.model && (
                    <span className={`badge ${lastExtractionMeta.fallbackUsed ? 'badge-warning' : 'badge-info'}`}>
                      {lastExtractionMeta.model}
                      {lastExtractionMeta.fallbackUsed ? ' (Fallback)' : ''}
                    </span>
                  )}
                  <span className="badge badge-mono">Extraction Pass {passCount} of 3</span>
                </div>

                {bundle.pdfFixture ? (
                  <div className="pdf-viewer" aria-label="Synthetic diagnostic PDF text">
                    <div className="pdf-title">{bundle.pdfFixture.syntheticLabel}</div>
                    {bundle.pdfFixture.pages.map((page) => (
                      <div key={page.pageNumber}>
                        <div className="pdf-page-label">Page {page.pageNumber}</div>
                        {page.lines.map((line) => {
                          const isCited = citedLines.has(`${page.pageNumber}:${line.lineNumber}`);
                          return (
                            <div
                              key={line.lineNumber}
                              className={`pdf-line ${isCited ? 'pdf-line-cited' : ''}`}
                            >
                              <span className="pdf-line-num">L{line.lineNumber}</span>
                              <span>{line.text}</span>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    {app.triage_tag === 'Waiver Candidate' && app.reinsurer_status === 'Approved'
                      ? 'Medical tests waived by reinsurer approval — no diagnostic lab PDF required.'
                      : app.triage_tag === 'Waiver Candidate'
                        ? 'Waiver Candidate — no diagnostic lab PDF required yet. Use Refer to Reinsurer in Step 3 to request reinsurer waiver approval.'
                        : 'Awaiting diagnostic lab PDF from clinic. Use Step 2/3 to release a Pre-Approved Clinic Nudge if needed.'}
                  </div>
                )}

                <div className="action-row" style={{ marginTop: '16px' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleRunExtraction}
                    disabled={isBusy || !bundle.pdfFixture}
                  >
                    {isBusy ? 'Extracting and verifying' : 'Run Extraction Pass'}
                  </button>
                  {!bundle.pdfFixture && (
                    <span className="disabled-reason">No diagnostic lab PDF received yet</span>
                  )}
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
                <div className="section-head">
                  <span className="section-index">02</span>
                  <h3 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
                    Extracted Lab Values &amp; Citations
                  </h3>
                  <span className="section-rule" />
                </div>

                {bundle.labValues.length === 0 ? (
                  <div className="empty-state" style={{ marginBottom: '24px' }}>
                    No lab values extracted yet.
                  </div>
                ) : (
                  <div className="data-list" style={{ marginBottom: '28px' }}>
                    {bundle.labValues.map((lab) => {
                      const flagged =
                        lab.status !== 'verified' || lab.confidence < 0.98 || lab.scan_quality !== 'good';
                      return (
                        <div key={lab.id}>
                          <div className="check-row">
                            <span>
                              <span className="lab-name">{lab.name}</span>{' '}
                              <span className="lab-value">
                                {lab.value} {lab.unit}
                              </span>
                              <span className="cite-tag">P{lab.page}-L{lab.line}</span>
                            </span>
                            <span className={`badge ${flagged ? 'badge-warning' : 'badge-success'}`}>
                              {flagged ? 'Unverified — Manual Check Required' : 'Verified'}
                            </span>
                          </div>
                          <div className="detail-line">
                            Citation: Page {lab.page}, Line {lab.line} · Confidence: {lab.confidence.toFixed(2)} · Scan: {lab.scan_quality}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="section-head">
                  <span className="section-index">03</span>
                  <h3 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
                    Five Gate Checks (Rev {app.revision})
                  </h3>
                  <span className="section-rule" />
                </div>
                <div className="data-list">
                  {bundle.gateChecks.map((chk) => (
                    <div key={chk.id}>
                      <div className="check-row">
                        <span className="check-label">{chk.check_key.replace(/_/g, ' ')}</span>
                        <span className={`badge ${chk.passed ? 'badge-success' : 'badge-error'}`}>
                          {chk.passed ? 'Pass' : 'Fail'}
                        </span>
                      </div>
                      <div className="detail-line">{chk.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div style={{ display: 'grid', gap: '32px' }}>
              <section>
                <div className="section-head">
                  <span className="section-index">01</span>
                  <h3 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
                    Correct Flagged Lab Values Against Source PDF
                  </h3>
                  <span className="section-rule" />
                </div>
                {bundle.labValues.length === 0 ? (
                  <div className="empty-state">No extracted lab values to edit.</div>
                ) : (
                  <div>
                    {bundle.labValues.map((lab) => (
                      <div
                        key={lab.id}
                        data-testid={`lab-edit-row-${lab.name}`}
                        className="lab-edit-row"
                      >
                        <div>
                          <div className="lab-name">
                            {lab.name} ({lab.unit})
                            <span className="cite-tag">P{lab.page}-L{lab.line}</span>
                          </div>
                          <div className="detail-line">
                            Page {lab.page}, Line {lab.line} · Current status: {lab.status} (conf {lab.confidence.toFixed(2)})
                          </div>
                        </div>
                        <div>
                          <label htmlFor={`lab-input-${lab.id}`} className="field-label">
                            Measured value
                          </label>
                          <input
                            id={`lab-input-${lab.id}`}
                            type="text"
                            className="input mono"
                            aria-label={`Edit ${lab.name}`}
                            value={editValues[lab.id] ?? lab.value}
                            onChange={(e) =>
                              setEditValues((prev) => ({ ...prev, [lab.id]: e.target.value }))
                            }
                          />
                        </div>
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
              </section>

              <section>
                <div className="section-head">
                  <span className="section-index">02</span>
                  <h3 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
                    Pre-Approved Appointment Nudge Template (No Free Text)
                  </h3>
                  <span className="section-rule" />
                </div>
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
                  <div className="template-preview">
                    <strong>Template preview:</strong>{' '}
                    {selectedTemplate.body.replace('{{application_id}}', app.id)}
                  </div>
                )}
              </section>
            </div>
          )}

          {step === 3 && (
            <section>
              <div className="section-head">
                <span className="section-index">01</span>
                <h3 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
                  Select Release Action
                </h3>
                <span className="section-rule" />
              </div>

              <div>
                <label className="radio-option">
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
                <label className="radio-option">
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
                <div className="inline-alert inline-alert-warning" style={{ marginTop: '20px', marginBottom: 0 }}>
                  Waiver item cannot be released while reinsurer status is "{app.reinsurer_status}" (must be "Approved").
                </div>
              )}

              {!bundle.allGateChecksPassed && (
                <div className="inline-alert inline-alert-warning" style={{ marginTop: '20px', marginBottom: 0 }}>
                  All five gate checks must pass on the current revision before releasing. Return to Step 1 or Step 2 to resolve flagged items.
                </div>
              )}

              <div className="action-row" style={{ marginTop: '24px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canRelease}
                  onClick={() => setShowConfirmRelease(true)}
                >
                  Release to Batch Queue
                </button>
                {!canRelease && releaseBlockReason && (
                  <span className="disabled-reason">{releaseBlockReason}</span>
                )}
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={isBusy}
                  onClick={() => setShowReferDialog(true)}
                >
                  Refer to Reinsurer
                </button>
              </div>
            </section>
          )}
        </div>

        <div className="drawer-footer">
          <div className="detail-line" style={{ marginTop: 0 }}>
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
        <ConfirmReleaseDialog
          busy={isBusy}
          onCancel={() => setShowConfirmRelease(false)}
          onConfirm={handleConfirmRelease}
        />
      )}

      {showReferDialog && (
        <ReferDialog
          busy={isBusy}
          reason={referReason}
          onReasonChange={setReferReason}
          onCancel={() => setShowReferDialog(false)}
          onSubmit={handleRefer}
        />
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

function ConfirmReleaseDialog({
  busy,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useFocusTrap<HTMLDivElement>();

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm Release">
      <div className="modal-dialog" ref={dialogRef}>
        <h3 style={{ marginTop: 0 }}>Confirm Human-Approved Queue Release</h3>
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
          This queues the action for the nightly Policy Admin batch or the approved messaging vendor. A human underwriter remains accountable for this record.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? 'Extracting and verifying' : 'Confirm Release'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ReferDialog({
  busy,
  reason,
  onReasonChange,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  reason: string;
  onReasonChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const tooShort = reason.trim().length < 10;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Refer to Reinsurer">
      <div className="modal-dialog" ref={dialogRef}>
        <h3 style={{ marginTop: 0 }}>Refer to Reinsurer</h3>
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
          Provide a clinical or underwriting referral reason (minimum 10 characters).
        </p>
        <label htmlFor="refer-reason" className="field-label">
          Referral reason
        </label>
        <textarea
          id="refer-reason"
          className="textarea"
          rows={3}
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="Reason for reinsurer referral..."
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px', marginTop: '20px', flexWrap: 'wrap' }}>
          {tooShort && (
            <span className="disabled-reason">Minimum 10 characters required.</span>
          )}
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy || tooShort}
            onClick={onSubmit}
          >
            Submit Referral
          </button>
        </div>
      </div>
    </div>
  );
}
