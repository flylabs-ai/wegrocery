"use client";

import { EmptyIcon } from "@/components/ui-icon";
import { CycleStatusBadge } from "@/components/cycle-status-badge";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { t } from "@/lib/i18n";
import { formatDateTime, formatNumber, formatSignedMoney } from "@/lib/i18n/format";
import { formatDate, formatEur, memberProductEmoji } from "@/lib/utils";
import type { CycleHistoryEntry, HistoryBadge } from "@/lib/cycle-history";
import { BalanceSummary } from "@/components/balance/balance-summary";
import { foldCardCorrections, memberMovementView } from "@/lib/member-movement";
import { MovementRow } from "@/components/movement-row";
import { useWide } from "@/lib/ui/use-wide";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/app-ui/sheet";
import { BankReceipt } from "@/components/ricarica/bank-receipt";
import { CopyField } from "@/components/ricarica/copy-field";
import type { OrderBankReferences } from "@/lib/payments/order-reference";
import { shouldScrollToCycle, type HistoryTab } from "@/lib/history-scroll";
import Link from "next/link";
import { MovementDetailDialog, MovementDetailPanel, type MovementDetail } from "./movement-detail";

type LedgerEntry = MovementDetail & { entryId: string; correctedAt?: string | null };

type Tab = HistoryTab;
const TABS: Tab[] = ["ordini", "movimenti"];

type HistoryItem = CycleHistoryEntry & { badge: HistoryBadge; pickedUpAt: string | null; collectedBy: string | null };

// The pickup day, "da confermare" while it is only the expected one.
function pickupDay(o: HistoryItem): string {
  const day = formatDate(o.pickupDate);
  return o.pickupTentative ? t.history.pickupToConfirm(day) : day;
}

// Under a cycle's title: when the order was collected, once an admin marked
// it (Admin → Ciclo → Ritiri), else the pickup day.
function cycleWhen(o: HistoryItem): string {
  if (!o.pickedUpAt) return pickupDay(o);
  const when = formatDateTime(o.pickedUpAt);
  return o.collectedBy ? t.history.pickedUpBy(when, o.collectedBy) : t.history.pickedUpAt(when);
}

type Props = {
  orderHistory: HistoryItem[];
  movements: LedgerEntry[];
  balance: number;
  // null when the group has the bank transfer off.
  bankRefs: OrderBankReferences | null;
};

