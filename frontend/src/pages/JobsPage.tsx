import { useState } from "react";
import { Link } from "react-router-dom";
import { Play, PlaySquare } from "lucide-react";
import { useDatasetJobs, useDatasetMutations, useDatasets } from "@/api/hooks";
import type { JobKindLiteral } from "@/api/types";
import { JobStatusBadge } from "@/components/common/DomainBadges";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorBanner } from "@/components/common/ErrorBanner";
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
import { formatDurationMs, formatTimestamp } from "@/lib/utils";

const QUICK_JOB_KINDS: Array<{ kind: JobKindLiteral; label: string }> = [
  { kind: "profile", label: "Profile dataset" },
  { kind: "detect", label: "Run detectors" },
  { kind: "score", label: "Compute quality score" },
  { kind: "recommendations", label: "Generate recommendations" },
];

export default function JobsPage() {
  const { data: datasetsData, isLoading: loadingDatasets } = useDatasets(1, 50);
  const datasets = datasetsData?.items ?? [];

  const [selectedDatasetId, setSelectedDatasetId] = useState<string>("");
  const activeDatasetId = selectedDatasetId || datasets[0]?.id || "";
  const [selectedKind, setSelectedKind] = useState<JobKindLiteral>("profile");

  const {
    data: jobsData,
    isLoading: loadingJobs,
    isError,
    error,
    refetch,
  } = useDatasetJobs(activeDatasetId);
  const { createJob } = useDatasetMutations(activeDatasetId);

  const handleDispatch = () => {
    if (!activeDatasetId) return;
    createJob.mutate({
      kind: selectedKind,
      title: QUICK_JOB_KINDS.find((k) => k.kind === selectedKind)?.label,
      parameters: {},
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-medium tracking-[-0.015em] text-[var(--text-primary)] leading-[1.15]">
            Analysis jobs
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Durable, auditable analysis runs wrapping profiling, detection, scoring, recommendations, and validation previews.
          </p>
        </div>
      </div>

      {datasets.length === 0 && !loadingDatasets ? (
        <EmptyState
          icon={PlaySquare}
          title="No datasets available"
          description="Ingest a dataset first to inspect or dispatch durable analysis jobs."
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Dispatch durable job</CardTitle>
              {activeDatasetId && (
                <Link
                  to={`/datasets/${activeDatasetId}`}
                  className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Open dataset workbench
                </Link>
              )}
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <div className="w-64">
                <Select value={activeDatasetId} onValueChange={setSelectedDatasetId}>
                  <SelectTrigger aria-label="Select dataset">
                    <SelectValue placeholder="Choose dataset" />
                  </SelectTrigger>
                  <SelectContent>
                    {datasets.map((ds) => (
                      <SelectItem key={ds.id} value={ds.id}>
                        {ds.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-56">
                <Select
                  value={selectedKind}
                  onValueChange={(v) => setSelectedKind(v as JobKindLiteral)}
                >
                  <SelectTrigger aria-label="Select job kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUICK_JOB_KINDS.map((item) => (
                      <SelectItem key={item.kind} value={item.kind}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                onClick={handleDispatch}
                disabled={!activeDatasetId || createJob.isPending}
              >
                <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{createJob.isPending ? "Running..." : "Run job"}</span>
              </Button>
            </CardContent>
          </Card>

          {createJob.isError && (
            <ErrorBanner error={createJob.error} title="Job execution failed" />
          )}

          {isError && (
            <ErrorBanner
              error={error}
              title="Could not load jobs"
              onRetry={() => void refetch()}
            />
          )}

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Job ledger</CardTitle>
              <span className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
                {jobsData?.pagination.total_items ?? 0} runs
              </span>
            </CardHeader>
            {loadingJobs ? (
              <div className="p-6 text-[13px] text-[var(--text-muted)]">Loading jobs...</div>
            ) : (jobsData?.items.length ?? 0) === 0 ? (
              <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
                No durable jobs recorded for this dataset yet.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kind</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Formula</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Result / Error</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobsData?.items.map((job) => {
                    const duration =
                      job.started_at && job.completed_at
                        ? new Date(job.completed_at).getTime() -
                          new Date(job.started_at).getTime()
                        : null;
                    const hasError = Object.keys(job.error ?? {}).length > 0;

                    return (
                      <TableRow key={job.job_id}>
                        <TableCell className="font-mono text-[12px] font-medium">
                          {job.kind}
                        </TableCell>
                        <TableCell>{job.title}</TableCell>
                        <TableCell>
                          <JobStatusBadge status={job.status} />
                        </TableCell>
                        <TableCell className="font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                          {formatDurationMs(duration)}
                        </TableCell>
                        <TableCell className="font-mono text-[12px] text-[var(--text-muted)]">
                          {job.formula_version}
                        </TableCell>
                        <TableCell className="text-[12px] text-[var(--text-secondary)] whitespace-nowrap">
                          {formatTimestamp(job.created_at)}
                        </TableCell>
                        <TableCell className="max-w-xs truncate font-mono text-[11px] text-[var(--text-secondary)]">
                          {hasError
                            ? JSON.stringify(job.error)
                            : JSON.stringify(job.result)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
