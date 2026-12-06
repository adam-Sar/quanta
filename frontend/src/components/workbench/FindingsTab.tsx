import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Play, Search } from "lucide-react";
import { useDatasetFindings, useDatasetMutations } from "@/api/hooks";
import type { FindingKind, FindingResponse, FindingSeverity } from "@/api/types";
import { SeverityBadge } from "@/components/common/DomainBadges";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, formatNumber } from "@/lib/utils";

interface FindingsTabProps {
  datasetId: string;
  versionId?: string;
  activeProfileId?: string;
  isLatestVersion: boolean;
  profileReady: boolean;
  initialColumnFilter: string | null;
  initialFindingId: string | null;
  onInspectColumn: (columnName: string) => void;
}

const SEVERITIES: Array<"all" | FindingSeverity> = [
  "all",
  "critical",
  "high",
  "medium",
  "low",
  "info",
];

const KINDS: Array<"all" | FindingKind> = [
  "all",
  "missingness",
  "duplicates",
  "invalid_values",
  "outlier",
  "cardinality",
];

export default function FindingsTab({
  datasetId,
  versionId,
  activeProfileId,
  isLatestVersion,
  profileReady,
  initialColumnFilter,
  initialFindingId,
  onInspectColumn,
}: FindingsTabProps) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"all" | FindingSeverity>("all");
  const [kindFilter, setKindFilter] = useState<"all" | FindingKind>("all");
  const [columnFilter, setColumnFilter] = useState<string>(initialColumnFilter ?? "all");
  const [selectedFinding, setSelectedFinding] = useState<FindingResponse | null>(null);

  const findingsQuery = useDatasetFindings(datasetId, page, versionId);
  const { runDetections } = useDatasetMutations(datasetId);

  const items = useMemo(() => {
    const raw = findingsQuery.data?.items ?? [];
    if (!activeProfileId) return raw;
    return raw.filter((f) => f.profile_id === activeProfileId);
  }, [findingsQuery.data?.items, activeProfileId]);

  useEffect(() => {
    if (initialColumnFilter) {
      setColumnFilter(initialColumnFilter);
    }
  }, [initialColumnFilter]);

  useEffect(() => {
    if (initialFindingId && items.length > 0) {
      const match = items.find((f) => f.finding_id === initialFindingId);
      if (match) setSelectedFinding(match);
    }
  }, [initialFindingId, items]);

  const columnOptions = useMemo(() => {
    const names = new Set<string>();
    for (const f of items) {
      if (f.column_name) names.add(f.column_name);
    }
    return ["all", ...Array.from(names).sort()];
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((f) => {
      if (severityFilter !== "all" && f.severity !== severityFilter) return false;
      if (kindFilter !== "all" && f.kind !== kindFilter) return false;
      if (columnFilter !== "all" && f.column_name !== columnFilter) return false;
      if (!q) return true;
      return (
        f.description.toLowerCase().includes(q) ||
        (f.column_name?.toLowerCase().includes(q) ?? false) ||
        f.metric.toLowerCase().includes(q)
      );
    });
  }, [items, search, severityFilter, kindFilter, columnFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.5}
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter findings"
              className="h-9 pl-8"
            />
          </div>

          <div className="w-36">
            <Select
              value={severityFilter}
              onValueChange={(v) => setSeverityFilter(v as "all" | FindingSeverity)}
            >
              <SelectTrigger aria-label="Filter by severity">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SEVERITIES.map((sev) => (
                  <SelectItem key={sev} value={sev}>
                    {sev === "all" ? "All severities" : sev}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-40">
            <Select
              value={kindFilter}
              onValueChange={(v) => setKindFilter(v as "all" | FindingKind)}
            >
              <SelectTrigger aria-label="Filter by detector">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k === "all" ? "All detectors" : k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-44">
            <Select value={columnFilter} onValueChange={setColumnFilter}>
              <SelectTrigger aria-label="Filter by column">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {columnOptions.map((col) => (
                  <SelectItem key={col} value={col}>
                    {col === "all" ? "All columns" : col}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {isLatestVersion && (
          <Button
            onClick={() => runDetections.mutate()}
            disabled={!profileReady || runDetections.isPending}
            title={
              !profileReady
                ? "Run profiling first before executing detectors"
                : "Run deterministic detectors on latest profile"
            }
          >
            <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>
              {runDetections.isPending ? "Detecting..." : "Run detectors"}
            </span>
          </Button>
        )}
      </div>

      {runDetections.isError && (
        <ErrorBanner error={runDetections.error} title="Detection run failed" />
      )}
      {findingsQuery.isError && (
        <ErrorBanner
          error={findingsQuery.error}
          title="Could not load findings"
          onRetry={() => void findingsQuery.refetch()}
        />
      )}

      {items.length === 0 && !findingsQuery.isLoading ? (
        <EmptyState
          icon={AlertTriangle}
          title={
            profileReady
              ? "No detection findings recorded"
              : "Profile required before detection"
          }
          description={
            profileReady
              ? "Run Quanta's five deterministic detectors (missingness, duplicates, invalid values, outliers, cardinality) against the latest profile."
              : "Detectors evaluate persisted column metrics. Run profiling on the Data & Profile tab first."
          }
          actionLabel={profileReady && isLatestVersion ? "Run detectors" : undefined}
          onAction={profileReady && isLatestVersion ? () => runDetections.mutate() : undefined}
          actionDisabled={runDetections.isPending}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          <Card
            className={cn(
              "overflow-hidden",
              selectedFinding ? "lg:col-span-8" : "lg:col-span-12",
            )}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Severity</TableHead>
                  <TableHead>Detector</TableHead>
                  <TableHead>Column</TableHead>
                  <TableHead>Metric</TableHead>
                  <TableHead className="text-right">Observed / Threshold</TableHead>
                  <TableHead>Summary</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((f) => (
                  <TableRow
                    key={f.finding_id}
                    data-selected={selectedFinding?.finding_id === f.finding_id}
                    onClick={() => setSelectedFinding(f)}
                    className="cursor-pointer"
                  >
                    <TableCell>
                      <SeverityBadge severity={f.severity} />
                    </TableCell>
                    <TableCell>
                      <Badge variant="neutral">{f.kind}</Badge>
                    </TableCell>
                    <TableCell>
                      {f.column_name ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectColumn(f.column_name!);
                          }}
                          className="font-mono text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          {f.column_name}
                        </button>
                      ) : (
                        <span className="text-[12px] text-[var(--text-muted)]">
                          Table-level
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-[12px] text-[var(--text-secondary)]">
                      {f.metric}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums whitespace-nowrap">
                      <span className="font-medium text-[var(--text-primary)]">
                        {formatNumber(f.value, 3)}
                      </span>{" "}
                      <span className="text-[var(--text-muted)]">
                        / {formatNumber(f.threshold, 3)}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-md truncate text-[13px] text-[var(--text-secondary)]">
                      {f.description}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {findingsQuery.data && findingsQuery.data.pagination.total_pages > 1 && (
              <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-4 py-3 text-[12px] text-[var(--text-secondary)]">
                <span className="tabular-nums">
                  Page {findingsQuery.data.pagination.page} of{" "}
                  {findingsQuery.data.pagination.total_pages}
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
                    disabled={page >= findingsQuery.data.pagination.total_pages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {selectedFinding && (
            <Card className="lg:col-span-4 lg:sticky lg:top-20">
              <CardHeader className="py-3.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <SeverityBadge severity={selectedFinding.severity} />
                    <Badge variant="neutral">{selectedFinding.kind}</Badge>
                  </div>
                  <CardTitle className="pt-1">
                    {selectedFinding.column_name ?? "Dataset-level finding"}
                  </CardTitle>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedFinding(null)}
                >
                  Close
                </Button>
              </CardHeader>
              <CardContent className="space-y-4 text-[13px]">
                <p className="text-[var(--text-primary)]">
                  {selectedFinding.description}
                </p>

                <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">Observed</div>
                    <div className="font-mono text-[15px] font-medium tabular-nums">
                      {formatNumber(selectedFinding.value, 4)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">Threshold</div>
                    <div className="font-mono text-[15px] font-medium tabular-nums">
                      {formatNumber(selectedFinding.threshold, 4)}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    Evidence payload
                  </div>
                  <pre className="max-h-60 overflow-auto rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] text-[var(--text-secondary)]">
                    {JSON.stringify(selectedFinding.details, null, 2)}
                  </pre>
                </div>

                <div className="text-[11px] font-mono text-[var(--text-muted)] break-all">
                  Finding ID: {selectedFinding.finding_id}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
