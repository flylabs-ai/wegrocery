"use client";

import { editedOrderPreview } from "@/lib/closed-order-preview";
import { initialOrderQuantities } from "@/lib/admin/edit-closed-order-state";
import { groupCycleProducts, OTHER_CATEGORY } from "@/lib/products/cycle-order";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  adminGetEditClosedOrderBootstrap,
  type EditClosedOrderBootstrap,
} from "@/lib/actions/admin-cycles";
import { adminEditClosedOrder, adminSaveOpenOrder } from "@/lib/actions/admin";
import { toast } from "@/components/app-ui/toast";
import { Sheet, SheetActions } from "@/components/app-ui/sheet";
import { Button } from "@/components/ui/button";
import { confirmDiscard } from "@/components/app-ui/confirm";
import { formatEur, getProductEmoji } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/app-ui/label";
import { OrderMemberPicker } from "@/components/admin/order-member-picker";

type Mode =
  | { kind: "edit"; memberId: string; memberName: string }
  | { kind: "create" }; // pick a member from the dropdown

type Props = {
  cycleId: string;
  cycleTitle: string;
  mode: Mode;
  /** The cycle is still open: the order is replaced and charged at the close, no correction. */
  cycleOpen?: boolean;
  onClose: () => void;
  /** Optional callback fired after a successful save (parent can refetch). */
  onSaved?: () => void;
};

/**
 * Full-screen modal that lets an admin add/remove/change products in a
 * member's order. Mirrors the member-facing /ordine stepper UI for
 * familiarity. On a closed cycle it calls `adminEditClosedOrder`, which writes
 * a single `correction` ledger entry with the delta; on an open one
 * `adminSaveOpenOrder`, which only replaces the lines (the close charges them).
 */
export function EditClosedOrderModal(props: Props) {
  const target = props.mode.kind === "edit" ? props.mode.memberId : null;
  return <OrderEditor key={JSON.stringify([props.cycleId, target])} {...props} />;
}

