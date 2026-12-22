import type { ComponentType, ReactNode } from "react";
import { cn } from "./cn";

/**
 * One figure with its name: a neutral surface, so the number is what stands
 * out, and an interface icon (never a brand fill, which would read as a state).
 */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  className?: string;
}) {
  return (
    <div data-slot="stat-tile" className={cn("min-w-0 rounded-(--radius) border border-border bg-card p-4", className)}>
      <div className="flex items-center gap-2 text-[13px] text-secondary-foreground">
        {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
        <span className="min-w-0">{label}</span>
      </div>
      <div className="mt-1 text-[20px] leading-tight font-bold wrap-anywhere text-foreground tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-label text-muted-foreground">{hint}</div>}
    </div>
  );
}
