import Link from "next/link";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import type { StaleOpenCycle } from "@/lib/db/queries";

// Cycles open long after their orders closed (getStaleOpenCycles): no refund
// or settlement goes out until an admin closes them.
export function StaleCyclesNotice({ cycles }: { cycles: StaleOpenCycle[] }) {
  return (
    <div className="rounded-xl border border-accent/40 bg-accent-bg p-4">
      <p className="text-[13px] font-bold text-foreground">{t.admin.treasury.staleCyclesTitle(cycles.length)}</p>
      <p className="mt-1 text-[12px] text-foreground">{t.admin.treasury.staleCyclesHint}</p>
      <ul className="mt-2 space-y-0.5 text-[12px] tabular-nums text-secondary-foreground">
        {cycles.map((c) => (
          <li key={c.cycleId}>{t.admin.treasury.staleCycleLine(c.title, formatMoney(c.collected))}</li>
        ))}
      </ul>
      <Link href="/admin?tab=ciclo" className="mt-3 inline-block text-[13px] font-semibold text-primary-text">
        {t.admin.treasury.staleCyclesOpen}
      </Link>
    </div>
  );
}