function OrderEditor({ cycleId, cycleTitle, mode, cycleOpen = false, onClose, onSaved }: Props) {
  const [bootstrap, setBootstrap] = useState<EditClosedOrderBootstrap | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [memberId, setMemberId] = useState<string>(mode.kind === "edit" ? mode.memberId : "");
  const [isPending, startTransition] = useTransition();
  // "Add an order": the chosen member's existing lines are loading.
  const [memberLoading, setMemberLoading] = useState(false);
  const memberRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const target = mode.kind === "edit" ? mode.memberId : null;
    adminGetEditClosedOrderBootstrap(cycleId, target).then((res) => {
      if (cancelled) return;
      if (res.error || !res.data) {
        toast.error(res.error ?? t.admin.editClosedOrder.errorLoading);
        onClose();
        return;
      }
      setBootstrap(res.data);
      setQuantities(initialOrderQuantities(res.data.memberLines));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycleId, mode.kind, mode.kind === "edit" ? mode.memberId : null]);

  // "Order for a member": choosing someone loads their order, never an empty
  // one, or saving would replace their lines (the form sends the whole order).
  function selectMember(nextId: string) {
    const request = ++memberRequest.current;
    setMemberId(nextId);
    setQuantities({});
    setNote("");
    setBootstrap((b) => (b ? { ...b, memberLines: [] } : b));
    if (!nextId) {
      setMemberLoading(false);
      return;
    }
    setMemberLoading(true);
    adminGetEditClosedOrderBootstrap(cycleId, nextId).then((res) => {
      if (request !== memberRequest.current) return;
      setMemberLoading(false);
      if (res.error || !res.data) {
        toast.error(res.error ?? t.admin.editClosedOrder.errorLoading);
        setMemberId("");
        return;
      }
      const lines = res.data.memberLines;
      const next: Record<string, number> = {};
      for (const l of lines) next[l.productId] = l.quantity;
      setBootstrap((b) => (b ? { ...b, memberLines: lines } : b));
      setQuantities(next);
    });
  }

  // Back from the products to the member list, asking first on unsaved work.
  async function backToMembers() {
    if (isPending) return;
    if ((Math.abs(delta) >= 0.005 || note.trim()) && !(await confirmDiscard())) return;
    selectMember("");
  }

  function bump(productId: string, by: number) {
    setQuantities((prev) => {
      const next = Math.max(0, (prev[productId] ?? 0) + by);
      const copy = { ...prev };
      if (next === 0) delete copy[productId];
      else copy[productId] = next;
      return copy;
    });
  }

  // The same sections, in the same order, as the member's order form.
  const grouped = useMemo(
    () =>
      bootstrap
        ? groupCycleProducts(bootstrap.products, bootstrap.productOrder).map(
            (g) => [!g.category || g.category === OTHER_CATEGORY ? t.order.otherCategory : g.category, g.products] as const,
          )
        : [],
    [bootstrap],
  );

  const { newTotal, oldTotal, delta } = useMemo(
    () =>
      bootstrap
        ? editedOrderPreview(bootstrap.products, quantities, bootstrap.memberLines)
        : { newTotal: 0, oldTotal: 0, delta: 0 },
    [bootstrap, quantities],
  );

  function handleSave() {
    if (!bootstrap || memberLoading) return;
    if (mode.kind === "create" && !memberId) {
      toast.error(t.admin.editClosedOrder.selectMemberError);
      return;
    }
    const lines = Object.entries(quantities)
      .filter(([, qty]) => qty > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    const baseline = bootstrap.memberLines.map(({ productId, quantity }) => ({ productId, quantity }));
    startTransition(async () => {
      try {
        if (cycleOpen) {
          const saved = await adminSaveOpenOrder({ cycleId, memberId, lines, baseline, note: note.trim() || undefined });
          if ("error" in saved) {
            toast.error(saved.error);
            return;
          }
          toast.success(t.admin.editClosedOrder.openSaved);
          if (saved.supplierSent) toast.warning(t.admin.editClosedOrder.openSupplierSent);
          if (saved.overCreditLimit) toast.warning(t.admin.editClosedOrder.openOverCredit);
          onSaved?.();
          onClose();
          return;
        }
        const result = await adminEditClosedOrder({
          cycleId,
          memberId,
          lines,
          baseline,
          note: note.trim() || undefined,
        });
        if ("error" in result) {
          toast.error(result.error);
          return;
        }
        const deltaMsg =
          Math.abs(result.delta) < 0.005
            ? t.admin.editClosedOrder.orderUpdated
            : result.delta > 0
              ? t.admin.editClosedOrder.orderUpdatedCharge(formatEur(result.delta))
              : t.admin.editClosedOrder.orderUpdatedRefund(formatEur(-result.delta));
        toast.success(deltaMsg);
        onSaved?.();
        onClose();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t.admin.common.error);
      }
    });
  }

  const memberName =
    mode.kind === "edit"
      ? mode.memberName
      : bootstrap?.members.find((m) => m.memberId === memberId)?.fullName ?? "";
  const picking = mode.kind === "create" && !memberId;
  const hasOrder = (bootstrap?.memberLines.length ?? 0) > 0;
  const paidCents = bootstrap?.memberSummaries.find((m) => m.memberId === memberId)?.paidCents ?? 0;

  // Changed quantities or a note are unsaved work: closing asks first.
  async function requestClose() {
    if (isPending) return;
    if ((Math.abs(delta) >= 0.005 || note.trim()) && !(await confirmDiscard())) return;
    onClose();
  }

  return (
    <Sheet
      open
      onRequestClose={() => void requestClose()}
      title={picking ? t.admin.editClosedOrder.addOrderTitle : memberName}
      subtitle={
        picking
          ? `${cycleTitle} · ${t.admin.editClosedOrder.pickMemberSubtitle}`
          : `${cycleTitle} · ${mode.kind === "create" && !hasOrder && !memberLoading ? t.admin.editClosedOrder.newOrder : t.admin.editClosedOrder.editOrder}`
      }
      footer={
        picking ? (
          <SheetActions>
            <Button variant="outline" className="flex-1" onClick={onClose}>
              {t.admin.common.cancel}
            </Button>
          </SheetActions>
        ) : (
        <>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="font-mono text-label uppercase tracking-wide text-muted-foreground">
                {t.admin.editClosedOrder.beforeLabel}
              </div>
              <div className="tabular-nums text-[13px] font-bold text-secondary-foreground">
                {formatEur(oldTotal)}
              </div>
            </div>
            <div>
              <div className="font-mono text-label uppercase tracking-wide text-muted-foreground">
                {t.admin.editClosedOrder.afterLabel}
              </div>
              <div className="tabular-nums text-[13px] font-bold text-foreground">
                {formatEur(newTotal)}
              </div>
            </div>
            <div>
              <div className="font-mono text-label uppercase tracking-wide text-muted-foreground">
                {t.admin.editClosedOrder.deltaLabel}
              </div>
              <div
                className={`tabular-nums text-[13px] font-bold ${
                  Math.abs(delta) < 0.005
                    ? "text-secondary-foreground"
                    : delta > 0
                      ? "text-destructive"
                      : "text-accent-text"
                }`}
              >
                {Math.abs(delta) < 0.005
                  ? "-"
                  : `${delta > 0 ? "+" : "−"}${formatEur(Math.abs(delta))}`}
              </div>
            </div>
          </div>
          <SheetActions>
            <Button variant="outline" className="flex-1" onClick={() => void requestClose()} disabled={isPending}>
              {t.admin.common.cancel}
            </Button>
            <Button
              variant="brand"
              className="flex-1"
              onClick={handleSave}
              disabled={isPending || memberLoading || (mode.kind === "create" && !memberId)}
            >
              {isPending ? t.admin.common.saving : t.admin.common.saveChanges}
            </Button>
          </SheetActions>
        </>
        )
      }
    >
      {picking ? null : cycleOpen ? (
        <p className="mb-4 text-label leading-snug text-secondary-foreground">{t.admin.editClosedOrder.openNote}</p>
      ) : (
        <>
          <p className="text-label leading-snug text-secondary-foreground">{t.admin.editClosedOrder.correctionNote}</p>
          <p className="mt-2 mb-4 rounded-lg bg-accent/10 px-2.5 py-1.5 text-label leading-snug text-accent-text">
            {t.admin.editClosedOrder.priceWeightBridge}
          </p>
        </>
      )}
      {!bootstrap ? (
        <div className="py-20 text-center text-secondary-foreground">{t.admin.common.loading}</div>
      ) : picking ? (
        <OrderMemberPicker
          members={bootstrap.members}
          summaries={bootstrap.memberSummaries}
          onPick={selectMember}
        />
      ) : (
        <>
          {mode.kind === "create" && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void backToMembers()} disabled={isPending}>
                {t.admin.editClosedOrder.backToMembers}
              </Button>
              {memberLoading && (
                <span className="text-label text-secondary-foreground" aria-live="polite">
                  {t.admin.editClosedOrder.loadingMemberOrder}
                </span>
              )}
            </div>
          )}
          {!memberLoading && mode.kind === "create" && hasOrder && (
            <p className="mb-4 rounded-lg bg-accent/10 px-2.5 py-1.5 text-label leading-snug text-accent-text" aria-live="polite">
              {t.admin.editClosedOrder.existingOrderLoaded(memberName)}
            </p>
          )}
          {cycleOpen && paidCents > 0 && (
            <p className="mb-4 rounded-lg bg-tint/[0.04] px-2.5 py-1.5 text-label leading-snug text-secondary-foreground">
              {t.admin.editClosedOrder.paidByCardNote(formatEur(paidCents / 100))}
            </p>
          )}

          {grouped.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-secondary-foreground">
              {t.admin.editClosedOrder.noProducts}
            </div>
          ) : (
            grouped.map(([category, prods]) => (
              <div key={category} className="mb-5">
                <div className="mb-2 font-mono text-label font-bold uppercase tracking-[0.13em] text-primary-text">
                  {category}
                </div>
                <div className="overflow-hidden rounded-xl border border-border bg-card">
                  {prods.map((p, i) => {
                    const qty = quantities[p.productId] ?? 0;
                    const meta = [p.variant, p.format].filter(Boolean).join(" · ");
                    return (
                      <div
                        key={p.productId}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                          i < prods.length - 1 ? "border-b border-border" : ""
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <span className="mt-0.5 text-[18px] leading-none">
                            {p.emoji || getProductEmoji(p.name)}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-medium text-foreground">
                              {p.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 text-label text-secondary-foreground">
                              {meta && <span className="tabular-nums">{meta}</span>}
                              <span className="tabular-nums font-semibold text-primary-text">
                                {formatEur(parseFloat(p.unitPrice))}
                              </span>
                              {p.pricePerKg && (
                                <span className="tabular-nums text-label text-muted-foreground">
                                  ({formatEur(parseFloat(p.pricePerKg))}/kg)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => bump(p.productId, 1)}
                            className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full bg-tint/[0.06] px-3 text-[18px] font-light text-secondary-foreground"
                            aria-label={t.admin.editClosedOrder.increaseAria(p.name)}
                          >
                            +
                          </button>
                        ) : (
                          <div className="flex shrink-0 items-center gap-2 rounded-full bg-primary/15 p-0.5">
                            <button
                              type="button"
                              onClick={() => bump(p.productId, -1)}
                              className="flex h-9 w-9 items-center justify-center rounded-full text-[16px] font-light text-primary-text"
                              aria-label={t.admin.editClosedOrder.reduceAria(p.name)}
                            >
                              −
                            </button>
                            <span aria-live="polite" className="min-w-[1.5ch] text-center tabular-nums text-[13px] font-bold text-foreground">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => bump(p.productId, 1)}
                              className="flex h-9 w-9 items-center justify-center rounded-full text-[16px] font-light text-primary-text"
                              aria-label={t.admin.editClosedOrder.increaseAria(p.name)}
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}

          <div className="mt-4 rounded-xl border border-border bg-card p-3">
            <Label htmlFor="edit-order-note">
              {t.admin.editClosedOrder.noteLabel}
            </Label>
            <Input
              id="edit-order-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={cycleOpen ? t.admin.editClosedOrder.openNotePlaceholder : t.admin.editClosedOrder.notePlaceholder}
            />
          </div>
        </>
      )}
    </Sheet>
  );
}
