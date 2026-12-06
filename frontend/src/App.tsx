import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import { RouteErrorBoundary } from "@/components/common/RouteErrorBoundary";
import { AppShell } from "@/components/layout/AppShell";

const DatasetsCatalogPage = lazy(() => import("@/pages/DatasetsCatalogPage"));
const DatasetWorkbenchPage = lazy(() => import("@/pages/DatasetWorkbenchPage"));
const JobsPage = lazy(() => import("@/pages/JobsPage"));
const SystemOpsPage = lazy(() => import("@/pages/SystemOpsPage"));

const queryClient = new QueryClient({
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

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <RouteErrorBoundary>
          <Routes>
            <Route element={<AppShell />}>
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
                path="/system"
                element={
                  <Suspense fallback={<PageLoader />}>
                    <SystemOpsPage />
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
