import { createHash } from "node:crypto";

export type DeliveryChange = {
  orderLineId: string;
  actualQuantity: number;
  actualTotalCents: number;
};

export type DeliveryError = { ok: false; error: "invalid" | "stale" | "unavailable" };

type OrderLine = {
  orderLineId: string;
  productId: string;
  productName: string;
  unit: string | null;
  memberId: string;
  memberName: string;
  orderedBy?: string;
  orderedQuantity: number;
  unitPriceCents: number;
  orderedTotalCents: number;
  actualQuantity: number | null;
  actualTotalCents: number | null;
  revision: string;
};

type Actuals = Pick<OrderLine, "actualQuantity" | "actualTotalCents">;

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
  revision: string;
  lines: OrderLine[];
  fees: { entryId: string; memberId: string; cents: number }[];
  latestAdjustment: { id: string; action: string; accounts?: Pick<DeliveryMember, "memberId" | "memberName" | "deltaCents">[] | null; payload: DeliveryAudit } | null;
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
  preview: DeliveryPreview;
  undoOf?: string;
};

// Orders and ledger amounts are numeric(10, 2), represented here in cents.
const MAX_LEDGER_CENTS = 9_999_999_999;
const MAX_ACTUAL_QUANTITY = 9_999_999.999;

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function deliverySnapshot(state: DeliveryState): string {
  return hash(state);
}

export function deliveryAvailable(state: DeliveryState): boolean {
  return state.status === "closed" && state.paymentMode === "wallet" && !state.completed;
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
  return { actualQuantity: line.actualQuantity, actualTotalCents: line.actualTotalCents };
}

function sameActuals(left: Actuals, right: Actuals): boolean {
  return left.actualQuantity === right.actualQuantity && left.actualTotalCents === right.actualTotalCents;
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
      ? { actualQuantity: null, actualTotalCents: null }
      : { actualQuantity, actualTotalCents };
    changes.push({ orderLineId: line.orderLineId, before: currentActuals(line), after });
  }
  changes.sort((a, b) => a.orderLineId.localeCompare(b.orderLineId));
  return summarize(state, changes);
}

export function undoableDeliveryId(state: DeliveryState): string | null {
  const latest = state.latestAdjustment;
  if (!deliveryAvailable(state) || latest?.action !== "cycle_delivery_adjusted") return null;
  const lines = new Map(state.lines.map((line) => [line.orderLineId, line]));
  const untouched = latest.payload.changes.every((change) => {
    const line = lines.get(change.orderLineId);
    return line && line.revision === latest.payload.lineRevision && sameActuals(line, change.after);
  });
  return untouched ? latest.id : null;
}

export function planDeliveryUndo(state: DeliveryState, adjustmentId: string): DeliveryPlan | DeliveryError {
  if (!deliveryAvailable(state)) return { ok: false, error: "unavailable" };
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
    totals.set(account.memberId, { ...account, previousTotalCents: previous,
      nextTotalCents: previous - delta, deltaCents: delta });
  }
  const members = [...totals.values()];
  return { ...plan, preview: { ...plan.preview, members, affectedOrders: members.length,
    chargeCents: members.reduce((n, m) => n + Math.max(0, -m.deltaCents), 0),
    creditCents: members.reduce((n, m) => n + Math.max(0, m.deltaCents), 0) } };
}
