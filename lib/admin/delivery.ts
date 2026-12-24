import { createHash } from "node:crypto";
import { weighedCostCents } from "@/lib/products/weight";

export type DeliveryChange = {
  orderLineId: string;
  actualQuantity: number;
  actualTotalCents: number;
};

/** The kg weighed for a line of a product paid by weight; null = as ordered. */
export type WeighingChange = { orderLineId: string; kg: number | null };

export type DeliveryError = { ok: false; error: "invalid" | "stale" | "unavailable" };

type OrderLine = {
  orderLineId: string;
  productId: string;
  productName: string;
  unit: string | null;
  memberId: string;
  memberName: string;
  orderedBy?: string;
  /** The person who ordered, when the cost is on a family account (memberId). */
  sourceId?: string;
  orderedQuantity: number;
  unitPriceCents: number;
  orderedTotalCents: number;
  actualQuantity: number | null;
  actualTotalCents: number | null;
  /** Products paid by weight (lib/products/weight.ts): what a piece should weigh, null = not by weight. */
  expectedKg?: number | null;
  pricePerKg?: number | null;
  weighedKg?: number | null;
  revision: string;
};

// `weighedKg` is absent in the audits written before products paid by weight.
type Actuals = Pick<OrderLine, "actualQuantity" | "actualTotalCents" | "weighedKg">;

/** One ledger row: the account that pays and the person whose order changed. */
type Correction = { memberId: string; sourceId?: string | null; deltaCents: number };

type LineChange = { orderLineId: string; before: Actuals; after: Actuals };

type DeliveryAudit = {
  lineRevision: string;
  changes: LineChange[];
};

export type DeliveryState = {
  cycleId: string;
  title: string;
  status: string;
  accessLevel: string;
  paymentMode: string;
  completed: boolean;
  /** Card cycles: "Chiudi i conti" was done. */
  settled?: boolean;
  revision: string;
  lines: OrderLine[];
  fees: { entryId: string; memberId: string; cents: number }[];
  latestAdjustment: { id: string; action: string; accounts?: (Correction & { memberName: string })[] | null; payload: DeliveryAudit } | null;
};

export type DeliveryMember = {
  memberId: string;
  memberName: string;
  previousTotalCents: number;
  nextTotalCents: number;
  deltaCents: number;
};

export type DeliveryPreview = {
  snapshot: string;
  affectedOrders: number;
  affectedLines: number;
  creditCents: number;
  chargeCents: number;
  members: DeliveryMember[];
};

export type DeliveryPlan = {
  changes: LineChange[];
  corrections: Correction[];
  preview: DeliveryPreview;
  undoOf?: string;
  weighing?: boolean;
};

// Orders and ledger amounts are numeric(10, 2), represented here in cents.
const MAX_LEDGER_CENTS = 9_999_999_999;
const MAX_ACTUAL_QUANTITY = 9_999_999.999;
export const MAX_WEIGHED_KG = 9_999.999;

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function deliverySnapshot(state: DeliveryState): string {
  return hash(state);
}

/** Weighing works on card cycles too, until their accounts are settled. */
export function weighingAvailable(state: DeliveryState): boolean {
  return state.status === "closed" && !state.completed && (state.paymentMode === "wallet" || !state.settled);
}

export function deliveryAvailable(state: DeliveryState): boolean {
  return state.paymentMode === "wallet" && weighingAvailable(state);
}

export function displayDeliveryLine(line: OrderLine) {
  return {
    orderLineId: line.orderLineId,
    productId: line.productId,
    productName: line.productName,
    unit: line.unit ?? "",
    memberName: line.orderedBy ?? line.memberName,
    orderedQuantity: line.orderedQuantity,
    orderedTotalCents: line.orderedTotalCents,
    unitPriceCents: line.unitPriceCents,
    actualQuantity: line.actualQuantity ?? line.orderedQuantity,
    actualTotalCents: line.actualTotalCents ?? line.orderedTotalCents,
  };
}

function currentActuals(line: OrderLine): Actuals {
  return { actualQuantity: line.actualQuantity, actualTotalCents: line.actualTotalCents, weighedKg: line.weighedKg ?? null };
}

function sameActuals(left: Actuals, right: Actuals): boolean {
  return left.actualQuantity === right.actualQuantity && left.actualTotalCents === right.actualTotalCents &&
    (left.weighedKg ?? null) === (right.weighedKg ?? null);
}

