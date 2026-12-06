import type {
  FindingSeverity,
  JobStatusLiteral,
  QualityGrade,
  ValidationStatusLiteral,
} from "@/api/types";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const SEVERITY_MAP: Record<
  FindingSeverity,
  { variant: BadgeProps["variant"]; dot: string; label: string }
> = {
  critical: { variant: "critical", dot: "bg-[#dc2626]", label: "Critical" },
  high: { variant: "high", dot: "bg-[#ea580c]", label: "High" },
  medium: { variant: "warning", dot: "bg-[#d97706]", label: "Medium" },
  low: { variant: "info", dot: "bg-[#0284c7]", label: "Low" },
  info: { variant: "neutral", dot: "bg-[#64748b]", label: "Info" },
};

export function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  const cfg = SEVERITY_MAP[severity] ?? SEVERITY_MAP.info;
  return (
    <Badge variant={cfg.variant}>
      <span className={cn("h-1.5 w-1.5 rounded-full", cfg.dot)} aria-hidden="true" />
      <span>{cfg.label}</span>
    </Badge>
  );
}

const GRADE_STYLE: Record<QualityGrade, string> = {
  A: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
  B: "border-[#bae6fd] bg-[#f0f9ff] text-[#0369a1]",
  C: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
  D: "border-[#fed7aa] bg-[#fff7ed] text-[#c2410c]",
  F: "border-[#fecaca] bg-[#fef2f2] text-[#dc2626]",
};

export function GradeBadge({
  grade,
  size = "md",
}: {
  grade: QualityGrade;
  size?: "sm" | "md" | "lg";
}) {
  const dims =
    size === "lg"
      ? "h-12 w-12 text-[22px] rounded-[var(--radius-card)]"
      : size === "sm"
        ? "h-6 w-6 text-[12px] rounded-[var(--radius-tag)]"
        : "h-8 w-8 text-[14px] rounded-[var(--radius-control)]";

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center border font-mono font-semibold tabular-nums",
        GRADE_STYLE[grade],
        dims,
      )}
      aria-label={`Quality grade ${grade}`}
    >
      {grade}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: JobStatusLiteral }) {
  const map: Record<JobStatusLiteral, { variant: BadgeProps["variant"]; label: string }> = {
    pending: { variant: "neutral", label: "Pending" },
    running: { variant: "info", label: "Running" },
    succeeded: { variant: "success", label: "Succeeded" },
    failed: { variant: "critical", label: "Failed" },
  };
  const cfg = map[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function ValidationStatusBadge({ status }: { status: ValidationStatusLiteral }) {
  const map: Record<
    ValidationStatusLiteral,
    { variant: BadgeProps["variant"]; label: string }
  > = {
    valid: { variant: "success", label: "Valid preview" },
    warning: { variant: "warning", label: "Warning" },
    invalid: { variant: "critical", label: "Invalid" },
  };
  const cfg = map[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function FormatBadge({ format }: { format: string }) {
  return (
    <span className="inline-flex items-center rounded-[var(--radius-tag)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-1.5 py-0.5 font-mono text-[11px] font-medium uppercase text-[var(--text-secondary)]">
      {format}
    </span>
  );
}
