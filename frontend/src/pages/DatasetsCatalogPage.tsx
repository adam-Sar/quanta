import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Database, Plus, Search } from "lucide-react";
import { useDatasets } from "@/api/hooks";
import { FormatBadge } from "@/components/common/DomainBadges";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { UploadDatasetModal } from "@/components/datasets/UploadDatasetModal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, formatBytes, formatNumber, formatRelativeTime } from "@/lib/utils";

type FormatFilter = "all" | "csv" | "parquet";

export default function DatasetsCatalogPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("all");
  const [uploadOpen, setUploadOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useDatasets(page, 50);

  const items = useMemo(() => {
    const raw = data?.items ?? [];
    const q = search.trim().toLowerCase();
    return raw.filter((ds) => {
      if (formatFilter !== "all" && ds.current_version?.format !== formatFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ds.name.toLowerCase().includes(q) ||
        (ds.description?.toLowerCase().includes(q) ?? false) ||
        (ds.current_version?.original_filename.toLowerCase().includes(q) ?? false)
      );
    });
  }, [data?.items, search, formatFilter]);

  const totalCount = data?.pagination.total_items ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-medium tracking-[-0.015em] text-[var(--text-primary)] leading-[1.15]">
            Datasets
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Ingest immutable CSV and Parquet tables, inspect deterministic profiles, and validate remediation previews.
          </p>
        </div>
        <Button onClick={() => setUploadOpen(true)}>
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          <span>Upload dataset</span>
        </Button>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            strokeWidth={1.5}
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, filename, or description"
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Filter by file format"
            className="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
          >
            {(["all", "csv", "parquet"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormatFilter(fmt)}
                className={cn(
                  "rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                  formatFilter === fmt
                    ? "bg-[var(--bg-raised)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                {fmt === "all" ? "All formats" : fmt.toUpperCase()}
              </button>
            ))}
          </div>
          <span className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
            {totalCount} total
          </span>
        </div>
      </div>

      {isError && (
        <ErrorBanner
          error={error}
          title="Could not load datasets"
          onRetry={() => void refetch()}
        />
      )}

      {isLoading ? (
        <Card className="p-6">
          <div className="space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-10 rounded-[var(--radius-control)] bg-[var(--bg-raised)]"
              />
            ))}
          </div>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Database}
          title={
            totalCount === 0
              ? "No datasets ingested yet"
              : "No datasets match your filters"
          }
          description={
            totalCount === 0
              ? "Upload a UTF-8 CSV or Apache Parquet file to create the first immutable version and run Quanta's deterministic profiling pipeline."
              : "Clear or adjust your search query or format filter to see other datasets."
          }
          actionLabel={totalCount === 0 ? "Upload dataset" : "Clear filters"}
          onAction={
            totalCount === 0
              ? () => setUploadOpen(true)
              : () => {
                  setSearch("");
                  setFormatFilter("all");
                }
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dataset</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Version</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Columns</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="text-right">Workbench</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((dataset) => {
                const v = dataset.current_version;
                return (
                  <TableRow key={dataset.id}>
                    <TableCell className="max-w-md">
                      <Link
                        to={`/datasets/${dataset.id}`}
                        className="group block focus:outline-none"
                      >
                        <div className="font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)]">
                          {dataset.name}
                        </div>
                        <div className="truncate text-[12px] text-[var(--text-muted)]">
                          {dataset.description || v?.original_filename || dataset.id}
                        </div>
                      </Link>
                    </TableCell>
                    <TableCell>{v ? <FormatBadge format={v.format} /> : "—"}</TableCell>
                    <TableCell className="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                      {v ? `v${v.version_number}` : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">
                      {v ? formatNumber(v.row_count) : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">
                      {v ? formatNumber(v.column_count) : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                      {v ? formatBytes(v.size_bytes) : "—"}
                    </TableCell>
                    <TableCell className="text-[12px] text-[var(--text-secondary)] whitespace-nowrap">
                      {formatRelativeTime(dataset.updated_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        to={`/datasets/${dataset.id}`}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-tag)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-raised)]"
                      >
                        <span>Inspect</span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {data && data.pagination.total_pages > 1 && (
            <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-4 py-3 text-[12px] text-[var(--text-secondary)]">
              <span className="tabular-nums">
                Page {data.pagination.page} of {data.pagination.total_pages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= data.pagination.total_pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <UploadDatasetModal open={uploadOpen} onOpenChange={setUploadOpen} />
    </div>
  );
}
