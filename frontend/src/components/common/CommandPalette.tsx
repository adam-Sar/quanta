import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Database, MessageSquare, PlaySquare, Plus, Search } from "lucide-react";
import { useDatasets } from "@/api/hooks";
import { FormatBadge } from "@/components/common/DomainBadges";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn, formatNumber } from "@/lib/utils";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenUpload: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenUpload,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { data } = useDatasets(1, 50);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const filteredDatasets = useMemo(() => {
    const items = data?.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 8);
    return items
      .filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          (d.description?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 8);
  }, [data?.items, query]);

  const go = (to: string) => {
    onOpenChange(false);
    setQuery("");
    navigate(to);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHeader className="sr-only">
          <DialogTitle>Quick jump</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search datasets"
            className="h-7 border-0 px-0 shadow-none focus-visible:outline-none"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-3">
          <div>
            <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
              Workspace
            </div>
            <div className="space-y-0.5">
              {[
                { label: "Datasets", icon: Database, to: "/datasets" },
                { label: "AI Chat", icon: MessageSquare, to: "/chat" },
                { label: "Analysis jobs", icon: PlaySquare, to: "/jobs" },
              ].map((item) => (
                <button
                  key={item.to}
                  type="button"
                  onClick={() => go(item.to)}
                  className="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] cursor-pointer"
                >
                  <item.icon
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.5}
                  />
                  <span>{item.label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onOpenUpload();
                }}
                className="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[13px] text-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
              >
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                <span>Upload dataset</span>
              </button>
            </div>
          </div>

          <div>
            <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
              Datasets
            </div>
            {filteredDatasets.length === 0 ? (
              <p className="px-2.5 py-2 text-[12px] text-[var(--text-muted)]">
                No matching datasets.
              </p>
            ) : (
              <div className="space-y-0.5">
                {filteredDatasets.map((dataset) => (
                  <button
                    key={dataset.id}
                    type="button"
                    onClick={() => go(`/datasets/${dataset.id}`)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[13px] hover:bg-[var(--bg-raised)] cursor-pointer",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--text-primary)]">
                        {dataset.name}
                      </div>
                      {dataset.current_version && (
                        <div className="text-[12px] text-[var(--text-muted)] tabular-nums">
                          {formatNumber(dataset.current_version.row_count)} rows ·{" "}
                          {dataset.current_version.column_count} cols
                        </div>
                      )}
                    </div>
                    {dataset.current_version && (
                      <FormatBadge format={dataset.current_version.format} />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
