import { useEffect, useMemo, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowUpDown, BarChart3, Play, Search } from "lucide-react";
import { isNotReadyConflict } from "@/api/hooks";
import type {
  ColumnProfileResponse,
  DatasetColumnResponse,
  DatasetProfileResponse,
  DatasetVersionResponse,
  FindingResponse,
} from "@/api/types";
import { SeverityBadge } from "@/components/common/DomainBadges";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  cn,
  formatDurationMs,
  formatNumber,
  formatPercent,
} from "@/lib/utils";

interface ProfileTabProps {
  datasetId: string;
  version: DatasetVersionResponse | null;
  isLatestVersion: boolean;
  profile: DatasetProfileResponse | undefined;
  profileLoading: boolean;
  profileError: unknown;
  findings: FindingResponse[];
  initialColumn: string | null;
  onRunProfile: () => void;
  isRunningProfile: boolean;
  runProfileError?: unknown;
  onOpenFindingsForColumn: (columnName: string) => void;
}

interface UnifiedColumnRow {
  ordinal_position: number;
  name: string;
  physical_type: string;
  logical_type: string;
  nullable: boolean | null;
  profiled?: ColumnProfileResponse["metrics"];
  findingCount: number;
}

function summarizeColumn(row: UnifiedColumnRow): string {
  const m = row.profiled;
  if (!m) return "Not profiled";
  if (m.numeric.min !== null && m.numeric.max !== null) {
    return `${formatNumber(m.numeric.min, 2)} – ${formatNumber(m.numeric.max, 2)}`;
  }
  if (m.temporal.min && m.temporal.max) {
    return `${m.temporal.min.slice(0, 10)} – ${m.temporal.max.slice(0, 10)}`;
  }
  if (m.string_length.mean !== null) {
    return `avg ${m.string_length.mean.toFixed(1)} chars`;
  }
  return m.top_values[0] ? `top: ${m.top_values[0].value}` : "—";
}

