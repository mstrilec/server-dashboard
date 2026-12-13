import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/AppShell';
import { lazyPage, RouteErrorBoundary } from './components/RouteErrorBoundary';
import { ToastProvider } from './components/Toast';
import { Button } from './components/ui/button';
import { api, ApiRequestError } from './lib/api';
import { ContainersPage } from './pages/containers/ContainersPage';
import { Login } from './pages/Login';
import { OverviewPage } from './pages/overview/OverviewPage';

// xterm doubles the bundle; only the Minecraft and Logs tabs need it.
const MinecraftPage = lazyPage(() => import('./pages/minecraft/MinecraftPage'), 'MinecraftPage');
const PacksPage = lazyPage(() => import('./pages/minecraft/packs/PacksPage'), 'PacksPage');
const LogsPage = lazyPage(() => import('./pages/logs/LogsPage'), 'LogsPage');
// recharts stays out of the main bundle, as on the overview.
const HistoryPage = lazyPage(() => import('./pages/history/HistoryPage'), 'HistoryPage');

function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      await api('/api/auth/me');
      return true;
    },
    staleTime: Infinity,
    retry: false,
  });

  if (me.isPending) return null;
  if (me.isError) {
    if (me.error instanceof ApiRequestError && me.error.status === 401) {
      return <Navigate to="/login" replace state={{ from: location.pathname }} />;
    }
    return (
      <main className="mx-auto flex min-h-dvh max-w-[360px] flex-col justify-center gap-4 px-6">
        <p>{me.error.message}. Check that the panel is running on the server.</p>
        <Button className="self-start" onClick={() => void me.refetch()}>
          Try again
        </Button>
      </main>
    );
  }
  return children;
}

function Shell() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route
          path="minecraft"
          element={
            <RouteErrorBoundary>
              <Suspense>
                <MinecraftPage />
              </Suspense>
            </RouteErrorBoundary>
          }
        />
        <Route
          path="minecraft/packs"
          element={
            <RouteErrorBoundary>
              <Suspense>
                <PacksPage />
              </Suspense>
            </RouteErrorBoundary>
          }
        />
        <Route path="containers" element={<ContainersPage />} />
        <Route
          path="history"
          element={
            <RouteErrorBoundary>
              <Suspense>
                <HistoryPage />
              </Suspense>
            </RouteErrorBoundary>
          }
        />
        <Route
          path="logs/:containerId?"
          element={
            <RouteErrorBoundary>
              <Suspense>
                <LogsPage />
              </Suspense>
            </RouteErrorBoundary>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (count, err) =>
        !(err instanceof ApiRequestError && err.status > 0 && err.status < 500) && count < 2,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
