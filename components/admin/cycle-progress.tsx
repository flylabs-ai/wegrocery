import Link from "next/link";
import { Check } from "lucide-react";
import { adminHref } from "@/lib/admin/nav";
import type { CycleView } from "@/lib/admin/cycle-views";
import { completionText as s } from "@/lib/i18n/cycle-completion";
import { cn } from "@/lib/utils";

// Where a closed cycle stands, in the order the steps are done: orders closed,
// accounts (card cycles, admins only), pickups, completed. Each open step
// links to the view where it is done.
export function CycleProgress({
  cycleId,
  accounts,
  collected,
  members,
  completed,
}: {
  cycleId: string;
  /** Whether the accounts are settled; null = not a step here. */
  accounts: boolean | null;
  collected: number;
  members: number;
  completed: boolean;
}) {
  const steps: { label: string; done: boolean; view: CycleView }[] = [
    { label: s.steps.orders, done: true, view: "ordini" },
    ...(accounts === null ? [] : [{ label: s.steps.accounts, done: accounts, view: "conti" as const }]),
    ...(members > 0 ? [{ label: `${s.steps.pickups} ${collected}/${members}`, done: collected >= members, view: "ritiri" as const }] : []),
    { label: s.completed, done: completed, view: "panoramica" },
  ];
  return (
    <ol aria-label={s.steps.label} className="mb-3 flex flex-wrap gap-x-1.5 gap-y-1">
      {steps.map((step) => (
        <li key={step.view}>
          <Link
            href={adminHref("ciclo", step.view, { cycle: cycleId })}
            className={cn(
              "inline-flex min-h-(--control-h) items-center gap-1.5 rounded-full border px-3 text-label font-semibold tabular-nums hover:underline",
              step.done ? "border-accent/20 bg-accent-bg text-accent-text" : "border-border bg-card text-secondary-foreground",
            )}
          >
            {step.done ? <Check aria-hidden className="size-3.5" strokeWidth={3} /> : <span aria-hidden className="size-2 rounded-full border border-current" />}
            {step.label}
            <span className="sr-only">: {step.done ? s.steps.done : s.steps.todo}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
