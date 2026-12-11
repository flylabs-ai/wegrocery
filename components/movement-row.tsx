import Link from "next/link";
import { MovementIcon } from "@/components/movement-icon";
import { t } from "@/lib/i18n";
import { formatMoney, formatSignedMoney } from "@/lib/i18n/format";
import { memberMovementView } from "@/lib/member-movement";
import { movementKind, movementText, type LedgerMovement } from "@/lib/movement-label";
import { formatDate, formatDateShort } from "@/lib/utils";

type Entry = LedgerMovement & {
  note: string | null;
  entryDate: Date | string;
  correctedAt?: Date | string | null;
  cycleTitle?: string | null;
  cyclePaymentMode?: string | null;
};

/** "8 ott" this year, "8 ott 2025" before: the year only when it is not obvious. */
function movementDay(date: Date | string): string {
  const d = new Date(date);
  return d.getFullYear() === new Date().getFullYear() ? formatDateShort(d) : formatDate(d);
}

// One ledger movement, the same on Home (a link to Storico → Movimenti) and
// in Storico (a button that opens its detail): icon, label, day, signed amount.
export function MovementRow({
  entry,
  href,
  onSelect,
  selected = false,
  inset = false,
}: {
  entry: Entry;
  href?: string;
  onSelect?: () => void;
  /** From lg in Storico: the movement shown beside the list. */
  selected?: boolean;
  /** Inside a card: side padding. */
  inset?: boolean;
}) {
  // Card flows read with the member's sign (a refund is +, a payment is -).
  const view = memberMovementView(entry);
  const incoming = view.amount >= 0;
  // An accounting row (cost of a card cycle) is tinted and unsigned: it moves
  // no money, so it is not part of what leaves or enters the pocket.
  const className = `flex w-full items-center justify-between gap-3 border-b border-border py-3 text-left last:border-none ${
    inset ? "px-4" : ""
  } ${selected ? "bg-primary-bg" : view.accounting ? "bg-tint/[0.05] hover:bg-tint/[0.08]" : "hover:bg-tint/[0.02]"}`;
  const body = (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-3">
        <MovementIcon kind={movementKind(entry)} incoming={incoming} neutral={view.accounting} />
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-medium text-foreground">{movementText(entry, t.history)}</span>
          <span className="mt-0.5 block tabular-nums text-label text-muted-foreground">
            {view.accounting && `${t.history.accountingTag} · `}
            {entry.cycleTitle && `${entry.cycleTitle} · `}
            {movementDay(entry.entryDate)}
            {entry.correctedAt && ` · ${t.ledger.correctedOn(formatDate(entry.correctedAt))}`}
          </span>
        </span>
      </span>
      <span
        className={`shrink-0 whitespace-nowrap text-[14px] font-bold tabular-nums ${
          view.accounting ? "text-secondary-foreground" : incoming ? "text-accent-text" : "text-destructive"
        }`}
      >
        {view.accounting ? (view.amount < 0 ? formatSignedMoney(view.amount) : formatMoney(view.amount)) : formatSignedMoney(view.amount)}
      </span>
    </>
  );
  if (href) {
    return (
      <Link href={href} className={className}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onSelect} aria-current={selected ? "true" : undefined} className={className}>
      {body}
    </button>
  );
}
