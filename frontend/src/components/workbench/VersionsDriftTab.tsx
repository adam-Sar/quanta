import { useEffect, useState } from "react";
import { GitCompare, GitCommitHorizontal } from "lucide-react";
import {
  useDatasetComparisons,
  useDatasetLineage,
  useDatasetMutations,
  useDatasetVersions,
} from "@/api/hooks";
import { FormatBadge } from "@/components/common/DomainBadges";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  cn,
  formatBytes,
  formatNumber,
  formatPercent,
  formatTimestamp,
  shortHash,
} from "@/lib/utils";

function psiSeverity(psi: number): { label: string; variant: "success" | "warning" | "critical" } {
  if (psi >= 0.2) return { label: "Significant", variant: "critical" };
  if (psi >= 0.1) return { label: "Moderate", variant: "warning" };
  return { label: "Stable", variant: "success" };
}

export default function VersionsDriftTab({ datasetId }: { datasetId: string }) {
  const versionsQuery = useDatasetVersions(datasetId);
  const lineageQuery = useDatasetLineage(datasetId);
  const comparisonsQuery = useDatasetComparisons(datasetId);
  const { createComparison } = useDatasetMutations(datasetId);

  const versions = versionsQuery.data?.items ?? [];
  const comparisons = comparisonsQuery.data?.items ?? [];

  const [baseId, setBaseId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [selectedComparisonId, setSelectedComparisonId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (versions.length >= 2 && !baseId && !targetId) {
      setTargetId(versions[0].id);
      setBaseId(versions[1].id);
    }
  }, [versions, baseId, targetId]);

  const activeComparison =
    comparisons.find((c) => c.comparison_id === selectedComparisonId) ??
    comparisons[0] ??
    null;

  const canCompare =
    Boolean(baseId) && Boolean(targetId) && baseId !== targetId;

  const handleCompare = () => {
    if (!canCompare) return;
    createComparison.mutate(
      { base_version_id: baseId, target_version_id: targetId },
      {
        onSuccess: (created) => {
          setSelectedComparisonId(created.comparison_id);
        },
      },
    );
  };

  return (
    <div className="space-y-5">
      {/* Version History & Lineage */}
      <Card className="overflow-hidden">
        <CardHeader className="py-3.5">
          <div className="flex items-center gap-2">
            <GitCommitHorizontal className="h-4 w-4 text-[var(--text-muted)]" />
            <CardTitle>Immutable versions & lineage</CardTitle>
          </div>
          <span className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
            {versions.length} versions · {lineageQuery.data?.edges.length ?? 0} edges
          </span>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>Format</TableHead>
              <TableHead>Filename</TableHead>
              <TableHead className="text-right">Rows</TableHead>
              <TableHead className="text-right">Cols</TableHead>
              <TableHead className="text-right">Size</TableHead>
              <TableHead>SHA-256</TableHead>
              <TableHead>Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono text-[12px] font-medium">
                  v{v.version_number}
                </TableCell>
                <TableCell>
                  <FormatBadge format={v.format} />
                </TableCell>
                <TableCell className="text-[13px] text-[var(--text-secondary)]">
                  {v.original_filename}
                </TableCell>
                <TableCell className="text-right font-mono text-[12px] tabular-nums">
                  {formatNumber(v.row_count)}
                </TableCell>
                <TableCell className="text-right font-mono text-[12px] tabular-nums">
                  {formatNumber(v.column_count)}
                </TableCell>
                <TableCell className="text-right font-mono text-[12px] tabular-nums">
                  {formatBytes(v.size_bytes)}
                </TableCell>
                <TableCell className="font-mono text-[12px] text-[var(--text-muted)]">
                  {shortHash(v.content_sha256)}
                </TableCell>
                <TableCell className="text-[12px] text-[var(--text-secondary)]">
                  {formatTimestamp(v.created_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* Version Drift Comparator */}
      <Card>
        <CardHeader className="py-3.5">
          <CardTitle>Compare versions for schema & distribution drift</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {versions.length < 2 ? (
            <p className="text-[13px] text-[var(--text-muted)]">
              Only one version exists for this dataset. At least two immutable versions are needed to compute schema, numeric, categorical PSI, and score drift.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-48">
                <Select value={baseId} onValueChange={setBaseId}>
                  <SelectTrigger aria-label="Base version">
                    <SelectValue placeholder="Base version" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        Base: v{v.version_number}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <span className="text-[12px] text-[var(--text-muted)]">vs</span>

              <div className="w-48">
                <Select value={targetId} onValueChange={setTargetId}>
                  <SelectTrigger aria-label="Target version">
                    <SelectValue placeholder="Target version" />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        Target: v{v.version_number}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                onClick={handleCompare}
                disabled={!canCompare || createComparison.isPending}
              >
                <GitCompare className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>
                  {createComparison.isPending ? "Comparing..." : "Run comparison"}
                </span>
              </Button>
            </div>
          )}

          {createComparison.isError && (
            <ErrorBanner
              error={createComparison.error}
              title="Comparison failed"
            />
          )}
        </CardContent>
      </Card>

      {activeComparison && (
        <div className="space-y-5">
          {/* Score Drift Strip */}
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  Score drift ({activeComparison.formula_version})
                </div>
                <div className="mt-1 flex items-baseline gap-3 font-mono text-[22px] font-medium tabular-nums">
                  <span>
                    {activeComparison.score_drift.base_score?.toFixed(2) ?? "—"} (
                    {activeComparison.score_drift.base_grade ?? "—"})
                  </span>
                  <span className="text-[var(--text-muted)]">→</span>
                  <span>
                    {activeComparison.score_drift.target_score?.toFixed(2) ?? "—"} (
                    {activeComparison.score_drift.target_grade ?? "—"})
                  </span>
                </div>
              </div>

              {activeComparison.score_drift.delta !== null && (
                <Badge
                  variant={
                    activeComparison.score_drift.delta >= 0 ? "success" : "critical"
                  }
                >
                  {activeComparison.score_drift.delta >= 0 ? "+" : ""}
                  {activeComparison.score_drift.delta.toFixed(2)} pts
                </Badge>
              )}
            </div>
          </Card>

          {/* Schema Diff */}
          <Card>
            <CardHeader className="py-3.5">
              <CardTitle>Schema diff</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-[13px]">
              <div>
                <div className="text-[12px] font-medium text-[var(--status-success)]">
                  Added ({activeComparison.schema_diff.added.length})
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeComparison.schema_diff.added.length === 0 ? (
                    <span className="text-[12px] text-[var(--text-muted)]">None</span>
                  ) : (
                    activeComparison.schema_diff.added.map((c) => (
                      <code
                        key={c}
                        className="rounded-[var(--radius-tag)] bg-[var(--status-success-bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--status-success)]"
                      >
                        +{c}
                      </code>
                    ))
                  )}
                </div>
              </div>

              <div>
                <div className="text-[12px] font-medium text-[var(--status-critical)]">
                  Removed ({activeComparison.schema_diff.removed.length})
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeComparison.schema_diff.removed.length === 0 ? (
                    <span className="text-[12px] text-[var(--text-muted)]">None</span>
                  ) : (
                    activeComparison.schema_diff.removed.map((c) => (
                      <code
                        key={c}
                        className="rounded-[var(--radius-tag)] bg-[var(--status-critical-bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--status-critical)]"
                      >
                        -{c}
                      </code>
                    ))
                  )}
                </div>
              </div>

              <div>
                <div className="text-[12px] font-medium text-[var(--status-warning)]">
                  Type changes ({activeComparison.schema_diff.type_changes.length})
                </div>
                <div className="mt-2 space-y-1">
                  {activeComparison.schema_diff.type_changes.length === 0 ? (
                    <span className="text-[12px] text-[var(--text-muted)]">None</span>
                  ) : (
                    activeComparison.schema_diff.type_changes.map((tc) => (
                      <div key={tc.name} className="font-mono text-[11px]">
                        {tc.name}: {tc.base_physical_type} → {tc.target_physical_type}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Numeric & Categorical Drift */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <CardHeader className="py-3.5">
                <CardTitle>Numeric distribution drift</CardTitle>
              </CardHeader>
              {activeComparison.distribution_drift.numeric.length === 0 ? (
                <div className="p-6 text-[13px] text-[var(--text-muted)]">
                  No numeric drift entries.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Column</TableHead>
                      <TableHead>Metric</TableHead>
                      <TableHead className="text-right">Base → Target</TableHead>
                      <TableHead className="text-right">Rel. change</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeComparison.distribution_drift.numeric.map((nd, i) => (
                      <TableRow key={`${nd.column}-${nd.metric}-${i}`}>
                        <TableCell className="font-mono text-[12px]">
                          {nd.column}
                        </TableCell>
                        <TableCell className="font-mono text-[12px] text-[var(--text-muted)]">
                          {nd.metric}
                        </TableCell>
                        <TableCell className="text-right font-mono text-[12px] tabular-nums">
                          {formatNumber(nd.base_value, 2)} →{" "}
                          {formatNumber(nd.target_value, 2)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-mono text-[12px] tabular-nums",
                            nd.relative_change !== null &&
                              Math.abs(nd.relative_change) >= 0.2
                              ? "text-[var(--status-warning)] font-medium"
                              : "text-[var(--text-secondary)]",
                          )}
                        >
                          {nd.relative_change !== null
                            ? formatPercent(nd.relative_change)
                            : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>

            <Card className="overflow-hidden">
              <CardHeader className="py-3.5">
                <CardTitle>Categorical drift (PSI)</CardTitle>
              </CardHeader>
              {activeComparison.distribution_drift.categorical.length === 0 ? (
                <div className="p-6 text-[13px] text-[var(--text-muted)]">
                  No categorical PSI entries.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Column</TableHead>
                      <TableHead className="text-right">PSI</TableHead>
                      <TableHead>Band</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeComparison.distribution_drift.categorical.map((cd) => {
                      const band = psiSeverity(cd.psi);
                      return (
                        <TableRow key={cd.column}>
                          <TableCell className="font-mono text-[12px]">
                            {cd.column}
                          </TableCell>
                          <TableCell className="text-right font-mono text-[12px] tabular-nums font-medium">
                            {cd.psi.toFixed(3)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={band.variant}>{band.label}</Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
