"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { confirm } from "@/components/app-ui/confirm";
import { Sheet } from "@/components/app-ui/sheet";
import { toast } from "@/components/app-ui/toast";
import type { Decision, Review } from "@/lib/admin/cycle-completion";
import { decideDelivery } from "@/lib/actions/cycle-completion";
import { completionText as s } from "@/lib/i18n/cycle-completion";
import { t } from "@/lib/i18n";

export type DeliveryReview = Review & {
  title: string;
  members: number;
  marks: number;
  adjusted: boolean;
  /** A card cycle's accounts; null on a wallet cycle or for who does not see them. */
  accounts: "open" | "closed" | null;
  /** Days after the last pickup when a ready cycle completes by itself; null = only by hand. */
  autoDays: number | null;
};

/** Nothing left but the completion: everyone collected and no accounts to settle. */
const isReady = (item: DeliveryReview) => item.members > 0 && item.marks >= item.members && item.accounts !== "open";

function useDecision() {
  const router = useRouter();
  const [pending, start] = useTransition();
  function save(d: Decision, done?: () => void) {
    start(async () => {
      try {
        const result = await decideDelivery(d);
        if (result.error) toast.error(result.error);
        else toast.success(s.saved);
        done?.();
        router.refresh();
      } catch {
        toast.error(t.errors.genericError);
      }
    });
  }
  return { pending, save };
}

function Summary({ item }: { item: DeliveryReview }) {
  return (
    <span className="block text-sm text-secondary-foreground">
      {[item.accounts === "closed" && s.accountsClosed, item.members > 0 && s.marks(item.marks, item.members)].filter(Boolean).join(" · ")}
      {item.adjusted && <span className="block">{s.adjusted}</span>}
    </span>
  );
}

/**
 * "Completa ciclo", one confirmation for delivery and pickups. In Panoramica
 * it always shows; in Conti and Ritiri (`whenReady`) only once nothing else is
 * left, so settling the accounts or marking the last pickup leads to it.
 */
export function Completion({
  item,
  completed,
  whenReady = false,
}: {
  item: DeliveryReview;
  completed: boolean;
  whenReady?: boolean;
}) {
  const { pending, save } = useDecision();
  const ready = isReady(item);
  if (whenReady && (completed || !ready)) return null;
  const label = completed ? s.reopen : s.complete;
  async function submit() {
    const missing = item.members - item.marks;
    const message = completed
      ? s.reopenHint
      : [item.accounts === "open" && s.accountsOpen, missing > 0 && `${s.marks(item.marks, item.members)}.`, s.collected].filter(Boolean).join(" ");
    if (!await confirm({ title: label, message, confirmLabel: label })) return;
    save({ action: completed ? "reopen" : "finish", items: [{ id: item.id, revision: item.revision }], collected: !completed, checked: !completed });
  }
  return (
    <section className="mb-4 space-y-2 rounded-xl border border-border bg-card p-4">
      <h3 className="font-bold">{completed ? s.completed : ready ? s.nothingLeft : s.complete}</h3>
      {!completed && <Summary item={item} />}
      {!completed && !ready && <p className="text-sm">{s.check}</p>}
      {!completed && ready && item.autoDays != null && <p className="text-sm">{s.auto(item.autoDays)}</p>}
      <Button variant={completed ? "outline" : "brand"} disabled={pending} onClick={submit}>{label}</Button>
    </section>
  );
}

export function ExternalOrder({ item, sent, external }: { item: Review; sent: boolean; external: boolean }) {
  const { pending, save } = useDecision();
  return (
    <div className="mb-3 space-y-2 text-sm">
      <p>{s.optional}</p>
      {sent || external ? <strong>{sent ? s.sent : s.external}</strong> :
        <Button variant="outline" disabled={pending} onClick={async () => {
          if (await confirm({ title: s.external, message: s.optional, confirmLabel: s.external })) {
            save({ action: "external", items: [item] });
          }
        }}>{s.external}</Button>}
    </div>
  );
}

/** The most cycles one decision takes (validDecision). */
const MAX_AT_ONCE = 50;

export function BulkCompletion({ items }: { items: DeliveryReview[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Review[]>([]);
  const [checked, setChecked] = useState(false);
  const [collected, setCollected] = useState(false);
  const { pending, save } = useDecision();
  function close() {
    setOpen(false);
    setSelected([]);
    setChecked(false);
    setCollected(false);
  }
  if (!items.length) return null;
  const some = items.slice(0, MAX_AT_ONCE);
  const all = selected.length >= some.length;
  function choose(next: Review[]) {
    setChecked(false);
    setCollected(false);
    setSelected(next);
  }
  return (
    <>
      <Button className="mb-3" variant="ghost" onClick={() => setOpen(true)}>{s.history} ({items.length})</Button>
      <Sheet open={open} title={s.history} onRequestClose={() => { if (!pending) close(); }}>
        <div className="flex flex-wrap items-center gap-x-3">
          <Button variant="outline" size="sm" disabled={pending} onClick={() => choose(all ? [] : some.map(({ id, revision }) => ({ id, revision })))}>
            {all ? s.clearSelection : s.selectAll}
          </Button>
          {items.length > MAX_AT_ONCE && <span className="text-sm text-secondary-foreground">{s.selectLimit}</span>}
        </div>
        <div className="divide-y divide-border">
          {items.map(item => {
            const active = selected.some(i => i.id === item.id);
            return (
              <label key={item.id} className="flex items-start gap-3 py-3">
                <input type="checkbox" className="mt-1 accent-primary" checked={active}
                  disabled={pending || (!active && selected.length >= MAX_AT_ONCE)}
                  onChange={() => choose(active ? selected.filter(i => i.id !== item.id) : [...selected, { id: item.id, revision: item.revision }])} />
                <span className="min-w-0 wrap-anywhere"><strong>{item.title}</strong><Summary item={item} /></span>
              </label>
            );
          })}
        </div>
        <fieldset disabled={pending || !selected.length} className="my-4 space-y-3 text-sm">
          <label className="flex min-h-(--control-h) items-center gap-3"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />{s.checked}</label>
          <label className="flex min-h-(--control-h) items-center gap-3"><input type="checkbox" checked={collected} onChange={e => setCollected(e.target.checked)} />{s.collected}</label>
          <Button block variant="brand" disabled={!checked || !collected} onClick={() =>
            save({ action: "history", items: selected, checked, collected }, close)
          }>{s.history} ({selected.length})</Button>
        </fieldset>
      </Sheet>
    </>
  );
}
