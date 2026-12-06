import { useState } from "react";
import { ArrowUpRight, Info, Play, Sparkles } from "lucide-react";
import { useDatasetMutations, useInterpretations } from "@/api/hooks";
import type { FindingResponse } from "@/api/types";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercent, formatTimestamp, shortHash } from "@/lib/utils";

interface AIReasoningTabProps {
  datasetId: string;
  detectionsReady: boolean;
  findings: FindingResponse[];
  onInspectFinding: (findingId: string) => void;
}

export default function AIReasoningTab({
  datasetId,
  detectionsReady,
  findings,
  onInspectFinding,
}: AIReasoningTabProps) {
  const interpretationsQuery = useInterpretations(datasetId);
  const { runInterpretation } = useDatasetMutations(datasetId);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const runs = interpretationsQuery.data?.items ?? [];
  const active = runs[selectedIdx] ?? runs[0] ?? null;

  const findingLookup = new Map(findings.map((f) => [f.finding_id, f]));

  if (interpretationsQuery.isLoading) {
    return (
      <div className="h-64 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-[13px] text-[var(--text-muted)]">
        Loading AI interpretations...
      </div>
    );
  }

  if (interpretationsQuery.isError) {
    return (
      <ErrorBanner
        error={interpretationsQuery.error}
        title="Could not load AI interpretations"
      />
    );
  }

  if (!active) {
    return (
      <div className="space-y-4">
        {runInterpretation.isError && (
          <ErrorBanner
            error={runInterpretation.error}
            title="AI reasoning run failed"
          />
        )}
        <EmptyState
          icon={Sparkles}
          title={
            detectionsReady
              ? "No AI interpretation generated yet"
              : "Findings required for AI reasoning"
          }
          description={
            detectionsReady
              ? "Run the advisory reasoning layer over persisted findings to synthesize likely root causes and affected columns."
              : "AI reasoning operates strictly on structured findings rather than raw dataset rows. Run detectors first."
          }
          actionLabel={detectionsReady ? "Run AI reasoning" : undefined}
          onAction={detectionsReady ? () => runInterpretation.mutate() : undefined}
          actionDisabled={runInterpretation.isPending}
        />
      </div>
    );
  }

  const isNoop = active.provider_name.toLowerCase() === "noop";

  return (
    <div className="space-y-5">
      {runInterpretation.isError && (
        <ErrorBanner
          error={runInterpretation.error}
          title="AI reasoning run failed"
        />
      )}

      {/* Advisory boundary + provider transparency banner */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-[13px]">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            strokeWidth={1.5}
          />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[var(--text-primary)]">
                Advisory interpretation
              </span>
              <Badge variant={isNoop ? "warning" : "accent"}>
                Provider: {active.provider_name}
                {isNoop ? " (offline placeholder)" : ` · ${active.model_name}`}
              </Badge>
              <code className="rounded-[var(--radius-tag)] bg-[var(--bg-raised)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                {active.formula_version}
              </code>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Read-only reasoning grounded strictly in {active.input_finding_ids.length} deterministic findings. Cannot execute transformations directly.
            </p>
          </div>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setSelectedIdx(0);
            runInterpretation.mutate();
          }}
          disabled={!detectionsReady || runInterpretation.isPending}
        >
          <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>
            {runInterpretation.isPending ? "Generating..." : "Regenerate"}
          </span>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader className="py-3.5">
              <CardTitle>Interpretation summary</CardTitle>
              <span className="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                Overall confidence: {formatPercent(active.overall_confidence, 0)}
              </span>
            </CardHeader>
            <CardContent>
              <p className="max-w-[65ch] text-[14px] leading-relaxed text-[var(--text-primary)]">
                {active.summary}
              </p>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <div className="text-[13px] font-medium text-[var(--text-secondary)]">
              Hypotheses ({active.hypotheses.length})
            </div>
            {active.hypotheses.map((hyp, idx) => (
              <Card key={`${hyp.category}-${idx}`} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="neutral">{hyp.category}</Badge>
                  <span className="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
                    Confidence {formatPercent(hyp.confidence, 0)}
                  </span>
                </div>

                <p className="max-w-[65ch] text-[13px] leading-relaxed text-[var(--text-primary)]">
                  {hyp.summary}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
                  {hyp.affected_columns.map((col) => (
                    <code
                      key={col}
                      className="rounded-[var(--radius-tag)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
                    >
                      {col}
                    </code>
                  ))}

                  {hyp.supporting_finding_ids.map((fid) => {
                    const f = findingLookup.get(fid);
                    return (
                      <button
                        key={fid}
                        type="button"
                        onClick={() => onInspectFinding(fid)}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-tag)] border border-[#bfdbfe] bg-[var(--accent-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-primary)] hover:bg-[#dbeafe] cursor-pointer"
                      >
                        <span>
                          {f
                            ? `${f.kind}:${f.column_name ?? "table"}`
                            : `finding:${shortHash(fid, 8)}`}
                        </span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* Past runs selector */}
        <Card className="lg:col-span-4">
          <CardHeader className="py-3.5">
            <CardTitle>Interpretation runs</CardTitle>
            <span className="font-mono text-[12px] text-[var(--text-muted)]">
              {runs.length}
            </span>
          </CardHeader>
          <CardContent className="space-y-1.5 p-3">
            {runs.map((run, idx) => (
              <button
                key={run.interpretation_id}
                type="button"
                onClick={() => setSelectedIdx(idx)}
                className={`w-full rounded-[var(--radius-control)] border px-3 py-2.5 text-left text-[12px] transition-colors cursor-pointer ${
                  run.interpretation_id === active.interpretation_id
                    ? "border-[#bfdbfe] bg-[var(--accent-subtle)]"
                    : "border-transparent hover:bg-[var(--bg-raised)]"
                }`}
              >
                <div className="flex items-center justify-between font-medium text-[var(--text-primary)]">
                  <span>{run.provider_name}</span>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
                    {formatPercent(run.overall_confidence, 0)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  {formatTimestamp(run.created_at)}
                </div>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
