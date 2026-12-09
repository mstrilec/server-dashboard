import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AppShell, LogoutButton } from './components/AppShell';
import { Button } from './components/ui/button';
import { api, ApiRequestError } from './lib/api';
import { Login } from './pages/Login';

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

/** Filled in by the Overview, Minecraft, Containers and Logs tasks. */
function Placeholder({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 px-4 py-5 md:px-[26px] md:py-[22px]">
      <h1 className="font-display text-[22px] font-bold">{title}</h1>
      {children}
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
            <AppShell>
              <Outlet />
            </AppShell>
          </RequireAuth>
        }
      >
        <Route
          index
          element={
            <Placeholder title="Огляд">
              <LogoutButton variant="default" className="self-start md:hidden" />
            </Placeholder>
          }
        />
        <Route path="minecraft" element={<Placeholder title="Minecraft" />} />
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
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
