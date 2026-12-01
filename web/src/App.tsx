import { QueryCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ApiError, apiFetch, type Role, type SafeUser } from './api/client';
import { Layout } from './components/Layout';
import { AssistantProvider } from './context/AssistantContext';
import { ActionQueuePage } from './pages/ActionQueuePage';
import { AuditLedgerPage } from './pages/AuditLedgerPage';
import { CostLensPage } from './pages/CostLensPage';
import { HealthDeskPage } from './pages/HealthDeskPage';
import { RuleLabPage } from './pages/RuleLabPage';
import { TriageBoardPage } from './pages/TriageBoardPage';
import { WelcomePage } from './pages/WelcomePage';

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) {
        queryClient.setQueryData(['auth-me'], null);
      }
    },
  }),
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function RoleGuard({
  user,
  allowed,
  children,
}: {
  user: SafeUser;
  allowed: readonly Role[];
  children: ReactNode;
}) {
  if (!allowed.includes(user.role)) {
    return (
      <div className="inline-alert inline-alert-error" role="alert">
        Not available for your role
      </div>
    );
  }
  return <>{children}</>;
}

function AuthenticatedApp() {
  const meQuery = useQuery<SafeUser | null>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      try {
        const res = await apiFetch<{ user: SafeUser }>('/api/auth/me');
        return res.user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          return null;
        }
        throw err;
      }
    },
  });

  if (meQuery.isLoading) {
    return <div style={{ padding: '32px' }}>Loading Crestview Underwriting Desk...</div>;
  }

  if (meQuery.isError) {
    return (
      <div className="main-content">
        <div className="inline-alert inline-alert-error" role="alert">
          {(meQuery.error as Error).message}
        </div>
      </div>
    );
  }

  const user = meQuery.data;
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<WelcomePage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Navigate to="/triage-board" replace />} />
      <Route element={<Layout user={user} />}>
        <Route path="/" element={<Navigate to="/triage-board" replace />} />
        <Route path="/triage-board" element={<TriageBoardPage user={user} />} />
        <Route
          path="/action-queue"
          element={
            <RoleGuard user={user} allowed={['underwriter', 'ops', 'admin']}>
              <ActionQueuePage />
            </RoleGuard>
          }
        />
        <Route
          path="/audit-ledger"
          element={
            <RoleGuard user={user} allowed={['cuo', 'admin']}>
              <AuditLedgerPage />
            </RoleGuard>
          }
        />
        <Route
          path="/cost-lens"
          element={
            <RoleGuard user={user} allowed={['cuo', 'admin']}>
              <CostLensPage />
            </RoleGuard>
          }
        />
        <Route
          path="/rule-lab"
          element={
            <RoleGuard user={user} allowed={['admin']}>
              <RuleLabPage />
            </RoleGuard>
          }
        />
        <Route
          path="/health-desk"
          element={
            <RoleGuard user={user} allowed={['admin']}>
              <HealthDeskPage />
            </RoleGuard>
          }
        />
        <Route
          path="*"
          element={
            <div className="inline-alert inline-alert-error" role="alert">
              Not available for your role
            </div>
          }
        />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AssistantProvider>
        <BrowserRouter>
          <AuthenticatedApp />
        </BrowserRouter>
      </AssistantProvider>
    </QueryClientProvider>
  );
}
