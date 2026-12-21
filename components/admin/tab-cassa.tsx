import { getAllMembersLedger, getAllMembersWithBalances, getRequestedRefundCount, getStaleOpenCycles } from "@/lib/db/queries";
import { Card, CardHeader } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { getPaymentSettings } from "@/lib/payments/get-settings";
import { isAboveMaxBalance } from "@/lib/payments/settings";
import { CassaInlineList, CassaSummaryCards, type BalanceFilter } from "./cassa-forms";
import { MovementForm } from "./cassa-movement-form";
import { StaleCyclesNotice } from "./stale-cycles-notice";
import { failedRefunds } from "@/lib/payments/refund-request";
import { formatMoney, formatDate } from "@/lib/i18n/format";
import { FailedRefundRetry, PendingRefundsNotice } from "./pending-refunds-notice";

type Props = {
  balanceFilter?: BalanceFilter;
  memberId?: string;
};

export async function TabCassa({ balanceFilter, memberId }: Props) {
  const [allBalances, ledgerByMember, { maxBalance }, requestedRefunds, staleCycles, rejected] = await Promise.all([
    getAllMembersWithBalances(),
    getAllMembersLedger(),
    getPaymentSettings(),
    getRequestedRefundCount(),
    getStaleOpenCycles(),
    failedRefunds(),
  ]);

  // A person who joined a family has no money of their own (it lives on the
  // family's account, named here with its people so a transfer from either
  // is easy to place). Shown apart only if something was booked to them.
  const familyNames = new Map<string, string[]>();
  for (const m of allBalances) {
    if (m.householdOf) familyNames.set(m.householdOf, [...(familyNames.get(m.householdOf) ?? []), m.fullName]);
  }
  const membersWithBalances = allBalances
    .filter((m) => !m.householdOf || Math.abs(m.balance) >= 0.005)
    .map((m) => {
      const others = familyNames.get(m.memberId);
      return others ? { ...m, fullName: `${m.fullName} + ${others.join(", ")}` } : m;
    });

  // Disabled members stay pickable, flagged: a member who left may still pay
  // off a debt or need a balance adjustment. Enabled ones come first; the query
  // already sorts by name.
  const pickable = membersWithBalances.filter((m) => !m.householdOf);
  const pickerMembers = [
    ...pickable.filter((m) => m.active),
    ...pickable.filter((m) => !m.active),
  ].map(({ memberId, fullName, email, active, balance }) => ({
    memberId, fullName, email, active, balance,
  }));

  // Aggregate only across active members so a dormant socio with €0 doesn't
  // skew the average. Negative-balance count uses the same population.
  const activeBalances = membersWithBalances.filter((m) => m.active);
  const totalBalance = activeBalances.reduce((s, m) => s + m.balance, 0);
  const inTransitTotal = activeBalances.reduce((s, m) => s + m.inTransit, 0);
  const negativeCount = activeBalances.filter((m) => m.balance < 0).length;
  // Only with a maximum set: balances above it (a Cassa top-up, or a
  // maximum lowered later).
  const aboveMaxCount =
    maxBalance === null ? null : activeBalances.filter((m) => isAboveMaxBalance(m.balance, maxBalance)).length;
  // A bookmarked "above max" filter means nothing once the maximum is gone
  // (its card is hidden, so it could not be cleared): show everyone.
  const filter = balanceFilter === "above_max" && maxBalance === null ? null : (balanceFilter ?? null);

  return (
    <div className="space-y-4">
      <CassaSummaryCards
        totalBalance={totalBalance}
        inTransitTotal={inTransitTotal}
        negativeCount={negativeCount}
        aboveMaxCount={aboveMaxCount}
        activeFilter={filter}
      />

      {rejected.map(row => (
        <Card key={row.refund_id} className="space-y-2 p-4">
          <p className="font-bold">{t.notificationsServer.refundRejectedTitle}</p>
          <p>{row.full_name} · {formatMoney(row.amount_cents / 100)} · {formatDate(row.created_at)}</p>
          {row.reason && <p>{row.reason}</p>}
          <FailedRefundRetry id={row.refund_id} />
        </Card>
      ))}
      {requestedRefunds > 0 && <PendingRefundsNotice count={requestedRefunds} />}
      {staleCycles.length > 0 && <StaleCyclesNotice cycles={staleCycles} />}

      {/* Desktop: movement forms on the left, balances and history on the right. */}
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div className="space-y-4">
          <MovementForm kind="topup" members={pickerMembers} />
          <section className="space-y-2" aria-labelledby="balance-movements-title">
            <h3 id="balance-movements-title" className="text-sm font-bold text-foreground">{t.admin.treasury.balanceMovementsTitle}</h3>
            <MovementForm kind="manual_credit" members={pickerMembers} />
            <MovementForm kind="manual_charge" members={pickerMembers} />
          </section>
        </div>

        <Card className="mb-3.5 mb-3.5">
          <CardHeader>
            <h3 className="text-[13px] font-bold text-foreground">
              {t.admin.treasury.balancesTitle(membersWithBalances.length)}
            </h3>
          </CardHeader>
          <CassaInlineList
            members={membersWithBalances}
            ledgerByMember={ledgerByMember}
            balanceFilter={filter}
            maxBalance={maxBalance}
            openMemberId={memberId}
          />
        </Card>
      </div>
    </div>
  );
}
