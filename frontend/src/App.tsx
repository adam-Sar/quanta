import { lazy, Suspense, type ReactNode } from "react";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import { DataLintApiError } from "@/api/client";
import { queryKeys, useAuth } from "@/api/hooks";
import { RouteErrorBoundary } from "@/components/common/RouteErrorBoundary";
import { AppShell } from "@/components/layout/AppShell";

const AuthPage = lazy(() => import("@/pages/AuthPage"));
const DatasetsCatalogPage = lazy(() => import("@/pages/DatasetsCatalogPage"));
const DatasetWorkbenchPage = lazy(() => import("@/pages/DatasetWorkbenchPage"));
const JobsPage = lazy(() => import("@/pages/JobsPage"));
const ChatPage = lazy(() => import("@/pages/ChatPage"));

const handleUnauthorized = (error: unknown, isAuthQuery = false) => {
  if (!isAuthQuery && error instanceof DataLintApiError && error.status === 401) {
    queryClient.setQueryData(queryKeys.authMe, null);
  }
};

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      handleUnauthorized(error, query.queryKey[0] === "auth");
    },
  }),
  mutationCache: new MutationCache({
    onError: (error) => {
      handleUnauthorized(error, false);
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

function PageLoader() {
  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-[13px] text-[var(--text-muted)]">
      Loading workspace...
    </div>
  );
}

function AuthGate({
  mode,
  children,
}: {
  mode: "protected" | "guest";
  children: ReactNode;
}) {
  const { data: user, isLoading, isError } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center px-4">
        <PageLoader />
      </div>
    );
  }

  const authenticated = Boolean(user) && !isError;
  if (mode === "protected" && !authenticated) {
    return <Navigate to="/login" replace />;
  }
  if (mode === "guest" && authenticated) {
    return <Navigate to="/datasets" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <RouteErrorBoundary>
          <Routes>
            <Route
              path="/login"
              element={
                <AuthGate mode="guest">
                  <Suspense fallback={<PageLoader />}>
                    <AuthPage />
                  </Suspense>
                </AuthGate>
              }
            />
            <Route
              element={
                <AuthGate mode="protected">
                  <AppShell />
                </AuthGate>
              }
            >
              <Route path="/" element={<Navigate to="/datasets" replace />} />
              <Route
                path="/datasets"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <DatasetsCatalogPage />
                  </Suspense>
                }
              />
              <Route
                path="/datasets/:datasetId"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <DatasetWorkbenchPage />
                  </Suspense>
                }
              />
              <Route
                path="/jobs"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <JobsPage />
                  </Suspense>
                }
              />
              <Route
                path="/chat"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <ChatPage />
                  </Suspense>
                }
              />
              <Route path="*" element={<Navigate to="/datasets" replace />} />
            </Route>
          </Routes>
        </RouteErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
