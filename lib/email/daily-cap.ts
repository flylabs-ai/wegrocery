import { incrementWindow } from "@/lib/auth/email-caps";
import { getDb } from "@/lib/db/client";

export type MailPriority = "auth" | "normal";

function limit(value: string | undefined, fallback: number) {
  return value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : fallback;
}

export function mailDay(now: Date) {
  return `mail-day:${now.toISOString().slice(0, 10)}`;
}

export function granted(countAfter: number, requested: number, ceiling: number, priority: MailPriority) {
  if (priority === "auth") return requested;
  const before = countAfter - requested;
  return Math.max(0, Math.min(requested, ceiling - before));
}

export async function reserveMail(requested: number, priority: MailPriority = "normal") {
  if (!requested) return 0;
  const ceiling = limit(process.env.MAIL_DAILY_CAP, 100) - limit(process.env.MAIL_LOGIN_RESERVE, 10);
  let allowed: number;
  try {
    const count = await incrementWindow(getDb(), mailDay(new Date()), 86400, requested);
    allowed = granted(count, requested, ceiling, priority);
  } catch {
    // A counter outage must not lock members out.
    allowed = priority === "auth" ? requested : 0;
    console.warn("[email] counter unavailable", { priority, skipped: requested - allowed });
    return allowed;
  }
  if (allowed < requested) console.warn("[email] daily cap", { priority, skipped: requested - allowed });
  return allowed;
}