export function StoricoTabs({ orderHistory, movements, balance, bankRefs }: Props) {
  const searchParams = useSearchParams();
  const deepLinkCycleId = searchParams.get("cycleId");

  // From lg the list and its detail sit side by side; below, a cycle and a
  // movement each open in a sheet.
  const wide = useWide();
  const [tab, setTabState] = useState<Tab>(searchParams.get("tab") === "movimenti" ? "movimenti" : "ordini");
  // The cycle shown beside the list from lg: the deep link, else the newest.
  const [picked, setPicked] = useState<string | null>(deepLinkCycleId);
  const shownCycle = orderHistory.find((o) => o.cycleId === picked) ?? orderHistory[0] ?? null;
  // The cycle open in the sheet below lg (a notification deep link opens it).
  const [sheetCycleId, setSheetCycleId] = useState<string | null>(deepLinkCycleId);
  const sheetCycle = wide ? null : (orderHistory.find((o) => o.cycleId === sheetCycleId) ?? null);
  const [selected, setSelected] = useState<LedgerEntry | null>(null);
  // Movimenti: the card flows with the member's sign; the accounting view adds
  // the costs of the card cycles and keeps the ledger's signs.
  const [accounting, setAccounting] = useState(false);
  const shownMovements = accounting
    ? foldCardCorrections(movements)
    : movements.filter((e) => !memberMovementView(e).accounting);
  // The cycle card to bring into view: the notification deep link on arrival,
  // or the cycle picked from a movement's detail.
  const [scrollTarget, setScrollTarget] = useState<string | null>(deepLinkCycleId);
  const cycleRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    if (!shouldScrollToCycle(scrollTarget, tab)) return;
    const frame = window.requestAnimationFrame(() => {
      cycleRefs.current.get(scrollTarget)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setScrollTarget(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [scrollTarget, tab]);

  // The tab is in the URL (?tab=movimenti), so a link or a reload opens it.
  function setTab(next: Tab) {
    setTabState(next);
    try {
      const url = new URL(window.location.href);
      if (next === "movimenti") url.searchParams.set("tab", next);
      else url.searchParams.delete("tab");
      window.history.replaceState(null, "", url);
    } catch {
      // The tab still switches; only the address stays as it was.
    }
  }

  function onTabKey(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  // From a movement's detail to its cycle, opened, on the Ordini tab.
  function showCycle(cycleId: string) {
    setSelected(null);
    setTab("ordini");
    setPicked(cycleId);
    setSheetCycleId(cycleId);
    setScrollTarget(cycleId);
  }

  function openCycle(cycleId: string) {
    setPicked(cycleId);
    setSheetCycleId(cycleId);
  }

  return (
    <>
      <h1 className="mb-3 text-title font-black text-foreground">{t.nav.history}</h1>
      {/* Segmented tabs */}
      <div role="tablist" aria-label={t.nav.history} className="mb-5 flex rounded-xl bg-tint/[0.07] p-1 lg:max-w-[420px]">
        {TABS.map((tabKey) => (
          <button
            key={tabKey}
            id={`tab-${tabKey}`}
            type="button"
            role="tab"
            aria-selected={tab === tabKey}
            aria-controls={`panel-${tabKey}`}
            tabIndex={tab === tabKey ? 0 : -1}
            onClick={() => setTab(tabKey)}
            onKeyDown={onTabKey}
            className={`min-h-11 flex-1 rounded-lg text-[14px] font-semibold transition-all ${
              tab === tabKey
                ? "bg-card text-foreground shadow-[0_1px_4px_rgba(45,43,41,0.10)]"
                : "bg-transparent text-secondary-foreground"
            }`}
          >
            {tabKey === "ordini" ? t.history.orders : t.history.movements}
          </button>
        ))}
      </div>

      {/* Ordini tab */}
      {tab === "ordini" && (
        <div id="panel-ordini" role="tabpanel" aria-labelledby="tab-ordini" className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
          <div className="min-w-0">
          {orderHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <EmptyIcon name="cart" />
              <h2 className="text-[16px] font-bold text-foreground">{t.history.noOrders}</h2>
              <p className="mt-1 text-[14px] text-secondary-foreground">{t.history.noOrdersHint}</p>
            </div>
          ) : (
            orderHistory.map((o) => {
              const isShown = shownCycle?.cycleId === o.cycleId;
              return (
                <div
                  key={o.cycleId}
                  ref={(el) => {
                    if (el) cycleRefs.current.set(o.cycleId, el);
                    else cycleRefs.current.delete(o.cycleId);
                  }}
                  className={`mb-3 overflow-hidden rounded-card border bg-card shadow-card ${
                    isShown ? "lg:border-primary-mid lg:bg-primary-bg" : "border-border"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => openCycle(o.cycleId)}
                    aria-haspopup={wide ? undefined : "dialog"}
                    aria-current={wide && isShown ? "true" : undefined}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-tint/[0.02]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-bold tracking-[-0.01em] text-foreground">
                        {o.title}
                      </div>
                      <div className="mt-0.5 tabular-nums text-label text-muted-foreground">
                        {[pickupDay(o), o.paymentMode === "per_order" ? t.history.channelCard : t.history.channelWallet]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                      {/* Not charged yet: what the order costs, muted and unsigned
                          until the close moves the balance. */}
                      <span
                        className={`whitespace-nowrap text-[15px] font-bold tabular-nums ${
                          o.charged ? "text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {o.charged ? formatEur(o.cost) : formatEur(o.productsTotal)}
                      </span>
                      <CycleStatusBadge status={o.badge}>
                        {t.history[o.badge]}
                      </CycleStatusBadge>
                    </div>
                  </button>
                </div>
              );
            })
          )}
          </div>
          {shownCycle && (
            <section aria-labelledby="cycle-detail-title" className="hidden rounded-card border border-border bg-card p-4 shadow-card lg:sticky lg:top-4 lg:block">
              <h2 id="cycle-detail-title" className="text-[15px] font-bold text-foreground">{shownCycle.title}</h2>
              <p className="mt-0.5 mb-3 tabular-nums text-label text-muted-foreground">{cycleWhen(shownCycle)}</p>
              <CycleDetail entry={shownCycle} bankRefs={bankRefs} />
            </section>
          )}
        </div>
      )}

      {/* Movimenti tab */}
      {tab === "movimenti" && (
        <div id="panel-movimenti" role="tabpanel" aria-labelledby="tab-movimenti" className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
          <div className="min-w-0">
          <div className="lg:hidden">
            <BalanceSummary label={t.history.walletBalance} balance={balance} />
          </div>
          <AccountingSwitch on={accounting} onToggle={() => setAccounting((v) => !v)} />
          {shownMovements.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <EmptyIcon name="wallet" />
              <h2 className="text-[16px] font-bold text-foreground">{t.history.noMovements}</h2>
              <p className="mt-1 text-[14px] text-secondary-foreground">{t.history.noMovementsHint}</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-card border border-border bg-card shadow-card">
              {shownMovements.map((e) => (
                <MovementRow
                  key={e.entryId}
                  entry={e}
                  inset
                  onSelect={() => setSelected(e)}
                  selected={wide && selected?.entryId === e.entryId}
                />
              ))}
            </div>
          )}
          </div>
          {/* From lg: the selected movement, else the balance. */}
          <div className="hidden lg:sticky lg:top-4 lg:block">
            {wide && selected ? (
              <MovementDetailPanel entry={selected} onClose={() => setSelected(null)} onShowCycle={showCycle} />
            ) : (
              <BalanceSummary label={t.history.walletBalance} balance={balance} />
            )}
          </div>
        </div>
      )}

      <MovementDetailDialog entry={wide ? null : selected} onClose={() => setSelected(null)} onShowCycle={showCycle} />
      <Sheet
        open={sheetCycle !== null}
        onRequestClose={() => setSheetCycleId(null)}
        size="sm"
        title={sheetCycle?.title}
        subtitle={(sheetCycle && cycleWhen(sheetCycle)) || undefined}
        footer={
          <Button block onClick={() => setSheetCycleId(null)}>
            {t.common.close}
          </Button>
        }
      >
        {sheetCycle && <CycleDetail entry={sheetCycle} bankRefs={bankRefs} />}
      </Sheet>
    </>
  );
}

// A cycle's products and totals: in a sheet below lg, beside the list from lg.
function CycleDetail({ entry, bankRefs }: { entry: CycleHistoryEntry; bankRefs: OrderBankReferences | null }) {
  const reference = bankRefs?.references[entry.cycleId];
  return (
    <>
      {entry.lines.length > 0 && (
        <>
          <div className="mb-1.25 tabular-nums text-label text-muted-foreground">{t.history.products}</div>
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {entry.lines.map((l, index) => (
              <div key={`${l.productName}-${index}`} className="flex items-start gap-3 px-3 py-2.5">
                <span aria-hidden="true" className="w-[18px] shrink-0 text-[18px] leading-none">
                  {memberProductEmoji(l.emoji, l.productName)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-foreground">
                    {l.productName}
                    {l.variant && <span className="ml-1 font-normal text-secondary-foreground">{l.variant}</span>}
                  </div>
                  <div className="mt-0.5 text-label leading-snug text-secondary-foreground">
                    {[l.supplierName, l.category].filter(Boolean).join(" · ")}
                  </div>
                  <div className="mt-0.5 tabular-nums text-label text-muted-foreground">
                    {l.quantity} × {formatEur(l.unitPrice)} ={" "}
                    {l.actualLineTotal !== null && l.actualLineTotal !== l.lineTotal ? (
                      // Weighed by the supplier: what the member actually pays.
                      <>
                        <s>{formatEur(l.lineTotal)}</s>{" "}
                        <span className="font-semibold text-foreground">
                          {formatEur(l.actualLineTotal)}
                        </span>
                        {l.weighedKg === null && l.actualQuantity !== null &&
                          ` · ${t.history.received(
                            `${formatNumber(l.actualQuantity)}${l.unit ? ` ${l.unit}` : ""}`,
                          )}`}
                      </>
                    ) : (
                      formatEur(l.lineTotal)
                    )}
                    {l.weighedKg !== null && ` · ${t.history.received(`${formatNumber(l.weighedKg)} kg`)}`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <CycleTotals entry={entry} />
      {reference && (
        <section className="mt-4 rounded-xl border border-border bg-background p-3">
          <h3 className="text-[14px] font-bold text-foreground">{t.topup.bankOrderTitle}</h3>
          <p className="mt-1 text-[14px] text-secondary-foreground">{t.topup.bankOrderHint}</p>
          <CopyField label={t.topup.bankReference} value={reference} />
          {bankRefs?.receiptEmail && <BankReceipt email={bankRefs.receiptEmail} subject={reference} />}
          <Link href="/ricarica" className="mt-2 inline-block text-[14px] font-semibold text-primary-text">
            {t.topup.bankDetailsLink}
          </Link>
        </section>
      )}
    </>
  );
}

// What the order cost and what happened to the money. For a charged cycle:
// the final cost first, how it is made of, and for a card cycle the timeline
// of the card (paid, refunded, amount due paid) with the estimate against the
// final cost. Costs read positive here: the order's own bill, not ledger rows.
function CycleTotals({ entry }: { entry: CycleHistoryEntry }) {
  const perOrder = entry.paymentMode === "per_order";
  if (!entry.charged) {
    return (
      <div className="mt-2.5 space-y-0.75 tabular-nums text-label text-secondary-foreground">
        {perOrder && entry.paid !== 0 && <TotalRow label={t.history.spentOpen} value={formatEur(entry.paid)} />}
        <p>{perOrder ? t.history.cardOrderOpenHint : t.history.chargedAtClose}</p>
      </div>
    );
  }
  const paidNet = entry.paid - entry.refunded;
  const open = perOrder ? Math.round((entry.cost - paidNet) * 100) / 100 : 0;
  return (
    <div className="mt-3 space-y-3">
      <div className="rounded-xl bg-primary-bg px-3 py-2.5">
        <div className="text-label text-secondary-foreground">{t.history.spent}</div>
        <div className="text-[24px] font-black tabular-nums tracking-[-0.02em] text-foreground">{formatEur(entry.cost)}</div>
        {perOrder && open > 0.004 && <div className="text-label font-semibold text-destructive">{t.history.toSettle(formatEur(open))}</div>}
        {perOrder && open < -0.004 && <div className="text-label font-semibold text-accent-text">{t.history.toRefund(formatEur(-open))}</div>}
      </div>
      <div>
        <div className="mb-1 text-label font-semibold uppercase tracking-wide text-muted-foreground">{t.history.composition}</div>
        <div className="space-y-0.75 tabular-nums text-label text-secondary-foreground">
          <TotalRow label={t.history.products} value={formatEur(entry.productsTotal)} />
          {entry.shipping !== 0 && <TotalRow label={t.history.shipping} value={formatEur(entry.shipping)} />}
          {entry.handling !== 0 && <TotalRow label={t.history.handlingFee} value={formatEur(entry.handling)} />}
          {entry.corrections !== 0 && <TotalRow label={t.history.corrections} value={formatSignedMoney(-entry.corrections)} />}
          <div className="flex justify-between border-t border-border pt-1.25 text-[12px] font-bold text-foreground">
            <span>{t.history.totalCost}</span>
            <span>{formatEur(entry.cost)}</span>
          </div>
        </div>
        {entry.handling !== 0 && <p className="mt-1.5 text-label text-muted-foreground">{t.history.feeOnEstimate}</p>}
      </div>
      {perOrder && entry.flows.length > 0 && (
        <div>
          <div className="mb-1 text-label font-semibold uppercase tracking-wide text-muted-foreground">{t.history.moneyTimeline}</div>
          <ul className="space-y-1.5 tabular-nums text-label text-secondary-foreground">
            {entry.flows.map((f, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>
                  {formatDateTime(f.date, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {" · "}
                  {f.type === "order_refund" ? t.history.orderRefund : f.type === "balance_payment" ? t.history.balancePayment : t.history.orderPayment}
                  {f.type === "order_refund" && <span className="block text-muted-foreground">{t.history.refundArrival}</span>}
                </span>
                <span className={`shrink-0 font-bold ${f.amount >= 0 ? "text-accent-text" : "text-foreground"}`}>{formatSignedMoney(f.amount)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 space-y-0.75 tabular-nums text-label text-secondary-foreground">
            <TotalRow label={t.history.estimatedAtPayment} value={formatEur(entry.flows.filter((f) => f.type === "order_payment").reduce((sum, f) => sum - f.amount, 0))} />
            <TotalRow label={t.history.finalCost} value={formatEur(entry.cost)} />
          </div>
        </div>
      )}
    </div>
  );
}

// "Dettaglio contabile": the costs of the card cycles and the ledger's signs.
function AccountingSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <div className="mb-3 flex items-start gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-foreground">{t.history.accountingView}</div>
        <div className="text-label text-muted-foreground">{on ? t.history.accountingViewHint : t.history.cardFlowsHint}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={t.history.accountingView}
        onClick={onToggle}
        className={`hit-44 mt-0.5 h-7 w-12 shrink-0 rounded-full border transition-colors ${on ? "border-primary bg-primary" : "border-border bg-tint/[0.12]"}`}
      >
        <span className={`absolute top-0.5 h-5.5 w-5.5 rounded-full bg-card shadow transition-all ${on ? "left-[calc(100%-1.65rem)]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
