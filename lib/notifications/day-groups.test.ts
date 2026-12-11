import { describe, expect, it } from "vitest";
import { groupByCycle, groupByDay, shortWhen } from "./day-groups";

describe("groupByDay", () => {
  // Europe/Rome in summer is UTC+2: 23:30 UTC is already the next day there.
  const now = new Date("2026-10-08T10:00:00Z");
  const at = (iso: string, id: string) => ({ id, createdAt: new Date(iso) });

  it("labels today and yesterday and keeps the order", () => {
    const groups = groupByDay(
      [at("2026-10-08T09:00:00Z", "a"), at("2026-10-08T06:00:00Z", "b"), at("2026-10-07T12:00:00Z", "c"), at("2026-10-05T12:00:00Z", "d")],
      now,
    );
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
      [groups[2].label, ["d"]],
    ]);
    expect(groups[2].label).toMatch(/Mon/);
  });

  it("splits days in the app's time zone, not UTC", () => {
    const groups = groupByDay([at("2026-10-07T23:30:00Z", "late")], now);
    expect(groups[0].label).toBe("Today");
  });
});

describe("shortWhen", () => {
  const now = new Date("2026-10-08T10:00:00Z");
  it("gives the time today, Yesterday plus the time, else the date and the time", () => {
    expect(shortWhen(new Date("2026-10-08T09:00:00Z"), now)).toMatch(/^\d{2}:\d{2}$/);
    expect(shortWhen(new Date("2026-10-07T12:00:00Z"), now)).toMatch(/^Yesterday \d{2}:\d{2}$/);
    expect(shortWhen(new Date("2026-10-02T12:00:00Z"), now)).toMatch(/2.*, \d{2}:\d{2}$/);
  });
});

describe("groupByCycle", () => {
  const n = (id: string, cycleId: string | null, cycleTitle: string | null, read = false) => ({ id, cycleId, cycleTitle, readAt: read ? new Date() : null });
  it("puts the cycle with the newest notification first, counts the unread and leaves the others last", () => {
    const groups = groupByCycle([n("1", "b", "Beta"), n("2", null, null), n("3", "a", "Alfa", true), n("4", "b", "Beta", true), n("5", "a", "Alfa")]);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id), g.unread])).toEqual([
      ["Beta", ["1", "4"], 1],
      ["Alfa", ["3", "5"], 1],
      [null, ["2"], 1],
    ]);
  });
  it("treats a cycle that no longer exists as no cycle", () => {
    expect(groupByCycle([n("1", "gone", null)]).map((g) => g.cycleId)).toEqual([null]);
  });
});
