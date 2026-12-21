"use server";

import { revalidatePath } from "next/cache";
import { requireOrderManager } from "@/lib/auth/session";
import { managesCycle } from "@/lib/auth/manager";
import { ACCESS_LEVELS } from "@/lib/roles";
import { getDb } from "@/lib/db/client";
import { actionErrorMessage } from "@/lib/action-error";
import { completionText } from "@/lib/i18n/cycle-completion";
import { t } from "@/lib/i18n";
import { recordDecision, type Decision } from "@/lib/admin/cycle-completion";

export async function decideDelivery(decision: Decision) {
  try {
    const manager = await requireOrderManager();
    const levels = ACCESS_LEVELS.filter(level => managesCycle(manager, level));
    const saved = await recordDecision(getDb(), decision, manager.email, levels);
    revalidatePath("/admin");
    return saved ? { ok: true } : { error: completionText.stale };
  } catch (error) {
    return { error: actionErrorMessage(error, t.errors.genericError, "decideDelivery") };
  }
}
