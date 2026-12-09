import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/AppShell';
import { lazyPage, RouteErrorBoundary } from './components/RouteErrorBoundary';
import { ToastProvider } from './components/Toast';
import { Button } from './components/ui/button';
import { api, ApiRequestError } from './lib/api';
import { Login } from './pages/Login';
import { OverviewPage } from './pages/overview/OverviewPage';
import { HeaderStatus, useTopology } from './pages/overview/topology';

// xterm doubles the bundle; only the Minecraft tab needs it.
const MinecraftPage = lazyPage(() => import('./pages/minecraft/MinecraftPage'), 'MinecraftPage');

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
        <p>{me.error.message}. Перевір, чи працює панель на сервері.</p>
        <Button className="self-start" onClick={() => void me.refetch()}>
          Спробувати ще раз
        </Button>
      </main>
    );
  }
  return children;
}

/** The header status line comes from the topology, so it shows on every tab. */
function Shell() {
  const topology = useTopology();
  return (
    <AppShell status={topology.data && <HeaderStatus topology={topology.data} />}>
      <Outlet />
    </AppShell>
  );
}

/** Filled in by the Containers and Logs tasks. */
function Placeholder({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-6 px-4 py-5 md:px-[26px] md:py-[22px]">
      <h1 className="font-display text-[22px] font-bold">{title}</h1>
    </div>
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
        <Route path="containers" element={<Placeholder title="Контейнери" />} />
        <Route path="logs/:containerId?" element={<Placeholder title="Журнали" />} />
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
