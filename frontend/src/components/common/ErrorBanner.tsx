import { AlertCircle } from "lucide-react";
import { DataLintApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ErrorBannerProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorBanner({
  error,
  title = "Something went wrong",
  onRetry,
  className,
}: ErrorBannerProps) {
  const apiErr = error instanceof DataLintApiError ? error : null;
  const message =
    apiErr?.message ||
    (error instanceof Error ? error.message : "An unexpected error occurred.");

  return (
    <div
      role="alert"
      className={cn(
        "rounded-[var(--radius-control)] border border-[var(--border-hairline)] border-l-[3px] border-l-[var(--status-critical)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[13px] shadow-[var(--shadow-xs)]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-critical)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <div className="font-medium text-[var(--text-primary)]">{title}</div>
            <p className="text-[var(--text-secondary)]">{message}</p>
          </div>
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}
