import { dayOf } from "@/lib/calendar";

const HOUR = 3_600_000;

export type CycleStep = "overdue" | "to_open" | "to_fill" | "to_confirm_pickup" | "complete" | "to_settle";

export type CycleFacts = {
  cycleId: string;
  title: string;
  status: string;
  /** For a planned cycle, when its orders should open. */
  orderOpenAt: Date | null;
  /** A planned cycle's "Date indicative": it never opens by itself. */
  datesTentative?: boolean;
  orderCloseAt: Date | null;
  closedAt: Date | null;
  /** Products members can order; read on a planned cycle, absent = there are some. */
  productCount?: number;
  /** Members with an order on the cycle. */
  orderMembers: number;
  /** A supplier_email_sent audit for the cycle. */
  supplierSent: boolean;
  /** A live correction, an imported sheet or per-member shipping on the cycle. */
  adjusted: boolean;
  completed?: boolean;
  legacy?: boolean;
  /** settlementPending() of a card cycle; false for a wallet cycle. */
  settlementPending: boolean;
  /** The first pickup day; null while none is set. */
  pickupDate: Date | null;
  /** The last pickup day, when there are two; absent = the first. */
  lastPickupDate?: Date | null;
  /** Paid by card: its accounts are part of what "ready" says. */
  card?: boolean;
  /** "Ritiro da confermare"; absent = confirmed. */
  pickupTentative?: boolean;
  /** Members with an order whose pickup was marked (Admin → Ciclo → Ritiri). */
  pickedUp: number;
};

export type CycleTask = {
  cycleId: string;
  title: string;
  /** The next actionable step. */
  steps: CycleStep[];
  orderMembers: number;
  /** For "overdue": hours since the deadline; for "open": hours left; for "to_open" and "to_fill": hours since the planned opening, null before it. */
  hours: number | null;
  /** Members with no recorded pickup. */
  toCollect: number;
  /** Members whose pickup was marked. */
  pickedUp: number;
  card: boolean;
  /** For "to_confirm_pickup": the pickup to confirm. */
  pickupDate: Date | null;
};

/** The steps a cycle still asks for, in the order they are done. Empty: nothing to do. */
export function cycleSteps(f: CycleFacts, now: Date, autoOpen = false): CycleStep[] {
  // A draft waits for its admin: nothing is due.
  if (f.status === "draft") return [];
  if (f.status === "planned") {
    const due = f.orderOpenAt != null && dayOf(f.orderOpenAt) <= dayOf(now);
    // With no products it opens neither by itself nor by hand.
    if (due && f.productCount === 0) return ["to_fill"];
    // It opens by itself on its day (lib/cycles/open-planned.ts): nothing to
    // do unless that day passed and it is still planned.
    if (autoOpen && !f.datesTentative && f.orderOpenAt != null && dayOf(f.orderOpenAt) >= dayOf(now)) return [];
    // From the planned day on, in the group's time zone.
    return due ? ["to_open"] : [];
  }
  if (f.status === "open") {
    return f.orderCloseAt && f.orderCloseAt.getTime() <= now.getTime() ? ["overdue"] : [];
  }
  // Accounting is independent of delivery, including after completion.
  if (f.settlementPending) return ["to_settle"];
  if (f.status !== "closed" || f.completed || f.legacy || !f.orderMembers) return [];
  // Everyone collected: whatever the dates say, only the completion is left.
  if (f.pickedUp >= f.orderMembers) return ["complete"];
  if (f.pickupDate && f.pickupTentative && f.pickupDate > now) return ["to_confirm_pickup"];
  const last = f.lastPickupDate ?? f.pickupDate;
  return last && last > now ? [] : ["complete"];
}

const URGENCY: Record<CycleStep, number> = {
  overdue: 0, to_fill: 1, to_open: 1, to_settle: 2, to_confirm_pickup: 3, complete: 4,
};

/**
 * Every cycle with something to do, the most urgent first; among open cycles
 * the earliest deadline, among closed ones the latest close (the cycle just
 * closed is the one being delivered).
 */
export function cycleTasks(cycles: CycleFacts[], now: Date, autoOpen = false): CycleTask[] {
  const tasks = cycles.flatMap((f) => {
    const steps = cycleSteps(f, now, autoOpen);
    if (steps.length === 0) return [];
    const close = f.orderCloseAt?.getTime() ?? null;
    const opening = f.orderOpenAt?.getTime() ?? null;
    const hours =
      f.status === "planned"
        ? opening != null && opening < now.getTime()
          ? Math.floor((now.getTime() - opening) / HOUR)
          : null
        : close == null || f.status !== "open"
          ? null
          : Math.floor(Math.abs(now.getTime() - close) / HOUR);
    const when =
      f.status === "planned"
        ? (opening ?? Number.MAX_SAFE_INTEGER)
        : f.status === "open"
          ? (close ?? Number.MAX_SAFE_INTEGER)
          : -(f.closedAt?.getTime() ?? 0);
    const toCollect = Math.max(0, f.orderMembers - f.pickedUp);
    return [{ task: { cycleId: f.cycleId, title: f.title, steps, orderMembers: f.orderMembers, hours, toCollect, pickedUp: f.pickedUp, card: !!f.card, pickupDate: f.pickupDate }, when }];
  });
  return tasks
    .sort((a, b) => URGENCY[a.task.steps[0]] - URGENCY[b.task.steps[0]] || a.when - b.when)
    .map((x) => x.task);
}