export default function ProfileTab({
  version,
  isLatestVersion,
  profile,
  profileLoading,
  profileError,
  findings,
  initialColumn,
  onRunProfile,
  isRunningProfile,
  runProfileError,
  onOpenFindingsForColumn,
}: ProfileTabProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedColumnName, setSelectedColumnName] = useState<string | null>(
    initialColumn,
  );

  const profileMap = useMemo(() => {
    const map = new Map<string, ColumnProfileResponse>();
    for (const col of profile?.columns ?? []) {
      map.set(col.name, col);
    }
    return map;
  }, [profile?.columns]);

  const findingsByCol = useMemo(() => {
    const map = new Map<string, FindingResponse[]>();
    for (const f of findings) {
      if (!f.column_name) continue;
      const list = map.get(f.column_name) ?? [];
      list.push(f);
      map.set(f.column_name, list);
    }
    return map;
  }, [findings]);

  const rows: UnifiedColumnRow[] = useMemo(() => {
    const schemaCols: DatasetColumnResponse[] = version?.columns ?? [];
    if (schemaCols.length > 0) {
      return schemaCols.map((col) => {
        const profiled = profileMap.get(col.name)?.metrics;
        return {
          ordinal_position: col.ordinal_position,
          name: col.name,
          physical_type: col.physical_type,
          logical_type: col.logical_type,
          nullable: col.nullable,
          profiled,
          findingCount: findingsByCol.get(col.name)?.length ?? 0,
        };
      });
    }
    return (profile?.columns ?? []).map((col) => ({
      ordinal_position: col.ordinal_position,
      name: col.name,
      physical_type: col.metrics.physical_type,
      logical_type: col.metrics.physical_type.toLowerCase(),
      nullable: null,
      profiled: col.metrics,
      findingCount: findingsByCol.get(col.name)?.length ?? 0,
    }));
  }, [version?.columns, profile?.columns, profileMap, findingsByCol]);

  useEffect(() => {
    if (initialColumn && rows.some((r) => r.name === initialColumn)) {
      setSelectedColumnName(initialColumn);
      return;
    }
    if (!selectedColumnName && rows.length > 0) {
      setSelectedColumnName(rows[0].name);
    }
  }, [initialColumn, rows, selectedColumnName]);

  const logicalTypes = useMemo(() => {
    const set = new Set(rows.map((r) => r.logical_type));
    return ["all", ...Array.from(set)];
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (typeFilter !== "all" && r.logical_type !== typeFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.physical_type.toLowerCase().includes(q)
      );
    });
  }, [rows, search, typeFilter]);

  const columns = useMemo<ColumnDef<UnifiedColumnRow>[]>(
    () => [
      {
        accessorKey: "ordinal_position",
        header: "#",
        cell: (info) => (
          <span className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
            {info.getValue<number>()}
          </span>
        ),
      },
      {
        accessorKey: "name",
        header: "Column",
        cell: ({ row }) => (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-medium text-[var(--text-primary)]">
              {row.original.name}
            </span>
            {row.original.findingCount > 0 && (
              <Badge variant="warning" className="px-1.5 py-0 text-[11px]">
                {row.original.findingCount}
              </Badge>
            )}
          </div>
        ),
      },
      {
        accessorKey: "physical_type",
        header: "Type",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <code className="rounded-[var(--radius-tag)] bg-[var(--bg-raised)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
              {row.original.physical_type}
            </code>
          </div>
        ),
      },
      {
        id: "null_rate",
        accessorFn: (row) => row.profiled?.null_rate ?? -1,
        header: "Null %",
        cell: ({ row }) => {
          const rate = row.original.profiled?.null_rate;
          if (rate === undefined) {
            return <span className="text-[12px] text-[var(--text-muted)]">—</span>;
          }
          const pct = Math.min(100, Math.max(0, rate * 100));
          return (
            <div className="flex items-center justify-end gap-2">
              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--bg-raised)]">
                <div
                  className={cn(
                    "h-full rounded-full",
                    pct >= 50
                      ? "bg-[var(--status-critical)]"
                      : pct >= 10
                        ? "bg-[var(--status-warning)]"
                        : "bg-[var(--accent-data)]",
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-12 text-right font-mono text-[12px] tabular-nums">
                {formatPercent(rate)}
              </span>
            </div>
          );
        },
      },
      {
        id: "distinct_rate",
        accessorFn: (row) => row.profiled?.distinct_rate ?? -1,
        header: "Distinct %",
        cell: ({ row }) => {
          const rate = row.original.profiled?.distinct_rate;
          if (rate === undefined) {
            return <span className="text-[12px] text-[var(--text-muted)]">—</span>;
          }
          return (
            <span className="block text-right font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
              {formatPercent(rate)}
            </span>
          );
        },
      },
      {
        id: "summary",
        header: "Range / Summary",
        cell: ({ row }) => (
          <span className="block max-w-[170px] truncate font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
            {summarizeColumn(row.original)}
          </span>
        ),
      },
    ],
    [],
  );

  const table = useReactTable({
    data: filteredRows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const selectedRow =
    rows.find((r) => r.name === selectedColumnName) ?? rows[0] ?? null;
  const selectedFindings = selectedRow
    ? findingsByCol.get(selectedRow.name) ?? []
    : [];

  const notProfiledYet = isNotReadyConflict(profileError);

  return (
    <div className="space-y-4">
      {/* Status / Run Profile Strip */}
      {notProfiledYet && (
        <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[#bae6fd] bg-[var(--accent-subtle)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-[13px] text-[var(--text-primary)]">
            <span className="font-medium">Schema ingested, profile not computed yet.</span>{" "}
            <span className="text-[var(--text-secondary)]">
              Run Polars profiling to compute null rates, distinct counts, numeric distributions, and top values.
            </span>
          </div>
          {isLatestVersion && (
            <Button size="sm" onClick={onRunProfile} disabled={isRunningProfile}>
              <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{isRunningProfile ? "Profiling..." : "Run profile"}</span>
            </Button>
          )}
        </div>
      )}

      {Boolean(runProfileError) && (
        <ErrorBanner error={runProfileError} title="Profile run failed" />
      )}

      {Boolean(profileError) && !notProfiledYet && (
        <ErrorBanner error={profileError} title="Failed to load profile" />
      )}

      {profile && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Sample size:{" "}
              <strong className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                {formatNumber(profile.sample_size)}
              </strong>{" "}
              ({profile.sampled})
            </span>
            <span>
              Profiled in{" "}
              <strong className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                {formatDurationMs(profile.duration_ms)}
              </strong>
            </span>
          </div>
          {isLatestVersion && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRunProfile}
              disabled={isRunningProfile}
            >
              {isRunningProfile ? "Re-profiling..." : "Re-run profile"}
            </Button>
          )}
        </div>
      )}

      {/* Split Explorer: Column Table (left) + Sticky Column Inspector (right) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        <Card className="lg:col-span-7 xl:col-span-8 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                strokeWidth={1.5}
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search columns"
                className="h-8 pl-8 text-[12px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {logicalTypes.map((lt) => (
                <button
                  key={lt}
                  type="button"
                  onClick={() => setTypeFilter(lt)}
                  className={cn(
                    "rounded-[var(--radius-tag)] px-2 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                    typeFilter === lt
                      ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {lt === "all" ? "All types" : lt}
                </button>
              ))}
            </div>
          </div>

          {profileLoading && rows.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
              Loading columns...
            </div>
          ) : (
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <TableHead
                          key={header.id}
                          className={cn(
                            (header.id === "null_rate" ||
                              header.id === "distinct_rate") &&
                              "text-right",
                          )}
                        >
                          {canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                              <ArrowUpDown className="h-3 w-3 text-[var(--text-muted)]" />
                            </button>
                          ) : (
                            flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )
                          )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => {
                  const isSelected = selectedRow?.name === row.original.name;
                  return (
                    <TableRow
                      key={row.id}
                      data-selected={isSelected}
                      onClick={() => setSelectedColumnName(row.original.name)}
                      className="cursor-pointer"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>

        {/* Sticky Column Inspector */}
        <Card className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20">
          {selectedRow ? (
            <>
              <CardHeader className="py-3.5">
                <div className="min-w-0">
                  <div className="text-[12px] text-[var(--text-muted)]">
                    Column #{selectedRow.ordinal_position}
                  </div>
                  <CardTitle className="truncate text-[16px]">
                    {selectedRow.name}
                  </CardTitle>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="neutral">{selectedRow.logical_type}</Badge>
                  <code className="rounded-[var(--radius-tag)] bg-[var(--bg-raised)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                    {selectedRow.physical_type}
                  </code>
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {selectedRow.profiled ? (
                  <>
                    {/* Completeness & Distinct summary */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                        <div className="text-[12px] text-[var(--text-muted)]">
                          Non-null
                        </div>
                        <div className="mt-1 font-mono text-[18px] font-medium tabular-nums">
                          {formatPercent(1 - selectedRow.profiled.null_rate)}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatNumber(selectedRow.profiled.null_count)} nulls
                        </div>
                      </div>
                      <div className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                        <div className="text-[12px] text-[var(--text-muted)]">
                          Distinct
                        </div>
                        <div className="mt-1 font-mono text-[18px] font-medium tabular-nums">
                          {formatNumber(selectedRow.profiled.distinct_count)}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatPercent(selectedRow.profiled.distinct_rate)} unique
                        </div>
                      </div>
                    </div>

                    {/* Numeric / Temporal / String Metrics */}
                    {selectedRow.profiled.numeric.min !== null && (
                      <div className="space-y-2">
                        <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                          Numeric distribution
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] p-3 text-[12px]">
                          {[
                            ["Min", selectedRow.profiled.numeric.min],
                            ["Median", selectedRow.profiled.numeric.median],
                            ["Max", selectedRow.profiled.numeric.max],
                            ["Mean", selectedRow.profiled.numeric.mean],
                            ["Std dev", selectedRow.profiled.numeric.std],
                            ["Sum", selectedRow.profiled.numeric.sum],
                          ].map(([label, val]) => (
                            <div key={String(label)}>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {label}
                              </div>
                              <div className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                                {formatNumber(val as number | null, 2)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(selectedRow.profiled.temporal.min ||
                      selectedRow.profiled.temporal.max) && (
                      <div className="space-y-1.5">
                        <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                          Temporal span
                        </div>
                        <div className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] p-3 font-mono text-[12px] space-y-1">
                          <div className="flex justify-between">
                            <span className="text-[var(--text-muted)]">Earliest</span>
                            <span>{selectedRow.profiled.temporal.min ?? "—"}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-[var(--text-muted)]">Latest</span>
                            <span>{selectedRow.profiled.temporal.max ?? "—"}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedRow.profiled.string_length.mean !== null && (
                      <div className="space-y-1.5">
                        <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                          String length
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] p-3 font-mono text-[12px] tabular-nums">
                          <div>
                            <div className="text-[11px] text-[var(--text-muted)]">Min</div>
                            <div>{selectedRow.profiled.string_length.min ?? "—"}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[var(--text-muted)]">Mean</div>
                            <div>
                              {selectedRow.profiled.string_length.mean?.toFixed(1) ?? "—"}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-[var(--text-muted)]">Max</div>
                            <div>{selectedRow.profiled.string_length.max ?? "—"}</div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Top Values Histogram */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-[var(--text-secondary)]">
                          Top values
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {selectedRow.profiled.top_values.length} shown
                        </span>
                      </div>
                      {selectedRow.profiled.top_values.length === 0 ? (
                        <p className="text-[12px] text-[var(--text-muted)]">
                          No top values recorded.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {selectedRow.profiled.top_values.map((tv) => {
                            const widthPct = Math.max(
                              3,
                              Math.min(100, tv.frequency * 100),
                            );
                            return (
                              <div key={tv.value} className="space-y-1 text-[12px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className="truncate font-mono text-[var(--text-primary)]"
                                    title={tv.value}
                                  >
                                    {tv.value || "<empty>"}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                                    {formatNumber(tv.count)} ({formatPercent(tv.frequency)})
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-raised)]">
                                  <div
                                    className="h-full rounded-full bg-[var(--accent-data)]"
                                    style={{ width: `${widthPct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center py-8 text-center text-[13px] text-[var(--text-muted)]">
                    <BarChart3 className="mb-2 h-5 w-5" strokeWidth={1.5} />
                    Run profiling to inspect value distributions and column statistics.
                  </div>
                )}

                {/* Linked Findings */}
                {selectedFindings.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                        Column findings ({selectedFindings.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenFindingsForColumn(selectedRow.name)}
                        className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        View in Findings
                      </button>
                    </div>
                    <div className="space-y-2">
                      {selectedFindings.map((f) => (
                        <div
                          key={f.finding_id}
                          className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-[12px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <SeverityBadge severity={f.severity} />
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              {f.kind}
                            </span>
                          </div>
                          <p className="mt-1.5 text-[var(--text-secondary)]">
                            {f.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </>
          ) : (
            <CardContent className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              Select a column to inspect its distribution.
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}
