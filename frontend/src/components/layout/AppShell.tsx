import { useState, type ReactNode } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Database,
  Menu,
  PlaySquare,
  Plus,
  Search,
  Server,
  X,
} from "lucide-react";
import { useReadiness } from "@/api/hooks";
import { QuantaLogo } from "@/components/brand/QuantaLogo";
import { CommandPalette } from "@/components/common/CommandPalette";
import { TelemetryDialogTrigger } from "@/components/common/TelemetryDialogTrigger";
import { UploadDatasetModal } from "@/components/datasets/UploadDatasetModal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { label: "Datasets", to: "/datasets", icon: Database },
  { label: "Analysis jobs", to: "/jobs", icon: PlaySquare },
  { label: "System & limits", to: "/system", icon: Server },
];

export function AppShell({ children }: { children?: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const readiness = useReadiness();

  const isReady = readiness.data?.status === "ready";
  const isChecking = readiness.isLoading;

  const renderNavContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col justify-between">
      <div className="space-y-4">
        <div
          className={cn(
            "flex h-14 items-center border-b border-[var(--border-hairline)] px-4",
            isCollapsed ? "justify-center px-2" : "justify-between",
          )}
        >
          <NavLink to="/datasets" className="focus:outline-none">
            <QuantaLogo collapsed={isCollapsed} />
          </NavLink>
          {!isCollapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-tag)] text-[var(--text-muted)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>

        <div className={cn("px-3", isCollapsed && "px-2")}>
          <Button
            variant="secondary"
            onClick={() => {
              setMobileOpen(false);
              setUploadOpen(true);
            }}
            className={cn(
              "w-full justify-center border-[var(--border-strong)] bg-[var(--bg-surface)] font-medium",
              isCollapsed && "px-0",
            )}
            title="New dataset"
          >
            <Plus className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} />
            {!isCollapsed && <span>New dataset</span>}
          </Button>
        </div>

        <nav aria-label="Primary navigation" className={cn("space-y-0.5 px-3", isCollapsed && "px-2")}>
          {!isCollapsed && (
            <div className="px-2 pb-1.5 pt-2 text-[12px] font-medium text-[var(--text-muted)]">
              Workspace
            </div>
          )}
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              title={isCollapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  "flex h-9 items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 text-[14px] font-medium transition-colors duration-[var(--duration-fast)]",
                  isCollapsed && "justify-center px-0",
                  isActive
                    ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)]",
                )
              }
            >
              <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-[var(--border-hairline)] p-3 space-y-2">
        {isCollapsed ? (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="hidden lg:flex mx-auto h-8 w-8 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Expand sidebar"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
          </button>
        ) : (
          <NavLink
            to="/system"
            className="flex items-center justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[12px] hover:bg-[var(--bg-raised)]"
          >
            <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  isChecking
                    ? "bg-[var(--q-slate-400)]"
                    : isReady
                      ? "bg-[var(--q-green-600)]"
                      : "bg-[var(--q-red-600)]",
                )}
                aria-hidden="true"
              />
              <span>
                {isChecking ? "Checking API" : isReady ? "API ready" : "API unreachable"}
              </span>
            </span>
            <Activity className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
          </NavLink>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex">
      {/* Desktop rail */}
      <aside
        className={cn(
          "hidden lg:block shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[width] duration-[var(--duration-medium)] ease-[var(--ease-quanta)] sticky top-0 h-screen",
          collapsed ? "w-16" : "w-60",
        )}
      >
        {renderNavContent(collapsed)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#0f172a]/30"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded-[var(--radius-tag)] p-1 text-[var(--text-muted)] hover:bg-[var(--bg-raised)]"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-raised)]"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex h-9 w-full max-w-md items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[13px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                <span className="truncate">Search datasets</span>
              </span>
              <kbd className="hidden sm:inline-flex items-center rounded-[var(--radius-tag)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <TelemetryDialogTrigger />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children ?? <Outlet />}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenUpload={() => setUploadOpen(true)}
      />
      <UploadDatasetModal open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}
