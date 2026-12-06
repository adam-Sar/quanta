import { useState } from "react";
import { ArrowUpRight, CheckCircle2, Lock, Play, ShieldCheck } from "lucide-react";
import {
  useDatasetMutations,
  useRecommendationValidations,
  useRecommendations,
} from "@/api/hooks";
import type { RecommendationResponse } from "@/api/types";
import {
  SeverityBadge,
  ValidationStatusBadge,
} from "@/components/common/DomainBadges";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorBanner } from "@/components/common/ErrorBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn, formatNumber, formatPercent, formatTimestamp } from "@/lib/utils";

interface RecommendationsTabProps {
  datasetId: string;
  detectionsReady: boolean;
  onInspectFinding: (findingId: string) => void;
}

function ValidationHistoryPanel({
  datasetId,
  recommendation,
  onValidate,
  isValidating,
}: {
  datasetId: string;
  recommendation: RecommendationResponse;
  onValidate: () => void;
  isValidating: boolean;
}) {
  const validationsQuery = useRecommendationValidations(
    datasetId,
    recommendation.recommendation_id,
  );
  const validations = validationsQuery.data?.items ?? [];
  const latestValidation = validations[0] ?? null;

  return (
    <Card className="lg:sticky lg:top-20">
      <CardHeader className="py-3.5">
        <div>
          <div className="text-[12px] text-[var(--text-muted)]">
            Task 9 dry-run engine
          </div>
          <CardTitle className="mt-0.5">{recommendation.title}</CardTitle>
        </div>
        <Badge variant="neutral">Preview only</Badge>
      </CardHeader>

      <CardContent className="space-y-4 text-[13px]">
        <p className="text-[var(--text-secondary)]">{recommendation.rationale}</p>

        {recommendation.operation && (
          <div className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[var(--text-secondary)]">
                Constrained operation
              </span>
              <code className="font-mono font-medium text-[var(--accent-primary)]">
                {recommendation.operation.kind}
              </code>
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-[var(--text-secondary)]">
              {JSON.stringify(recommendation.operation.params, null, 2)}
            </pre>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={onValidate} disabled={isValidating}>
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} />
            <span>{isValidating ? "Validating impact..." : "Validate impact"}</span>
          </Button>

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button variant="secondary" disabled className="gap-1.5">
                    <Lock className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>Apply transformation</span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Apply is intentionally disabled: recommendations are preview-only until backend Task 12 adds immutable version materialization.
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

        {validationsQuery.isLoading ? (
          <p className="text-[12px] text-[var(--text-muted)]">
            Loading validation history...
          </p>
        ) : latestValidation ? (
          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex items-center justify-between">
              <ValidationStatusBadge status={latestValidation.status} />
              <span className="text-[11px] text-[var(--text-muted)]">
                {formatTimestamp(latestValidation.created_at)}
              </span>
            </div>

            <div className="text-[13px] font-medium text-[var(--text-primary)]">
              {latestValidation.impact.summary || latestValidation.rationale}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Affected rows
                </div>
                <div className="font-mono text-[15px] font-medium tabular-nums">
                  {latestValidation.impact.affected_rows !== null
                    ? formatNumber(latestValidation.impact.affected_rows)
                    : "Schema-only"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Affected columns
                </div>
                <div className="font-mono text-[13px] font-medium">
                  {latestValidation.impact.affected_columns.join(", ") || "—"}
                </div>
              </div>
            </div>

            {latestValidation.impact.unexpected_side_effects.length > 0 ? (
              <div className="rounded-[var(--radius-control)] border border-[#fde68a] bg-[var(--status-warning-bg)] p-3 text-[12px]">
                <div className="font-medium text-[var(--status-warning)]">
                  Unexpected side effects
                </div>
                <ul className="mt-1 list-disc pl-4 text-[var(--text-secondary)] space-y-0.5">
                  {latestValidation.impact.unexpected_side_effects.map((msg, i) => (
                    <li key={i}>{msg}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--status-success)]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>0 unexpected side effects detected in dry run.</span>
              </div>
            )}
          </div>
        ) : (
          <p className="border-t border-[var(--border-hairline)] pt-4 text-[12px] text-[var(--text-muted)]">
            No validation preview executed for this recommendation yet.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default function RecommendationsTab({
  datasetId,
  detectionsReady,
  onInspectFinding,
}: RecommendationsTabProps) {
  const recsQuery = useRecommendations(datasetId);
  const { runRecommendations, validateRecommendation } =
    useDatasetMutations(datasetId);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const items = recsQuery.data?.items ?? [];
  const active =
    items.find((r) => r.recommendation_id === selectedId) ?? items[0] ?? null;

  if (recsQuery.isLoading) {
    return (
      <div className="h-64 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-[13px] text-[var(--text-muted)]">
        Loading recommendations...
      </div>
    );
  }

  if (recsQuery.isError) {
    return (
      <ErrorBanner
        error={recsQuery.error}
        title="Could not load recommendations"
      />
    );
  }

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        {runRecommendations.isError && (
          <ErrorBanner
            error={runRecommendations.error}
            title="Recommendation generation failed"
          />
        )}
        <EmptyState
          icon={ShieldCheck}
          title={
            detectionsReady
              ? "No recommendations generated yet"
              : "Findings required for recommendations"
          }
          description={
            detectionsReady
              ? "Run Quanta's deterministic rule engine to generate prioritized, preview-only remediation actions."
              : "Run detectors first on the Findings tab before generating recommendations."
          }
          actionLabel={detectionsReady ? "Generate recommendations" : undefined}
          onAction={detectionsReady ? () => runRecommendations.mutate() : undefined}
          actionDisabled={runRecommendations.isPending}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-[13px] text-[var(--text-secondary)]">
          Ordered by priority & severity. All operations are{" "}
          <strong className="font-medium text-[var(--text-primary)]">
            preview-only
          </strong>{" "}
          and never mutate the source dataset.
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => runRecommendations.mutate()}
          disabled={!detectionsReady || runRecommendations.isPending}
        >
          <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>
            {runRecommendations.isPending ? "Generating..." : "Regenerate"}
          </span>
        </Button>
      </div>

      {runRecommendations.isError && (
        <ErrorBanner
          error={runRecommendations.error}
          title="Recommendation generation failed"
        />
      )}
      {validateRecommendation.isError && (
        <ErrorBanner
          error={validateRecommendation.error}
          title="Validation preview failed"
        />
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-2.5">
          {items.map((rec) => {
            const isSelected = active?.recommendation_id === rec.recommendation_id;
            return (
              <Card
                key={rec.recommendation_id}
                onClick={() => setSelectedId(rec.recommendation_id)}
                className={cn(
                  "p-4 transition-colors cursor-pointer",
                  isSelected
                    ? "border-[#93c5fd] bg-[var(--accent-subtle)]"
                    : "hover:bg-[var(--bg-hover)]",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SeverityBadge severity={rec.severity} />
                    <Badge variant="neutral">{rec.operation?.kind ?? rec.kind}</Badge>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>Priority {rec.priority}</span>
                    <span>Conf. {formatPercent(rec.confidence, 0)}</span>
                  </div>
                </div>

                <h3 className="mt-2 text-[14px] font-medium text-[var(--text-primary)]">
                  {rec.title}
                </h3>
                <p className="mt-1 line-clamp-2 text-[13px] text-[var(--text-secondary)]">
                  {rec.rationale}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {rec.affected_columns.map((col) => (
                    <code
                      key={col}
                      className="rounded-[var(--radius-tag)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
                    >
                      {col}
                    </code>
                  ))}
                  {rec.supporting_finding_ids.slice(0, 2).map((fid) => (
                    <button
                      key={fid}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectFinding(fid);
                      }}
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      <span>Evidence</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>

        <div className="lg:col-span-5">
          {active && (
            <ValidationHistoryPanel
              datasetId={datasetId}
              recommendation={active}
              onValidate={() =>
                validateRecommendation.mutate(active.recommendation_id)
              }
              isValidating={validateRecommendation.isPending}
            />
          )}
        </div>
      </div>
    </div>
  );
}
