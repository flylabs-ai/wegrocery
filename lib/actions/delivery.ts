"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { actionErrorMessage } from "@/lib/action-error";
import {
  deliveryAvailable,
  deliverySnapshot,
  displayDeliveryLine,
  planDelivery,
  planDeliveryUndo,
  undoableDeliveryId,
  type DeliveryChange,
  type DeliveryError,
  type DeliveryPreview,
  type DeliveryState,
} from "@/lib/admin/delivery";
import { commitDelivery, deliveryWasApplied, readDeliveryState } from "@/lib/admin/delivery-store";
import { managesCycle, requireCycleManager } from "@/lib/auth/manager";
import { getDb } from "@/lib/db/client";
import { deliveryNotice } from "@/lib/i18n/delivery";
import { getMemberEmails, prepareNotificationBatch } from "@/lib/notifications/dispatch";
import { reportError } from "@/lib/observability";

type PreviewResult = { ok: true; preview: DeliveryPreview } | DeliveryError;
type ApplyResult = { ok: true; adjustmentId: string } | DeliveryError;
type Command = { changes: readonly DeliveryChange[] } | { undoOf: string };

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
    const emails = await getMemberEmails(db, result.preview.members.map((member) => member.memberId));
    const notices = await prepareNotificationBatch(db, result.preview.members.map((member) => ({
      memberId: member.memberId,
      email: emails.get(member.memberId),
      cycleTitle: state.title,
      href: `/storico?cycleId=${encodeURIComponent(cycleId)}`,
      ...deliveryNotice(Boolean(result.undoOf), member.deltaCents, member.nextTotalCents),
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
