"use server";

import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { actionErrorMessage } from "@/lib/action-error";
import {
  deliveryAvailable,
  deliverySnapshot,
  displayDeliveryLine,
  planDelivery,
  planDeliveryUndo,
  planWeighing,
  undoableDeliveryId,
  weighingAvailable,
  type DeliveryChange,
  type DeliveryError,
  type DeliveryPreview,
  type DeliveryState,
  type WeighingChange,
} from "@/lib/admin/delivery";
import { commitDelivery, deliveryWasApplied, readDeliveryState } from "@/lib/admin/delivery-store";
import { managesCycle, requireCycleManager } from "@/lib/auth/manager";
import { getDb } from "@/lib/db/client";
import { products } from "@/lib/db/schema";
import { deliveryNotice } from "@/lib/i18n/delivery";
import { weighingText } from "@/lib/i18n/weighings";
import { getMemberEmails, prepareNotificationBatch } from "@/lib/notifications/dispatch";
import { reportError } from "@/lib/observability";
import { readShortNames } from "@/lib/suppliers/short-names";
import { decodeUploadBase64 } from "@/lib/upload-limit";

type PreviewResult = { ok: true; preview: DeliveryPreview } | DeliveryError;
type ApplyResult = { ok: true; adjustmentId: string } | DeliveryError;
type Command = { changes: readonly DeliveryChange[] } | { weights: readonly WeighingChange[] } | { undoOf: string };

const unavailable = { ok: false, error: "unavailable" } as const;
const stale = { ok: false, error: "stale" } as const;

async function authorizedState(cycleId: string) {
  const manager = await requireCycleManager(cycleId);
  const db = getDb();
  const state = await readDeliveryState(db, cycleId);
  if (!state || !managesCycle(manager, state.accessLevel)) return null;
  return { db, state, manager };
}

function plan(state: DeliveryState, command: Command) {
  if ("weights" in command) return planWeighing(state, command.weights);
  return "undoOf" in command
    ? planDeliveryUndo(state, command.undoOf)
    : planDelivery(state, command.changes);
}

export async function getCycleDeliveryLines(cycleId: string): Promise<{
  ok: true;
  lines: ReturnType<typeof displayDeliveryLine>[];
  loadedSnapshot: string;
  latestAdjustmentId: string | null;
} | DeliveryError> {
  try {
    const context = await authorizedState(cycleId);
    if (!context || !deliveryAvailable(context.state)) return unavailable;
    return {
      ok: true,
      lines: context.state.lines.map(displayDeliveryLine),
      loadedSnapshot: deliverySnapshot(context.state),
      latestAdjustmentId: undoableDeliveryId(context.state),
    };
  } catch (error) {
    actionErrorMessage(error, "", "getCycleDeliveryLines");
    return unavailable;
  }
}

export type WeighingLine = {
  orderLineId: string;
  memberName: string;
  orderedQuantity: number;
  /** What the line costs as ordered, and now. */
  orderedTotalCents: number;
  currentTotalCents: number;
  unitPriceCents: number;
  weighedKg: number | null;
};

export type WeighingProduct = {
  productId: string;
  name: string;
  expectedKg: number;
  pricePerKg: number | null;
  lines: WeighingLine[];
};