function summarize(state: DeliveryState, changes: LineChange[], undoOf?: string): DeliveryPlan | DeliveryError {
  if (changes.length === 0) return { ok: false, error: "invalid" };
  const afterByLine = new Map(changes.map((change) => [change.orderLineId, change.after]));
  const changedMembers = new Map<string, DeliveryMember>();
  for (const line of state.lines) {
    if (!afterByLine.has(line.orderLineId) || changedMembers.has(line.memberId)) continue;
    changedMembers.set(line.memberId, {
      memberId: line.memberId,
      memberName: line.memberName,
      previousTotalCents: 0,
      nextTotalCents: 0,
      deltaCents: 0,
    });
  }
  for (const line of state.lines) {
    const member = changedMembers.get(line.memberId);
    if (!member) continue;
    const before = line.actualTotalCents ?? line.orderedTotalCents;
    const after = afterByLine.get(line.orderLineId);
    member.previousTotalCents += before;
    member.nextTotalCents += after ? after.actualTotalCents ?? line.orderedTotalCents : before;
  }
  for (const fee of state.fees) {
    const member = changedMembers.get(fee.memberId);
    if (!member) continue;
    member.previousTotalCents -= fee.cents;
    member.nextTotalCents -= fee.cents;
  }
  const members = [...changedMembers.values()];
  // Per account and person: on a card cycle the difference goes back to the
  // card of who paid, even inside a family.
  const corrections = new Map<string, Correction>();
  for (const line of state.lines) {
    const after = afterByLine.get(line.orderLineId);
    if (!after) continue;
    const sourceId = line.sourceId ?? null;
    const key = JSON.stringify([line.memberId, sourceId]);
    const correction = corrections.get(key) ?? { memberId: line.memberId, sourceId, deltaCents: 0 };
    correction.deltaCents += (line.actualTotalCents ?? line.orderedTotalCents) - (after.actualTotalCents ?? line.orderedTotalCents);
    corrections.set(key, correction);
  }
  let creditCents = 0;
  let chargeCents = 0;
  for (const member of members) {
    member.deltaCents = member.previousTotalCents - member.nextTotalCents;
    if (!Number.isSafeInteger(member.previousTotalCents) || !Number.isSafeInteger(member.nextTotalCents) ||
        Math.abs(member.deltaCents) > MAX_LEDGER_CENTS) return { ok: false, error: "invalid" };
    creditCents += Math.max(member.deltaCents, 0);
    chargeCents += Math.max(-member.deltaCents, 0);
  }
  const snapshot = hash([deliverySnapshot(state), changes, undoOf]);
  return {
    changes,
    corrections: [...corrections.values()].filter((c) => c.deltaCents !== 0),
    undoOf,
    preview: { snapshot, affectedOrders: members.length, affectedLines: changes.length, creditCents, chargeCents, members },
  };
}

export function planDelivery(state: DeliveryState, input: readonly DeliveryChange[]): DeliveryPlan | DeliveryError {
  if (!deliveryAvailable(state)) return { ok: false, error: "unavailable" };
  if (!Array.isArray(input) || input.length === 0 || input.length > state.lines.length) {
    return { ok: false, error: "invalid" };
  }
  const lines = new Map(state.lines.map((line) => [line.orderLineId, line]));
  const seen = new Set<string>();
  const changes: LineChange[] = [];
  for (const change of input) {
    if (!change || typeof change.orderLineId !== "string" || seen.has(change.orderLineId)) {
      return { ok: false, error: "invalid" };
    }
    const line = lines.get(change.orderLineId);
    const { actualQuantity, actualTotalCents } = change;
    if (!line || !Number.isFinite(actualQuantity) || actualQuantity < 0 || actualQuantity > MAX_ACTUAL_QUANTITY ||
        actualQuantity > line.orderedQuantity || Number(actualQuantity.toFixed(3)) !== actualQuantity ||
        !Number.isSafeInteger(actualTotalCents) || actualTotalCents < 0 || actualTotalCents > line.orderedTotalCents ||
        (actualQuantity === 0 && actualTotalCents !== 0)) {
      return { ok: false, error: "invalid" };
    }
    seen.add(change.orderLineId);
    const displayed = displayDeliveryLine(line);
    if (displayed.actualQuantity === actualQuantity && displayed.actualTotalCents === actualTotalCents) continue;
    const after = actualQuantity === line.orderedQuantity && actualTotalCents === line.orderedTotalCents
      ? { actualQuantity: null, actualTotalCents: null, weighedKg: null }
      : { actualQuantity, actualTotalCents, weighedKg: null };
    changes.push({ orderLineId: line.orderLineId, before: currentActuals(line), after });
  }
  changes.sort((a, b) => a.orderLineId.localeCompare(b.orderLineId));
  return summarize(state, changes);
}

