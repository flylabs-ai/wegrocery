import Link from "next/link";
import {
  getAllCycles,
  getAllMembers,
  getAllSuppliers,
  getCycleTaskFacts,
  getDismissedDuplicatePairs,
  getLastHandlingFee,
  getOpenCycleStats,
  getRequestedRefundCount,
  hasWeighedOrders,
} from "@/lib/db/queries";
import { getDb } from "@/lib/db/client";
import { brand } from "@/lib/brand";
import { cardCyclesAvailable, cardCyclesSelectable, defaultNewCycleMode } from "@/lib/payments/cycle-mode";
import { startingFee } from "@/lib/payments/new-cycle-defaults";
import { getPaymentSettings } from "@/lib/payments/get-settings";
import { getSettlementStatus } from "@/lib/payments/settlement-store";
import { DEFAULT_HANDLING_FEE } from "@/lib/payments/order-payment";
import { Badge } from "@/components/ui/badge";
import { CycleStatusBadge } from "@/components/cycle-status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { formatDate } from "@/lib/i18n/format";
import { formatDeadline, formatLongDay } from "@/lib/i18n/deadline";
import { adminHref } from "@/lib/admin/nav";
import { CYCLE_VIEW_LABELS, cycleViews, defaultCycleId, resolveCycleView, settlementCandidate, settlementPending, supplierOrderReady, viewsFor, type CycleView } from "@/lib/admin/cycle-views";
import { CycleTodo } from "./cycle-todo";
import { CycleProgress } from "./cycle-progress";
import { BulkCompletion, Completion, ExternalOrder, type DeliveryReview } from "./cycle-completion";
import { Weighings } from "@/components/admin/weighings";
import { DeliveryAdjustments } from "./delivery-adjustments";
import { completionText as copy } from "@/lib/i18n/cycle-completion";
import { cycleTasks } from "@/lib/admin/cycle-phase";
import { findDuplicatePairs } from "@/lib/members/duplicates";
import { managesCycle } from "@/lib/auth/manager";
import { ACCESS_LEVELS, type Role } from "@/lib/roles";
import { AccessLevelsProvider } from "./access-levels";
import {
  CloseCycleAction,
  CreateCycleForm,
  CycleFacts,
  CycleProductsView,
  EditCycleButton,
  OpenCycleOverview,
  OrdersLink,
  PlannedCycleActions,
  type SerializedCycle,
} from "./ciclo-forms";
import { CycleAccountsView } from "./cycle-accounts-view";
import { SupplierSteps } from "./supplier-steps";
import { CycleList, CyclePicker, type CycleListItem, type SettleState } from "./cycle-list";
import { CycleOrdersView } from "./cycle-orders-view";
import { CycleDraftsSummary } from "./cycle-drafts-card";
import { CyclePickupsView } from "./cycle-pickups-view";
import { RichText } from "@/components/guide/rich-text";
import { isAfterClose, isBeforeClose } from "@/lib/cycle-status";
import { AUTO_COMPLETE_DAYS } from "@/lib/cycles/auto-complete";
import { autoOpenEnabled } from "@/lib/cycles/cron-auth";
import { getCyclePickups } from "@/lib/db/pickups";

type Props = {
  cycleId?: string;
  view: CycleView | null;
  /** "+ Nuovo ciclo": the creation form, open. */
  creating: boolean;
  /** "referent": a "Referente ordini", on the cycles their role sees, without the accounts. */
  access?: "admin" | "referent";
  /** The session's role: the cycles a referent sees and the levels they may give. */
  role?: Role | null;
};

