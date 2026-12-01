import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ApiError, apiFetch, type SafeUser } from '../api/client';

const DEMO_ACCOUNTS = [
  { email: 'underwriter@crestviewlife.in', role: 'Underwriter', hub: 'Mumbai Hub' },
  { email: 'ops@crestviewlife.in', role: 'Operations Coordinator', hub: 'Bancassurance Desk' },
  { email: 'cuo@crestviewlife.in', role: 'Chief Underwriting Officer', hub: 'Bengaluru Hub' },
  { email: 'admin@crestviewlife.in', role: 'Admin', hub: 'Bengaluru Hub' },
] as const;

export function WelcomePage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const data = await apiFetch<{ user: SafeUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      queryClient.setQueryData(['auth-me'], data.user);
      navigate('/triage-board');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to sign in');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="welcome-split">
      <section className="welcome-left">
        <div className="welcome-eyebrow">Crestview Life Insurance (Synthetic Workspace)</div>
        <h1>Crestview Underwriting Desk</h1>
        <p className="welcome-desc">
          Medical triage, appointment acceleration, and source-verified lab extraction for life underwriting
        </p>
        <div className="welcome-dpdp">
          Access is limited to authorised Crestview staff under DPDP Act 2023 health-data controls.
        </div>
      </section>

      <section className="welcome-right">
        <div className="login-card">
          <div className="section-head">
            <span className="section-index">01</span>
            <h2 className="section-title">Sign in</h2>
            <span className="section-rule" />
          </div>

          <p style={{ marginTop: 0, marginBottom: '20px', color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
            Enter your Crestview credentials to open your role-scoped desk.
          </p>

          {error && (
            <div className="inline-alert inline-alert-error" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '18px' }}>
            <div>
              <label htmlFor="login-email" className="field-label">
                Work Email
              </label>
              <input
                id="login-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@crestviewlife.in"
                required
              />
            </div>

            <div>
              <label htmlFor="login-password" className="field-label">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Signing in...' : 'Continue'}
              </button>
            </div>
          </form>

          <p style={{ marginTop: '20px', marginBottom: 0, fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
            Your session ends after 30 minutes of inactivity.
          </p>
        </div>

        <div className="demo-accounts">
          <div className="section-head">
            <span className="section-index">02</span>
            <h2 className="section-title" style={{ fontSize: 'var(--text-md)' }}>
              Demo accounts (click to fill email only)
            </h2>
            <span className="section-rule" />
          </div>
          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.email}
              type="button"
              className="demo-account-btn"
              onClick={() => setEmail(acct.email)}
            >
              <span className="demo-account-email">{acct.email}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {acct.role} · {acct.hub}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
