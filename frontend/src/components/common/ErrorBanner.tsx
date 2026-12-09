import { AlertCircle, Check, Copy } from "lucide-react";
import { useState } from "react";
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
  title = "Request failed",
  onRetry,
  className,
}: ErrorBannerProps) {
  const [copied, setCopied] = useState(false);

  const apiErr = error instanceof DataLintApiError ? error : null;
  const message =
    apiErr?.message ||
    (error instanceof Error ? error.message : "An unexpected error occurred.");

  const copyRequestId = async () => {
    if (!apiErr?.requestId) return;
    await navigator.clipboard?.writeText(apiErr.requestId).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      role="alert"
      className={cn(
        "rounded-[var(--radius-card)] border border-[#fecaca] bg-[var(--status-critical-bg)] px-4 py-3 text-[13px]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-critical)]"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[var(--text-primary)]">{title}</span>
              {apiErr?.code && (
                <code className="rounded-[var(--radius-tag)] border border-[#fecaca] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[var(--status-critical)]">
                  {apiErr.code}
                </code>
              )}
            </div>
            <p className="text-[var(--text-secondary)]">{message}</p>
            {apiErr?.requestId && (
              <div className="flex items-center gap-2 pt-0.5 text-[12px] text-[var(--text-muted)]">
                <span>Request ID:</span>
                <code className="font-mono text-[var(--text-secondary)]">
                  {apiErr.requestId}
                </code>
                <button
                  type="button"
                  onClick={copyRequestId}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-tag)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-white cursor-pointer"
                  aria-label="Copy request ID"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--status-success)]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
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
