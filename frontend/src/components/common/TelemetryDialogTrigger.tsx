import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import {
  getRecentRequestTelemetry,
  subscribeRequestTelemetry,
  type ClientRequestTelemetry,
} from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, formatDurationMs } from "@/lib/utils";

export function TelemetryDialogTrigger() {
  const [entries, setEntries] = useState<ClientRequestTelemetry[]>(() =>
    getRecentRequestTelemetry(),
  );

  useEffect(() => {
    return subscribeRequestTelemetry(() => {
      setEntries(getRecentRequestTelemetry());
    });
  }, []);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-[12px] text-[var(--text-secondary)]"
          title="Inspect client request telemetry and X-Request-ID log"
        >
          <Activity className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span className="hidden sm:inline">Requests</span>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {entries.length}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Client request telemetry</DialogTitle>
          <DialogDescription>
            Recent API calls with generated and server-reflected X-Request-ID correlation headers.
          </DialogDescription>
        </DialogHeader>
        {entries.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-[var(--text-muted)]">
            No API requests recorded in this session yet.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border-hairline)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Method</TableHead>
                  <TableHead>Path</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">Latency</TableHead>
                  <TableHead>Request ID</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={`${entry.requestId}-${entry.timestamp}`}>
                    <TableCell className="font-mono text-[12px] font-medium">
                      {entry.method}
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate font-mono text-[12px] text-[var(--text-secondary)]">
                      {entry.path}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-mono text-[12px] tabular-nums",
                        entry.status >= 400 || entry.status === 0
                          ? "text-[var(--status-critical)]"
                          : "text-[var(--status-success)]",
                      )}
                    >
                      {entry.status || "ERR"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                      {formatDurationMs(entry.durationMs)}
                    </TableCell>
                    <TableCell className="font-mono text-[11px] text-[var(--text-muted)]">
                      {entry.requestId}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