// Admin → Ciclo: one cycle at a time. On the left (on a phone or tablet, a
// sheet opened from the top row, next to "+ Nuovo ciclo") every cycle, then
// the chosen one's header with its main action, and its views: Panoramica · Prodotti · Ordini · Ritiri while open (plus Fornitore past the order
// deadline), Panoramica · Ordini · Fornitore · Ritiri · Conti once closed.
export async function CycleWorkspace({ cycleId: asked, view: askedView, creating, access = "admin", role = null }: Props) {
  const referent = access === "referent";
  const autoOpen = autoOpenEnabled();
  const [allCycles, suppliers, settings] = await Promise.all([getAllCycles(1000), getAllSuppliers(), getPaymentSettings()]);
  // A referent sees the cycles their role sees as a member, nothing more.
  const cycles = referent ? allCycles.filter((c) => managesCycle({ access, role }, c.accessLevel)) : allCycles;
  const accessLevels = ACCESS_LEVELS.filter((level) => managesCycle({ access, role }, level));
  const selectedId = creating ? null : defaultCycleId(cycles, asked);
  const cycle = cycles.find((c) => c.cycleId === selectedId) ?? null;
  const view = cycle ? resolveCycleView(cycle.status, askedView, supplierOrderReady(cycle.status, cycle.orderCloseAt), access) : null;

  // Card cycles closed or cancelled, unsettled or settled lately: whether
  // their accounts still ask for "Chiudi i conti" (a correction or a failed
  // refund can reopen a settled one).
  const now = new Date();
  const settleStates = new Map(
    await Promise.all(
      cycles
        // The accounts are the admins': a referent is not asked to settle.
        .filter((c) => !referent && settlementCandidate(c, now))
        .map(async (c) => [c.cycleId, await getSettlementStatus(getDb(), c.cycleId)] as const),
    ),
  );

  const listItems: CycleListItem[] = cycles.map((c) => {
    const status = settleStates.get(c.cycleId) ?? null;
    const settle = settlementPending(status) ? (status as SettleState) : null;
    return {
      cycleId: c.cycleId,
      title: c.title,
      supplierName: c.supplierName,
      status: c.status,
      phaseLabel: phaseLabel(c, now),
      completed: c.completedAt != null,
      inDelivery: c.status === "closed" && !c.completedAt && !c.deliveryLegacy,
      perOrder: c.paymentMode === "per_order",
      toSettle: settle != null,
      settle,
      date: (c.status === "planned" ? c.orderOpenAt : isBeforeClose(c.status) ? c.orderCloseAt : (c.pickupDate ?? c.createdAt))?.toISOString() ?? null,
    };
  });

  const inScope = cycles.filter(c => c.status !== "cancelled" || settleStates.has(c.cycleId));
  const [taskFacts, refunds, allMembers, dismissed] = await Promise.all([
    getCycleTaskFacts(inScope.filter(c => !c.completedAt).map(c => c.cycleId)),
    // Cassa and Soci are the admins': a referent gets neither nudge.
    referent ? 0 : getRequestedRefundCount(),
    referent ? [] : getAllMembers(),
    referent ? new Set<string>() : getDismissedDuplicatePairs(),
  ]);
  const tasks = cycleTasks(
    inScope.map((c) => {
      const f = taskFacts.get(c.cycleId);
      return {
        cycleId: c.cycleId,
        title: c.title,
        status: c.status,
        orderOpenAt: c.orderOpenAt,
        datesTentative: c.datesTentative,
        orderCloseAt: c.orderCloseAt,
        closedAt: c.closedAt,
        productCount: f?.productCount,
        orderMembers: f?.orderMembers ?? 0,
        completed: !!c.completedAt,
        legacy: c.deliveryLegacy,
        supplierSent: !!c.supplierExternalAt || !!f?.supplierSent,
        adjusted: f?.adjusted ?? false,
        settlementPending: settlementPending(settleStates.get(c.cycleId) ?? null),
        card: c.paymentMode === "per_order",
        pickupDate: c.pickupDate,
        lastPickupDate: c.pickup2Date && c.pickupDate && c.pickup2Date > c.pickupDate ? c.pickup2Date : c.pickupDate,
        pickupTentative: c.pickupTentative,
        pickedUp: f?.pickedUp ?? 0,
      };
    }),
    now,
    autoOpen,
  );
  function review(c: FullCycle): DeliveryReview {
    const facts = taskFacts.get(c.cycleId);
    const settlement = settleStates.get(c.cycleId) ?? null;
    return {
      id: c.cycleId, revision: c.revision, title: c.title,
      members: facts?.orderMembers ?? 0, marks: facts?.pickedUp ?? 0,
      adjusted: !!facts?.adjusted,
      accounts: referent || c.paymentMode !== "per_order" ? null : settlementPending(settlement) ? "open" : "closed",
      autoDays: autoOpen && c.paymentMode === "per_order" && !facts?.reopened ? AUTO_COMPLETE_DAYS : null,
    };
  }
  const historical = cycles.filter(c => c.status === "closed" && c.deliveryLegacy && !c.completedAt).map(review);
  // As in Soci: a person who joined a family is not a duplicate of anyone.
  const duplicates = findDuplicatePairs(
    allMembers.filter((m) => !m.householdOf),
    dismissed,
  ).length;

  return (
    <AccessLevelsProvider levels={accessLevels}>
    <div>
      {listItems.length > 0 && (
        <div className="mb-3 flex flex-wrap items-stretch gap-2 lg:hidden">
          <div className="min-w-36 flex-1">
            <CyclePicker cycles={listItems} selectedId={selectedId} view={view} />
          </div>
        </div>
      )}
      <div className="lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-5">
        <aside aria-label={t.admin.workspace.listTitle} className="hidden lg:block">
          <CycleList cycles={listItems} selectedId={selectedId} view={view} />
        </aside>
        <div className="min-w-0">
          {!creating && <CycleTodo tasks={tasks} refunds={refunds} duplicates={duplicates} />}
          {!creating && <BulkCompletion items={historical} />}
          {cycle && view ? (
            <SelectedCycle review={review(cycle)} sent={!!taskFacts.get(cycle.cycleId)?.supplierSent} productCount={taskFacts.get(cycle.cycleId)?.productCount ?? 0} cycle={cycle} view={view} suppliers={suppliers} access={access} />
          ) : (
            <NewCycle suppliers={suppliers} settings={settings} empty={cycles.length === 0} />
          )}
        </div>
      </div>
    </div>
    </AccessLevelsProvider>
  );
}

