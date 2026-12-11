import { parseInvite, recordVisit, type InviteState } from "./invite-schedule";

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

/** Counts this tab session once; also turns the old "dismissed" flag into one "later". */
export function countVisit(): void {
  try {
    if (window.sessionStorage.getItem(VISIT_FLAG) === "1") return;
    window.sessionStorage.setItem(VISIT_FLAG, "1");
  } catch {
    return;
  }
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
}

export function invitesEnabled(): boolean {
  return process.env.NEXT_PUBLIC_INVITE_MEMBERS !== "false";
}
