import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { apiFetch, type ConfigStatus, type Role, type SafeUser } from '../api/client';
import { formatIST } from '../utils/time';
import { useThemePreference } from '../utils/theme';
import { DeskAssistantWidget } from './DeskAssistantWidget';

interface NavTab {
  path: string;
  label: string;
  roles: readonly Role[];
}

export const ROLE_TABS: readonly NavTab[] = [
  { path: '/triage-board', label: 'Triage Board', roles: ['underwriter', 'ops', 'cuo', 'admin'] },
  { path: '/action-queue', label: 'Action Queue', roles: ['underwriter', 'ops', 'admin'] },
  { path: '/audit-ledger', label: 'Audit Ledger', roles: ['cuo', 'admin'] },
  { path: '/cost-lens', label: 'Cost Lens', roles: ['cuo', 'admin'] },
  { path: '/rule-lab', label: 'Rule Lab', roles: ['admin'] },
  { path: '/health-desk', label: 'Health Desk', roles: ['admin'] },
];

export function Layout({ user }: { user: SafeUser }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { resolved, toggle } = useThemePreference();

  const statusQuery = useQuery({
    queryKey: ['config-status'],
    queryFn: () => apiFetch<ConfigStatus>('/api/config/status'),
    refetchInterval: 15_000,
  });

  const visibleTabs = ROLE_TABS.filter((tab) => tab.roles.includes(user.role));

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      queryClient.setQueryData(['auth-me'], null);
      queryClient.removeQueries({
        predicate: (q) => q.queryKey[0] !== 'auth-me' && q.queryKey[0] !== 'config-status',
      });
      navigate('/login', { replace: true });
    }
  }

  const status = statusQuery.data;
  const dpiaApproved = status?.dpiaStatus === 'approved';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="topbar-brand-mark">Crestview Life</span>
          <span className="topbar-brand-sub">Underwriting Desk</span>
        </div>

        <nav className="topbar-nav" aria-label="Primary navigation">
          {visibleTabs.map((tab) => (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-user">
          <div className="user-meta">
            <div className="user-name">{user.name}</div>
            <div className="user-meta-line">
              <span className="user-role">{user.role}</span>
              {' · '}
              {user.channel_hub}
              {' · '}
              <span>{formatIST(status?.serverTimeIso ?? new Date())}</span>
            </div>
          </div>
          <button
            type="button"
            className="theme-toggle"
            onClick={toggle}
            aria-label={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {resolved === 'dark' ? 'Light' : 'Dark'}
          </button>
          <button type="button" className="btn btn-sm" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </header>

      <div className="status-strip">
        <div className="status-strip-left">
          <span className="status-item">
            <span className="status-dot status-dot-info" aria-hidden="true" />
            {status?.providerMode ?? 'Offline demo'}
          </span>
          <span className="status-item">
            <span
              className={`status-dot ${dpiaApproved ? 'status-dot-success' : 'status-dot-warning'}`}
              aria-hidden="true"
            />
            {status?.dpiaBadge ?? 'DPIA pending'}
          </span>
          <span className="status-item">
            <span
              className={`status-dot ${dpiaApproved ? 'status-dot-success' : 'status-dot-warning'}`}
              aria-hidden="true"
            />
            AI Gateway: <strong>{status?.gatewayStatusLabel ?? 'Blocked until DPIA approved'}</strong>
          </span>
          {status?.primaryModel && (
            <span className="status-item">
              <span className="status-dot status-dot-info" aria-hidden="true" />
              Primary: {status.primaryModel} · Fallback: {status.fallbackModel ?? 'gemini-3.5-flash'}
            </span>
          )}
        </div>
        <div className="status-strip-right">DPDP Act 2023 · Assistive Triage Only</div>
      </div>

      {status?.outageSimulated && (
        <div className="outage-banner" role="alert">
          <span>Fallback to manual PDF queue — Endpoint outage simulation is active</span>
          <span className="badge badge-error">Unavailable</span>
        </div>
      )}

      <main className="main-content">
        <Outlet />
      </main>

      <DeskAssistantWidget user={user} />
    </div>
  );
}
