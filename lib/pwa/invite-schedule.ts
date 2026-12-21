// When the app invites a member to install it or to turn on phone alerts. Pure:
// components/install-prompt.tsx and components/push-invite.tsx keep the state
// in this browser (localStorage), so nothing is stored on the server.
//
// A "later" hides the invite for 14 days and it comes back at most twice; a
// "never" hides it for good. The install banner also waits for the second visit.

export const INVITE_SNOOZE_DAYS = 14;
export const INVITE_MAX_RETURNS = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export type InviteState = {
  /** How many times the member said "later". */
  snoozes: number;
  /** Not before this time (ms since epoch). */
  until: number;
  never: boolean;
  /** Visits seen in this browser (one per tab session). */
  visits: number;
  /** The last round (first offer, then each return) already counted as shown. */
  counted: number;
};

export const EMPTY_INVITE: InviteState = { snoozes: 0, until: 0, never: false, visits: 0, counted: 0 };

export function parseInvite(raw: string | null): InviteState {
  if (!raw) return EMPTY_INVITE;
  try {
    const v = JSON.parse(raw) as Partial<InviteState>;
    const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
    return { snoozes: num(v.snoozes), until: num(v.until), never: v.never === true, visits: num(v.visits), counted: num(v.counted) };
  } catch {
    return EMPTY_INVITE;
  }
}

export function snooze(state: InviteState, now: number): InviteState {
  return { ...state, snoozes: state.snoozes + 1, until: now + INVITE_SNOOZE_DAYS * DAY_MS };
}

export function refuse(state: InviteState): InviteState {
  return { ...state, never: true };
}

/** The current round (1 for the first offer) when it is not counted as shown yet, else null. */
export function uncountedRound(state: InviteState): number | null {
  const round = state.snoozes + 1;
  return state.counted >= round ? null : round;
}

export function recordVisit(state: InviteState): InviteState {
  return { ...state, visits: state.visits + 1 };
}

/** `minVisits`: 2 for the install banner (never on the first visit), 1 otherwise. */
export function inviteVisible(state: InviteState, now: number, minVisits = 1): boolean {
  if (state.never) return false;
  if (state.snoozes > INVITE_MAX_RETURNS) return false;
  if (state.visits < minVisits) return false;
  return now >= state.until;
}
