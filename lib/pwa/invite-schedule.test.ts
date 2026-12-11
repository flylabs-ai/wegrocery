import { describe, expect, it } from "vitest";
import { EMPTY_INVITE, inviteVisible, parseInvite, recordVisit, refuse, snooze } from "./invite-schedule";

const DAY = 24 * 60 * 60 * 1000;
const seen = recordVisit(EMPTY_INVITE);

describe("invite schedule", () => {
  it("waits for the second visit when asked", () => {
    expect(inviteVisible(seen, 0, 2)).toBe(false);
    expect(inviteVisible(recordVisit(seen), 0, 2)).toBe(true);
    expect(inviteVisible(seen, 0)).toBe(true);
  });

  it("hides for 14 days after later, and comes back at most twice", () => {
    let state = seen;
    for (let round = 0; round < 3; round++) {
      expect(inviteVisible(state, round * 15 * DAY)).toBe(true);
      state = snooze(state, round * 15 * DAY);
      expect(inviteVisible(state, round * 15 * DAY + 13 * DAY)).toBe(false);
    }
    expect(state.snoozes).toBe(3);
    expect(inviteVisible(state, 1000 * DAY)).toBe(false);
  });

  it("never means never", () => {
    expect(inviteVisible(refuse(seen), 1000 * DAY)).toBe(false);
  });

  it("reads broken storage as empty", () => {
    expect(parseInvite(null)).toEqual(EMPTY_INVITE);
    expect(parseInvite("{oops")).toEqual(EMPTY_INVITE);
    expect(parseInvite('{"snoozes":-1,"never":"x"}')).toEqual(EMPTY_INVITE);
    expect(parseInvite(JSON.stringify(snooze(seen, 5)))).toEqual(snooze(seen, 5));
  });
});
