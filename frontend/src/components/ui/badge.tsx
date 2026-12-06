import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-[var(--radius-tag)] border px-2 py-0.5 text-[12px] leading-4 font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral:
          "border-[var(--border-hairline)] bg-[var(--bg-raised)] text-[var(--text-secondary)]",
        accent:
          "border-[#bfdbfe] bg-[var(--accent-subtle)] text-[var(--accent-primary)]",
        success:
          "border-[#bbf7d0] bg-[var(--status-success-bg)] text-[var(--status-success)]",
        info:
          "border-[#bae6fd] bg-[var(--status-info-bg)] text-[var(--status-info)]",
        warning:
          "border-[#fde68a] bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
        high:
          "border-[#fed7aa] bg-[var(--status-high-bg)] text-[var(--status-high)]",
        critical:
          "border-[#fecaca] bg-[var(--status-critical-bg)] text-[var(--status-critical)]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
