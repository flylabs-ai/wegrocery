import { recordPushClientUsage } from "@/lib/actions/push-usage";
import { isIOS } from "./install-hint";
import { parseInvite, recordVisit, uncountedRound, type InviteState } from "./invite-schedule";

// Browser side of lib/pwa/invite-schedule.ts. Private mode: reads give the
// empty state and writes are ignored, so an invite just comes back next time.

export type InviteKind = "install" | "push";
const KEY = (kind: InviteKind) => `wegrocery.invite.${kind}`;
const LEGACY_INSTALL_DISMISSED = "wegrocery.install-dismissed";
const VISIT_FLAG = "wegrocery.invite.visit";

export function readInviteRaw(kind: InviteKind): string {
  try {
    return window.localStorage.getItem(KEY(kind)) ?? "";
  } catch {
    return "";
  }
}

export function readInvite(kind: InviteKind): InviteState {
  return parseInvite(readInviteRaw(kind) || null);
}

export function writeInvite(kind: InviteKind, state: InviteState): void {
  try {
    window.localStorage.setItem(KEY(kind), JSON.stringify(state));
  } catch {
    // ignore
  }
}

type Outcome = "shown" | "accepted" | "later" | "never";

/** Adds one to an anonymous daily counter; a failure is ignored. */
export function recordInvite(kind: InviteKind, outcome: Outcome): void {
  void recordPushClientUsage(`invite_${kind}_${outcome}`).catch(() => {});
}

// Rounds being sent or already sent from this page.
const sentRounds = new Set<string>();

/** Call when an invite is on screen: counted once each time it is offered. */
export async function recordInviteShown(kind: InviteKind): Promise<void> {
  const round = uncountedRound(readInvite(kind));
  if (round === null || sentRounds.has(`${kind}:${round}`)) return;
  sentRounds.add(`${kind}:${round}`);
  try {
    await recordPushClientUsage(`invite_${kind}_shown`);
    // Marked only once it arrived: a member who leaves at once is counted next
    // time. Read again, because the invite may have been answered meanwhile.
    writeInvite(kind, { ...readInvite(kind), counted: round });
  } catch {
    sentRounds.delete(`${kind}:${round}`);
  }
}

// Safari never says that the app was added to the home screen. The installed
// app has its own empty storage, so its first visit there is the install.
function isFirstVisitOfIOSApp(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true &&
    isIOS(navigator.userAgent, navigator.maxTouchPoints) &&
    !readInviteRaw("install") &&
    !readInviteRaw("push")
  );
}

/** Counts this tab session once; also turns the old "dismissed" flag into one "later". */
export function countVisit(): void {
  try {
    if (window.sessionStorage.getItem(VISIT_FLAG) === "1") return;
    window.sessionStorage.setItem(VISIT_FLAG, "1");
  } catch {
    return;
  }
  const installedOnIOS = isFirstVisitOfIOSApp();
  for (const kind of ["install", "push"] as const) {
    let state = recordVisit(readInvite(kind));
    try {
      if (kind === "install" && window.localStorage.getItem(LEGACY_INSTALL_DISMISSED) === "1") {
        window.localStorage.removeItem(LEGACY_INSTALL_DISMISSED);
        state = { ...state, snoozes: 1, until: Date.now() + 14 * 24 * 60 * 60 * 1000 };
      }
    } catch {
      // ignore
    }
    writeInvite(kind, state);
  }
  // Without storage every visit would look like the first one: not counted.
  if (installedOnIOS && invitesEnabled() && readInviteRaw("install")) recordInvite("install", "accepted");
}

export function invitesEnabled(): boolean {
  return process.env.NEXT_PUBLIC_INVITE_MEMBERS !== "false";
}
