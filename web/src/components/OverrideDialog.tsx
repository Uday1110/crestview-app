import { useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../api/client';
import { useFocusTrap } from '../utils/useFocusTrap';

interface OverrideCodeResponse {
  id: string;
  code: string;
  applicationId: string;
  revision: number;
  contentDigest: string;
  expiresAt: string;
  ttlSeconds: number;
}

export function OverrideDialog({
  applicationId,
  revision,
  onClose,
}: {
  applicationId: string;
  revision: number;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<OverrideCodeResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [copied, setCopied] = useState(false);
  const dialogRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    if (!generated) return;
    const interval = window.setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(generated.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
    }, 500);
    return () => window.clearInterval(interval);
  }, [generated]);

  // Invalidate visibly if revision changed while dialog is open
  const invalidatedByRevision = generated !== null && generated.revision !== revision;
  const expired = generated !== null && (secondsLeft <= 0 || invalidatedByRevision);

  async function handleGenerate() {
    setError(null);
    setCopied(false);
    setLoading(true);
    try {
      const data = await apiFetch<OverrideCodeResponse>(
        `/api/applications/${applicationId}/override-code`,
        { method: 'POST' },
      );
      setGenerated(data);
      setSecondsLeft(data.ttlSeconds);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to generate override code');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!generated || expired) return;
    try {
      await navigator.clipboard.writeText(generated.code);
      setCopied(true);
    } catch {
      setCopied(true);
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Underwriter Override Dialog">
      <div className="modal-dialog" ref={dialogRef}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <h3 style={{ margin: 0 }}>Underwriter Override &amp; Audit Token</h3>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: '12px' }}>
          Borderline cases cannot be auto-cleared. Generate a time-bound Underwriter Override &amp; Audit Token for this application.
        </p>

        {error && <div className="inline-alert inline-alert-error">{error}</div>}

        {!generated ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleGenerate}
            disabled={loading}
          >
            {loading ? 'Extracting and verifying...' : 'Generate audit code'}
          </button>
        ) : (
          <div className="card" style={{ background: 'var(--bg-subtle)', marginTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <code className="override-code">{generated.code}</code>
              {expired ? (
                <span className="badge badge-error">
                  {invalidatedByRevision ? 'Invalidated by revision change' : 'Code expired'}
                </span>
              ) : (
                <span className="badge badge-warning">Expires in {mm}:{ss}</span>
              )}
            </div>

            <div className="detail-line">
              Bound to {generated.applicationId} · Revision {generated.revision} · Digest {generated.contentDigest.slice(0, 12)}…
            </div>

            <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleCopy}
                disabled={expired}
              >
                {copied ? 'Copied' : 'Copy code'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleGenerate}
                disabled={loading}
              >
                Regenerate
              </button>
            </div>
          </div>
        )}

        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: '12px', marginBottom: 0 }}>
          Any edit to extracted values or new PDF arrival invalidates this code.
        </p>
      </div>
    </div>
  );
}
