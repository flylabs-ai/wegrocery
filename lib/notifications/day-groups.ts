import { t } from "@/lib/i18n";
import { formatDate, formatTime } from "@/lib/i18n/format";
import { utcToZonedLocalInput } from "@/lib/i18n/zoned-time";

// The notification list grouped by day in the app's time zone: "Oggi",
// "Ieri", then "lunedì 6 ottobre". Items keep their order (newest first).

const DAY_MS = 86_400_000;

function dayKey(d: Date): string {
  return utcToZonedLocalInput(d).slice(0, 10);
}

export function groupByDay<T extends { createdAt: Date }>(items: T[], now: Date): { key: string; label: string; items: T[] }[] {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - DAY_MS));
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const key = dayKey(item.createdAt);
    const last = groups[groups.length - 1];
    if (last?.key === key) {
      last.items.push(item);
      continue;
    }
    const label =
      key === today
        ? t.notifications.today
        : key === yesterday
          ? t.notifications.yesterday
          : formatDate(item.createdAt, { weekday: "long", day: "numeric", month: "long" });
    groups.push({ key, label, items: [item] });
  }
  return groups;
}

/** "22:00" today, "Ieri 22:00", else "4 dic, 08:00": when, in a list that is not split by day. */
export function shortWhen(d: Date, now: Date): string {
  const key = dayKey(d);
  const time = formatTime(d);
  if (key === dayKey(now)) return time;
  if (key === dayKey(new Date(now.getTime() - DAY_MS))) return `${t.notifications.yesterday} ${time}`;
  return `${formatDate(d, { day: "numeric", month: "short" })}, ${time}`;
}

export type CycleGroup<T> = { key: string; cycleId: string | null; label: string | null; items: T[]; unread: number };

/**
 * The same list split by cycle: the cycle with the newest notification first,
 * each cycle's notifications newest first, those about no cycle last.
 */
export function groupByCycle<T extends { cycleId: string | null; cycleTitle: string | null; readAt: Date | null }>(items: T[]): CycleGroup<T>[] {
  const groups = new Map<string, CycleGroup<T>>();
  for (const item of items) {
    const known = item.cycleId !== null && item.cycleTitle !== null;
    const key = known ? item.cycleId! : "other";
    let g = groups.get(key);
    if (!g) {
      g = { key, cycleId: known ? item.cycleId : null, label: known ? item.cycleTitle : null, items: [], unread: 0 };
      groups.set(key, g);
    }
    g.items.push(item);
    if (!item.readAt) g.unread += 1;
  }
  const all = [...groups.values()];
  return [...all.filter((g) => g.cycleId !== null), ...all.filter((g) => g.cycleId === null)];
}
