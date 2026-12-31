import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db/client";
import { cronAuthorized } from "@/lib/security/cron-auth";
import { completeReadyCycles } from "@/lib/cycles/auto-complete";
import { openDuePlannedCycles } from "@/lib/cycles/open-planned";

// Once a day, early in the morning (vercel.json, Vercel Cron, Hobby too):
// opens the planned cycles whose day has come (lib/cycles/open-planned.ts),
// then completes the card cycles with nothing left to do
// (lib/cycles/auto-complete.ts), in the same run so the database wakes once.
// Closed (404) without CRON_SECRET.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request.headers, process.env.CRON_SECRET)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const opened = await openDuePlannedCycles(getDb(), new Date());
    // One line per run, so the Vercel runtime logs show that it ran and what it did.
    console.info(`[auto_open] ok, opened ${opened.length}${opened.length > 0 ? `: ${opened.join(", ")}` : ""}`);
    if (opened.length > 0) {
      revalidatePath("/admin");
      revalidatePath("/");
      revalidatePath("/ordine");
      revalidatePath("/calendario");
      revalidatePath("/notifiche");
      revalidatePath("/gruppo");
    }
    const completed = await completeReadyCycles(getDb(), new Date());
    console.info(`[auto_complete] ok, completed ${completed.length}${completed.length > 0 ? `: ${completed.join(", ")}` : ""}`);
    if (completed.length > 0) revalidatePath("/admin");
    return Response.json({ ok: true, opened: opened.length, completed: completed.length });
  } catch (e) {
    console.error("[open_cycles] failed:", e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