/** The products paid by weight of a closed cycle, with who ordered them. */
export async function getCycleWeighings(cycleId: string): Promise<{
  ok: true;
  /** False once the cycle is completed or its card accounts are settled. */
  editable: boolean;
  products: WeighingProduct[];
  loadedSnapshot: string;
  latestAdjustmentId: string | null;
} | DeliveryError> {
  try {
    const context = await authorizedState(cycleId);
    if (!context || context.state.status !== "closed") return unavailable;
    const { state } = context;
    const weighed = new Map<string, WeighingProduct>();
    for (const line of state.lines) {
      if (!line.expectedKg) continue;
      const product = weighed.get(line.productId) ?? {
        productId: line.productId,
        name: line.productName,
        expectedKg: line.expectedKg,
        pricePerKg: line.pricePerKg ?? null,
        lines: [],
      };
      product.lines.push({
        orderLineId: line.orderLineId,
        memberName: line.orderedBy ?? line.memberName,
        orderedQuantity: line.orderedQuantity,
        orderedTotalCents: line.orderedTotalCents,
        currentTotalCents: line.actualTotalCents ?? line.orderedTotalCents,
        unitPriceCents: line.unitPriceCents,
        weighedKg: line.weighedKg ?? null,
      });
      weighed.set(line.productId, product);
    }
    for (const product of weighed.values()) product.lines.sort((a, b) => a.memberName.localeCompare(b.memberName));
    return {
      ok: true,
      editable: weighingAvailable(state),
      products: [...weighed.values()].sort((a, b) => a.name.localeCompare(b.name)),
      loadedSnapshot: deliverySnapshot(state),
      latestAdjustmentId: undoableDeliveryId(state),
    };
  } catch (error) {
    actionErrorMessage(error, "", "getCycleWeighings");
    return unavailable;
  }
}

/**
 * The kg in a supplier's file, for the lines paid by weight. It writes nothing:
 * they land in the fields of "Pesate", to be reviewed like typed ones.
 */
export async function readCycleWeightsFile(input: { cycleId: string; fileBase64: string; fileName?: string }): Promise<
  | { ok: true; weights: { orderLineId: string; kg: number }[]; unknown: string[]; farFromExpected: boolean }
  | { ok: false; error: string }
> {
  try {
    const context = await authorizedState(input.cycleId);
    if (!context || !weighingAvailable(context.state)) return { ok: false, error: weighingText.unavailable };
    const { state, db } = context;
    const { readWeightsFile } = await import("@/lib/csv/weights-file");
    const [labels, variants] = await Promise.all([
      readShortNames(db),
      db.select({ id: products.productId, name: products.name, variant: products.variant, kg: products.expectedWeightKg })
        .from(products).where(eq(products.cycleId, input.cycleId)),
    ]);
    const people = new Map(state.lines.map((line) => {
      const id = line.sourceId ?? line.memberId;
      return [id, { id, fullName: line.orderedBy ?? line.memberName, shortName: labels.get(id) }];
    }));
    const file = await readWeightsFile(
      decodeUploadBase64(input.fileBase64),
      input.fileName,
      input.cycleId,
      [...people.values()],
      variants.map((p) => ({ id: p.id, name: p.name, variant: p.variant, byWeight: p.kg !== null })),
    );
    if ("error" in file) return { ok: false, error: file.error };

    const weights: { orderLineId: string; kg: number }[] = [];
    const unknown = [...file.unknown];
    let far = 0;
    for (const { personId, productId, kg } of file.cells) {
      const line = state.lines.find((l) => l.productId === productId && (l.sourceId ?? l.memberId) === personId);
      if (!line?.expectedKg) {
        // Weighed for someone who had not ordered it.
        if (kg > 0) unknown.push([people.get(personId)?.fullName, variants.find((p) => p.id === productId)?.name].filter(Boolean).join(", "));
        continue;
      }
      const ratio = kg / (line.expectedKg * line.orderedQuantity);
      if (kg > 0 && (ratio > 1.5 || ratio < 0.5)) far++;
      weights.push({ orderLineId: line.orderLineId, kg });
    }
    if (weights.length === 0) return { ok: false, error: weighingText.fileNone };
    return { ok: true, weights, unknown: [...new Set(unknown)], farFromExpected: far * 2 > weights.length };
  } catch (error) {
    return { ok: false, error: actionErrorMessage(error, weighingText.unavailable, "readCycleWeightsFile") };
  }
}

