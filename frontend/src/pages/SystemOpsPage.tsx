import { RefreshCw } from "lucide-react";
import { useLimits, useMetrics, useReadiness } from "@/api/hooks";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes, formatDurationMs, formatNumber, formatTimestamp } from "@/lib/utils";

export default function SystemOpsPage() {
  const readiness = useReadiness();
  const limits = useLimits();
  const metrics = useMetrics();

  const recent = Array.isArray(metrics.data?.recent)
    ? [...metrics.data.recent].reverse()
    : [];
  const summary = metrics.data?.summary;
  const totalRequests = summary?.total_requests ?? recent.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-medium tracking-[-0.015em] text-[var(--text-primary)] leading-[1.15]">
            System & limits
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
            Live database readiness, enforced API guardrails, and in-process request telemetry.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void readiness.refetch();
            void limits.refetch();
            void metrics.refetch();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Refresh</span>
        </Button>
      </div>

      {readiness.isError && (
        <ErrorBanner error={readiness.error} title="Readiness check failed" />
      )}

      {/* Stat row: numbers and status only */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            Database readiness
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Badge
              variant={readiness.data?.status === "ready" ? "success" : "critical"}
            >
              {readiness.data?.status === "ready" ? "Ready" : "Unavailable"}
            </Badge>
            <span className="font-mono text-[12px] text-[var(--text-secondary)]">
              {readiness.data?.checks.database ?? "—"}
            </span>
          </div>
          <div className="mt-2 text-[12px] text-[var(--text-muted)]">
            {formatTimestamp(readiness.data?.timestamp)}
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            Recorded requests
          </div>
          <div className="mt-1.5 text-[28px] font-medium leading-none tabular-nums">
            {formatNumber(totalRequests)}
          </div>
          <div className="mt-2 text-[12px] text-[var(--text-muted)]">
            Ring buffer capacity {limits.data?.metrics_buffer_capacity ?? "—"}
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            Average API latency
          </div>
          <div className="mt-1.5 text-[28px] font-medium leading-none tabular-nums">
            {formatDurationMs(summary?.average_ms)}
          </div>
          <div className="mt-2 text-[12px] text-[var(--text-muted)] tabular-nums">
            Max {formatDurationMs(summary?.max_ms)}
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-[12px] font-medium text-[var(--text-muted)]">
            Max upload size
          </div>
          <div className="mt-1.5 text-[28px] font-medium leading-none tabular-nums">
            {formatBytes(limits.data?.max_upload_size_bytes)}
          </div>
          <div className="mt-2 text-[12px] text-[var(--text-muted)] tabular-nums">
            JSON body cap {formatBytes(limits.data?.max_request_bytes)}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Enforced API limits</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-[13px]">
            {[
              [
                "Rate limit",
                limits.data
                  ? `${limits.data.rate_limit_capacity} req / ${limits.data.rate_limit_window_seconds}s`
                  : "—",
              ],
              ["Request budget", formatDurationMs(limits.data?.request_budget_ms)],
              ["Max upload size", formatBytes(limits.data?.max_upload_size_bytes)],
              ["Max request body", formatBytes(limits.data?.max_request_bytes)],
              [
                "Metrics buffer",
                limits.data ? `${limits.data.metrics_buffer_capacity} items` : "—",
              ],
            ].map(([label, val]) => (
              <div
                key={label}
                className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2 last:border-0 last:pb-0"
              >
                <span className="text-[var(--text-secondary)]">{label}</span>
                <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--text-primary)]">
                  {val}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 overflow-hidden">
          <CardHeader>
            <CardTitle>Recent backend observations</CardTitle>
            <span className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
              {recent.length} entries
            </span>
          </CardHeader>
          {recent.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
              No recent server observations returned by /metrics.
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Method</TableHead>
                    <TableHead>Path</TableHead>
                    <TableHead className="text-right">Status</TableHead>
                    <TableHead className="text-right">Duration</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recent.slice(0, 25).map((obs, idx) => (
                    <TableRow key={`${obs.request_id ?? idx}-${idx}`}>
                      <TableCell className="font-mono text-[12px]">
                        {String(obs.method ?? "—")}
                      </TableCell>
                      <TableCell className="font-mono text-[12px] text-[var(--text-secondary)]">
                        {String(obs.path ?? "—")}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">
                        {String(obs.status_code ?? "—")}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">
                        {formatDurationMs(
                          typeof obs.duration_ms === "number" ? obs.duration_ms : null,
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