async function NewCycle({
  suppliers,
  settings,
  empty,
}: {
  suppliers: { supplierId: string; name: string }[];
  settings: Awaited<ReturnType<typeof getPaymentSettings>>;
  empty: boolean;
}) {
  // Each new cycle starts from the defaults of its payment mode set in
  // Impostazioni, else the last fee of that mode: none in wallet mode, 10% per
  // order, until one is set (lib/payments/new-cycle-defaults.ts). A wallet
  // group may also pay a single cycle by card, or start every new cycle by
  // card (lib/payments/cycle-mode.ts).
  const cardContext = {
    groupMode: settings.mode,
    stripeUsable: settings.stripeKey.usable,
    currency: brand.currency,
    cardCyclesEnabled: settings.cardCyclesEnabled,
    newCycleMode: settings.newCycleMode,
  };
  const cardSelectable = cardCyclesSelectable(cardContext);
  const cardSwitchedOff = cardCyclesAvailable(cardContext) && !settings.cardCyclesEnabled;
  const [lastWalletFee, lastCardFee] = await Promise.all([
    settings.mode === "wallet" ? getLastHandlingFee("wallet") : null,
    settings.mode === "per_order" || cardSelectable ? getLastHandlingFee("per_order") : null,
  ]);
  const defaults = settings.newCycleDefaults;
  const feeInput = (fee: { type: "percent" | "fixed"; value: number } | null) =>
    fee && { type: fee.type, value: String(fee.value) };
  return (
    <div>
      {empty && <p className="mb-3 text-[13px] text-secondary-foreground">{t.admin.workspace.noCycles}</p>}
      <CreateCycleForm
        suppliers={suppliers}
        paymentMode={defaultNewCycleMode(cardContext)}
        cardSelectable={cardSelectable}
        cardSwitchedOff={cardSwitchedOff}
        walletFee={feeInput(startingFee(defaults, "wallet", lastWalletFee))}
        cardFee={feeInput(startingFee(defaults, "per_order", lastCardFee) ?? DEFAULT_HANDLING_FEE)}
        walletShipping={defaults.wallet?.shipping ?? null}
        cardShipping={defaults.per_order?.shipping ?? null}
        cardDeposit={defaults.per_order?.depositPct ?? null}
        autoOpen={autoOpenEnabled()}
        defaultOpen
      />
    </div>
  );
}

type FullCycle = Awaited<ReturnType<typeof getAllCycles>>[number];

function serialize(c: FullCycle): SerializedCycle {
  return {
    cycleId: c.cycleId,
    title: c.title,
    orderOpenAt: c.orderOpenAt?.toISOString() ?? null,
    datesTentative: c.datesTentative,
    pickupTentative: c.pickupTentative,
    orderCloseAt: c.orderCloseAt?.toISOString() ?? null,
    pickupDate: c.pickupDate?.toISOString() ?? null,
    pickupEndTime: c.pickupEndTime ?? null,
    pickup2Date: c.pickup2Date?.toISOString() ?? null,
    pickup2EndTime: c.pickup2EndTime ?? null,
    notes: c.notes ?? null,
    supplierId: c.supplierId ?? null,
    accessLevel: c.accessLevel,
    isOverdue: c.status === "open" && c.orderCloseAt ? c.orderCloseAt < new Date() : false,
    shippingMode: c.shippingMode ?? "fixed_per_member",
    shippingCostPerMember: c.shippingCostPerMember ?? null,
    shippingTotal: c.shippingTotal ?? null,
    status: c.status,
    paymentMode: c.paymentMode,
    handlingFeeType: c.handlingFeeType,
    handlingFeeValue: c.handlingFeeValue,
    weighingDepositPct: c.weighingDepositPct,
  };
}

