// Pure helper for the "pickup changed" notice: decides whether saving a cycle
// moved its pickup (first or second day, or their end times), or confirmed a
// pickup that was "da confermare", and writes the notice. Kept side-effect-free so it can be unit tested; the DB reads and the
// dispatch live in adminUpdateCycle (lib/actions/admin.ts).

import { t } from "@/lib/i18n";
import { formatPickupsLong } from "@/lib/i18n/deadline";

export type CyclePickup = {
  pickupDate: Date | null;
  pickupEndTime: string | null;
  pickup2Date: Date | null;
  pickup2EndTime: string | null;
  /** "Ritiro da confermare" (drizzle/0050_pickup_tentative.sql); absent = confirmed. */
  pickupTentative?: boolean;
};

/** "confirmed": the same pickup, no longer "da confermare". */
export type PickupChange = "added" | "changed" | "removed" | "confirmed";

// A second pickup without a first one is not shown anywhere (formatPickupsLong),
// so it does not count as a pickup either.
function slots(p: CyclePickup): string[] {
  return formatPickupsLong(
    p.pickupDate ? { date: p.pickupDate, endTime: p.pickupEndTime } : null,
    p.pickup2Date ? { date: p.pickup2Date, endTime: p.pickup2EndTime } : null,
  );
}

/**
 * What a save did to the pickup, as members read it: null when the pickup
 * reads the same (no change, or an edit that does not show, like an end time
 * on a day with no hours). Compared on the formatted text on purpose: the
 * notice is worth sending only when what the member sees has changed.
 */
export function pickupChange(before: CyclePickup, after: CyclePickup): PickupChange | null {
  const was = slots(before);
  const now = slots(after);
  if (was.join("\n") === now.join("\n")) {
    // The members were told it might move: that it will not is news too.
    return now.length > 0 && before.pickupTentative && !after.pickupTentative ? "confirmed" : null;
  }
  if (was.length === 0) return "added";
  if (now.length === 0) return "removed";
  return "changed";
}

/**
 * Whether a save that changed the pickup tells the members who ordered. The
 * admin's choice in the form wins; without one (any other caller) a pickup
 * still "da confermare" stays quiet, since it may move again, and a confirmed
 * one is announced.
 */
export function shouldNotifyPickup(after: Pick<CyclePickup, "pickupTentative">, choice?: boolean): boolean {
  return choice ?? !after.pickupTentative;
}

/** Title, body and (email only) key facts of the notice, or null when the pickup did not change. */
export function pickupNotice(
  cycleTitle: string,
  before: CyclePickup,
  after: CyclePickup,
): { title: string; cycleTitle: string; body: string; emailBody?: string; facts: string[] } | null {
  const change = pickupChange(before, after);
  if (!change) return null;
  const s = t.notificationsServer;
  const f = s.facts;
  const now = slots(after).join("; ");
  switch (change) {
    case "added":
      return { title: s.pickupAddedTitle, cycleTitle, body: s.pickupAddedBody(now), facts: [`${f.pickup}: ${now}`] };
    case "removed":
      return { title: s.pickupChangedTitle, cycleTitle, body: s.pickupRemovedBody(), facts: [] };
    case "confirmed":
      return { title: s.pickupConfirmedTitle, cycleTitle, body: s.pickupConfirmedBody(now), facts: [`${f.pickup}: ${now}`] };
    case "changed":
      return {
        title: s.pickupChangedTitle, cycleTitle,
        body: s.pickupChangedBody(now, slots(before).join("; ")),
        emailBody: s.pickupChangedEmailBody(slots(before).join("; ")),
        facts: [`${f.newPickup}: ${now}`],
      };
  }
}