async function preview(cycleId: string, command: Command, loadedSnapshot?: string): Promise<PreviewResult> {
  try {
    const context = await authorizedState(cycleId);
    if (!context) return unavailable;
    if (loadedSnapshot !== undefined && loadedSnapshot !== deliverySnapshot(context.state)) return stale;
    const result = plan(context.state, command);
    if ("error" in result) return result;
    return { ok: true, preview: result.preview };
  } catch (error) {
    actionErrorMessage(error, "", "previewCycleDelivery");
    return unavailable;
  }
}

export async function previewCycleDelivery(
  cycleId: string,
  changes: readonly DeliveryChange[],
  loadedSnapshot?: string,
): Promise<PreviewResult> {
  return preview(cycleId, { changes }, loadedSnapshot);
}

export async function previewCycleWeighings(
  cycleId: string,
  weights: readonly WeighingChange[],
  loadedSnapshot: string,
): Promise<PreviewResult> {
  return preview(cycleId, { weights }, loadedSnapshot);
}

export async function applyCycleWeighings(
  cycleId: string,
  weights: readonly WeighingChange[],
  snapshot: string,
): Promise<ApplyResult> {
  return apply(cycleId, { weights }, snapshot);
}

export async function previewCycleDeliveryUndo(cycleId: string, adjustmentId: string): Promise<PreviewResult> {
  return preview(cycleId, { undoOf: adjustmentId });
}

async function apply(cycleId: string, command: Command, snapshot: string): Promise<ApplyResult> {
  try {
    const context = await authorizedState(cycleId);
    if (!context) return unavailable;
    if (typeof snapshot !== "string" || !/^[a-f0-9]{64}$/.test(snapshot)) return stale;
    const { state, db, manager } = context;
    // Bind retries to the exact submitted command. A different command cannot
    // claim success by supplying the snapshot of an already committed one.
    const adjustmentId = `delivery_${createHash("sha256")
      .update(JSON.stringify([cycleId, snapshot, command])).digest("hex")}`;
    const success = { ok: true, adjustmentId } as const;
    if (await deliveryWasApplied(db, cycleId, adjustmentId)) return success;
    const result = plan(state, command);
    if ("error" in result) return result.error === "invalid" ? stale : result;
    if (result.preview.snapshot !== snapshot) return stale;
    // A weight that costs what was ordered is no news for the member.
    const told = result.preview.members.filter((member) => !result.weighing || member.deltaCents !== 0);
    const emails = await getMemberEmails(db, told.map((member) => member.memberId));
    const notices = await prepareNotificationBatch(db, told.map((member) => ({
      memberId: member.memberId,
      email: emails.get(member.memberId),
      cycleTitle: state.title,
      href: `/storico?cycleId=${encodeURIComponent(cycleId)}`,
      ...deliveryNotice({
        kind: result.undoOf ? "undone" : result.weighing ? "weighed" : "adjusted",
        card: state.paymentMode === "per_order",
        deltaCents: member.deltaCents,
        orderTotalCents: member.nextTotalCents,
      }),
    })), "order_adjusted", new Date(), adjustmentId);
    const committed = await commitDelivery(db, state, result, adjustmentId, manager.email, notices.appRows);
    if (!committed) return await deliveryWasApplied(db, cycleId, adjustmentId) ? success : stale;

    try {
      await notices.deliver();
    } catch (error) {
      reportError("cycleDeliveryNotice", error);
    }
    revalidatePath("/admin");
    revalidatePath("/storico");
    revalidatePath("/notifiche");
    revalidatePath("/");
    return success;
  } catch (error) {
    actionErrorMessage(error, "", "applyCycleDelivery");
    return unavailable;
  }
}

export async function applyCycleDelivery(
  cycleId: string,
  changes: readonly DeliveryChange[],
  snapshot: string,
): Promise<ApplyResult> {
  return apply(cycleId, { changes }, snapshot);
}

export async function undoCycleDelivery(cycleId: string, adjustmentId: string, snapshot: string): Promise<ApplyResult> {
  return apply(cycleId, { undoOf: adjustmentId }, snapshot);
}