function phaseLabel(c: FullCycle, now: Date) {
  if (c.status === "closed") return c.completedAt ? copy.completed : c.deliveryLegacy ? copy.archive : copy.delivery;
  if (c.status === "open" && c.orderCloseAt && c.orderCloseAt <= now) return copy.due;
}

async function SelectedCycle({
  review,
  sent,
  productCount,
  cycle: c,
  view,
  suppliers,
  access,
}: {
  cycle: FullCycle;
  review: DeliveryReview;
  sent: boolean;
  productCount: number;
  view: CycleView;
  suppliers: { supplierId: string; name: string }[];
  access: "admin" | "referent";
}) {
  const cycle = serialize(c);
  const w = t.admin.workspace;
  const isOpen = c.status === "open";
  const isPlanned = c.status === "planned";
  const isDraft = c.status === "draft";
  const notOpenYet = isDraft || isPlanned;
  const perOrder = c.paymentMode === "per_order";
  const [rawStats, settlement, pickups, weighed] = await Promise.all([
    isOpen ? getOpenCycleStats(c.cycleId) : null,
    perOrder && isAfterClose(c.status) && access === "admin" ? getSettlementStatus(getDb(), c.cycleId) : null,
    c.status === "closed" ? getCyclePickups(c.cycleId) : [],
    c.status === "closed" && view === "panoramica" ? hasWeighedOrders(c.cycleId) : false,
  ]);
  const collected = pickups.filter((p) => p.pickedUpAt).length;
  const stats = {
    orderCount: rawStats?.orderCount ?? 0,
    grandTotal: rawStats?.grandTotal ?? 0,
    unpaidDrafts: rawStats?.unpaidDrafts ?? 0,
    pendingPayments: rawStats?.pendingPayments ?? 0,
  };

  const when = isPlanned
    ? c.orderOpenAt && w.opensAt(formatLongDay(c.orderOpenAt))
    : isOpen || isDraft
      ? c.orderCloseAt && w.closesAt(formatDeadline(c.orderCloseAt))
      : c.closedAt && w.closedAt(formatDate(c.closedAt));

  return (
    <section aria-labelledby="cycle-title">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap gap-1.5">
            <CycleStatusBadge status={isOpen ? "open" : isDraft ? "draft" : isPlanned ? "planned" : c.status === "cancelled" ? "cancelled" : c.completedAt ? "done" : "delivery"}>
              {phaseLabel(c, new Date()) ?? (isOpen
                ? t.admin.cycle.openBadge
                : isDraft
                  ? t.admin.cycle.draftBadge
                  : isPlanned
                    ? t.admin.cycle.plannedBadge
                    : c.status === "cancelled"
                      ? t.admin.cycle.cancelledBadge
                      : t.admin.cycle.closedBadge)}
            </CycleStatusBadge>
            {isPlanned && c.datesTentative && <Badge>{t.admin.cycle.tentativeBadge}</Badge>}
            {perOrder && <Badge variant="brand">💳 {t.admin.cycle.cardBadge}</Badge>}
          </div>
          <h2 id="cycle-title" className="text-[18px] font-black wrap-anywhere text-foreground">
            {c.title}
          </h2>
          <p className="mt-0.5 text-[13px] text-secondary-foreground">
            {[c.supplierName, when].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.status !== "cancelled" && !c.completedAt && <EditCycleButton cycle={cycle} suppliers={suppliers} />}
          {isOpen && <CloseCycleAction cycle={cycle} stats={stats} />}
          {notOpenYet && <PlannedCycleActions cycle={cycle} productCount={productCount} />}
        </div>
      </header>

      {c.status === "closed" && (
        <CycleProgress
          cycleId={c.cycleId}
          accounts={settlement === null ? null : !settlementPending(settlement)}
          collected={collected}
          members={pickups.length}
          completed={!!c.completedAt}
        />
      )}

      <nav aria-label={t.admin.nav.views} className="mb-4 flex gap-4 overflow-x-auto border-b border-border px-1 [scrollbar-width:none]">
        {viewsFor(cycleViews(c.status, supplierOrderReady(c.status, c.orderCloseAt)), access).map((v) => (
          <Link
            key={v}
            href={adminHref("ciclo", v, { cycle: c.cycleId })}
            aria-current={view === v ? "page" : undefined}
            className={`-mb-px flex min-h-11 shrink-0 items-center border-b-2 text-[14px] font-semibold ${
              view === v ? "border-primary text-foreground" : "border-transparent text-secondary-foreground hover:text-foreground"
            }`}
          >
            {CYCLE_VIEW_LABELS[v]}
          </Link>
        ))}
      </nav>

      {view === "panoramica" && c.status === "closed" && (
        <>
          <div className="mb-3 flex flex-wrap gap-2 empty:hidden">
            {weighed && <Weighings cycleId={c.cycleId} card={perOrder} />}
            {!perOrder && !c.completedAt && <DeliveryAdjustments cycleId={c.cycleId} />}
          </div>
          <Completion item={review} completed={!!c.completedAt} />
        </>
      )}
      {(view === "conti" || view === "ritiri") && c.status === "closed" && (
        <Completion item={review} completed={!!c.completedAt} whenReady />
      )}
      {view === "fornitore" && !c.completedAt && (
        <ExternalOrder item={{ id: c.cycleId, revision: c.revision }} sent={sent} external={!!c.supplierExternalAt} />
      )}
      {view === "panoramica" &&
        (isOpen ? (
          <OpenCycleOverview
            cycle={cycle}
            stats={stats}
            suppliers={suppliers}
            draftsSummary={rawStats && rawStats.drafts.length > 0 ? <CycleDraftsSummary drafts={rawStats.drafts} cardPayment={perOrder} /> : null}
          />
        ) : notOpenYet ? (
          <Card className="mb-3.5 mb-3.5">
            <CardContent>
              <p className="mb-3 max-w-prose text-[13px] text-secondary-foreground">
                <RichText text={isDraft ? w.draftIntro : w.plannedIntro(!autoOpenEnabled() ? "manual" : cycle.datesTentative ? "tentative" : "auto")} />
              </p>
              {productCount === 0 && (
                <p className="mb-3 flex flex-wrap items-center gap-x-2 text-[13px] text-foreground">
                  <span>{w.noProducts}</span>
                  <Link
                    href={adminHref("ciclo", "prodotti", { cycle: c.cycleId })}
                    className="inline-flex min-h-11 items-center font-bold text-primary-text underline-offset-2 hover:underline"
                  >
                    {w.todo.addProductsCta}
                  </Link>
                </p>
              )}
              <CycleFacts cycle={cycle} suppliers={suppliers} />
            </CardContent>
          </Card>
        ) : (
          <Card className="mb-3.5 mb-3.5">
            <CardContent>
              <CycleFacts cycle={cycle} suppliers={suppliers} />
              <div className="mt-3">
                <OrdersLink cycleId={c.cycleId} />
              </div>
            </CardContent>
          </Card>
        ))}

      {view === "prodotti" && <CycleProductsView cycle={cycle} suppliers={suppliers} />}

      {view === "ordini" && (
        <CycleOrdersView
          cycleId={c.cycleId}
          cycleTitle={c.title}
          cycleStatus={c.completedAt ? "completed" : c.status}
          drafts={rawStats?.drafts ?? []}
          cardPayment={perOrder}
        />
      )}

      {view === "fornitore" &&
        (c.supplierName ? (
          <div>
            <p className="mb-3 max-w-prose text-[13px] text-secondary-foreground">{isOpen ? w.supplierIntroOpen : w.supplierIntro}</p>
            <SupplierSteps completed={!!c.completedAt} cycleId={c.cycleId} cycleOpen={isOpen} />
          </div>
        ) : (
          <Card className="mb-3.5 mb-3.5">
            <CardContent>
              <p className="max-w-prose text-[13px] text-secondary-foreground">{w.noSupplier}</p>
            </CardContent>
          </Card>
        ))}

      {view === "ritiri" &&
        (isOpen ? (
          <Card className="mb-3.5 mb-3.5">
            <CardContent>
              <h3 className="text-[14px] font-bold text-foreground">{t.admin.pickups.openTitle}</h3>
              <p className="mt-1 mb-3 max-w-prose text-[13px] text-secondary-foreground">
                <RichText text={t.admin.pickups.openHint} />
              </p>
              <CloseCycleAction cycle={cycle} stats={stats} />
            </CardContent>
          </Card>
        ) : (
          <CyclePickupsView cycleId={c.cycleId} rows={pickups} />
        ))}

      {view === "conti" && (
        <CycleAccountsView
          cycle={cycle}
          settledAt={c.settledAt?.toISOString() ?? null}
          settlement={settlement}
          // Warned only where the register is in use: a group that never marks pickups is not nagged.
          completed={!!c.completedAt}
          notCollected={!c.completedAt && collected > 0 ? pickups.length - collected : 0}
        />
      )}
    </section>
  );
}