/** What each weighed line costs; a line sent back to null is as ordered again. */
export function planWeighing(state: DeliveryState, input: readonly WeighingChange[]): DeliveryPlan | DeliveryError {
  if (!weighingAvailable(state)) return { ok: false, error: "unavailable" };
  if (!Array.isArray(input) || input.length === 0 || input.length > state.lines.length) {
    return { ok: false, error: "invalid" };
  }
  const lines = new Map(state.lines.map((line) => [line.orderLineId, line]));
  const seen = new Set<string>();
  const changes: LineChange[] = [];
  for (const change of input) {
    const line = change ? lines.get(change.orderLineId) : undefined;
    if (!line?.expectedKg || seen.has(line.orderLineId)) return { ok: false, error: "invalid" };
    seen.add(line.orderLineId);
    const { kg } = change;
    let after: Actuals = { actualQuantity: null, actualTotalCents: null, weighedKg: null };
    if (kg !== null) {
      if (!Number.isFinite(kg) || kg < 0 || kg > MAX_WEIGHED_KG || Number(kg.toFixed(3)) !== kg) {
        return { ok: false, error: "invalid" };
      }
      const cents = weighedCostCents(
        { unitPriceCents: line.unitPriceCents, pricePerKg: line.pricePerKg ?? null, expectedKg: line.expectedKg },
        kg,
      );
      if (!(cents <= MAX_LEDGER_CENTS)) return { ok: false, error: "invalid" };
      after = { actualQuantity: kg === 0 ? 0 : line.orderedQuantity, actualTotalCents: cents, weighedKg: kg };
    }
    const before = currentActuals(line);
    if (!sameActuals(before, after)) changes.push({ orderLineId: line.orderLineId, before, after });
  }
  changes.sort((a, b) => a.orderLineId.localeCompare(b.orderLineId));
  const plan = summarize(state, changes);
  return "error" in plan ? plan : { ...plan, weighing: true };
}

export function undoableDeliveryId(state: DeliveryState): string | null {
  const latest = state.latestAdjustment;
  if (!weighingAvailable(state) || latest?.action !== "cycle_delivery_adjusted") return null;
  const lines = new Map(state.lines.map((line) => [line.orderLineId, line]));
  const untouched = latest.payload.changes.every((change) => {
    const line = lines.get(change.orderLineId);
    return line && line.revision === latest.payload.lineRevision && sameActuals(line, change.after);
  });
  return untouched ? latest.id : null;
}

export function planDeliveryUndo(state: DeliveryState, adjustmentId: string): DeliveryPlan | DeliveryError {
  if (!weighingAvailable(state)) return { ok: false, error: "unavailable" };
  if (!adjustmentId || undoableDeliveryId(state) !== adjustmentId || !state.latestAdjustment) {
    return { ok: false, error: "stale" };
  }
  const changes = state.latestAdjustment.payload.changes.map((change) => ({
    orderLineId: change.orderLineId,
    before: change.after,
    after: change.before,
  }));
  const plan = summarize(state, changes, adjustmentId);
  const accounts = state.latestAdjustment.accounts;
  if (!accounts?.length || "error" in plan) return plan;
  // Reverse exactly what was credited, including legacy corrections that
  // used a different account. Multiple recipients may since have merged.
  const totals = new Map<string, DeliveryMember>();
  for (const account of accounts) {
    const previous = plan.preview.members.find(m => m.memberId === account.memberId)?.previousTotalCents ?? 0;
    const delta = (totals.get(account.memberId)?.deltaCents ?? 0) - account.deltaCents;
    totals.set(account.memberId, { memberId: account.memberId, memberName: account.memberName,
      previousTotalCents: previous, nextTotalCents: previous - delta, deltaCents: delta });
  }
  const members = [...totals.values()];
  const corrections = accounts
    .map(({ memberId, sourceId, deltaCents }) => ({ memberId, sourceId: sourceId ?? null, deltaCents: -deltaCents }))
    .filter((c) => c.deltaCents !== 0);
  return { ...plan, corrections, preview: { ...plan.preview, members, affectedOrders: members.length,
    chargeCents: members.reduce((n, m) => n + Math.max(0, -m.deltaCents), 0),
    creditCents: members.reduce((n, m) => n + Math.max(0, m.deltaCents), 0) } };
}
