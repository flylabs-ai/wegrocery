import { describe, expect, it } from "vitest";
import { USAGE_EVENTS } from "@/lib/usage/events";
import type { WeGroceryInstanceStats } from "./collect";
import { toFlyLabsStats } from "./envelope";

const legacy: WeGroceryInstanceStats = {
  version: "1.31.0",
  generatedAt: "2026-10-17T10:00:00.000Z",
  installedAt: "2026-07-11T08:00:00.000Z",
  members: { active: 40, admins: 3, total: 52 },
  cycles: { total: 30, open: 1, lastClosedAt: "2026-10-12T21:59:00.000Z" },
  ordersLast30Days: 61,
  databaseBytes: 12_345_678,
  paymentMode: "wallet",
  config: [{ id: "database", status: "ok" }],
  pendingMigrations: [],
  setupCompleted: true,
};

describe("toFlyLabsStats", () => {
  it("answers the kit's envelope with WeGrocery's counts by name", () => {
    expect(toFlyLabsStats(legacy)).toEqual({
      app: "wegrocery",
      version: "1.31.0",
      generatedAt: "2026-10-17T10:00:00.000Z",
      installedAt: "2026-07-11T08:00:00.000Z",
      databaseBytes: 12_345_678,
      counts: { activeMembers: 40, admins: 3, members: 52, cycles: 30, openCycles: 1, ordersLast30Days: 61 },
      config: [{ id: "database", status: "ok" }],
      pendingMigrations: [],
      lastClosedAt: "2026-10-12T21:59:00.000Z",
      paymentMode: "wallet",
      setupCompleted: true,
    });
  });

  it("adds only a push state and anonymous daily totals for the Console", () => {
    const result = toFlyLabsStats({ ...legacy, push: "simulated", pushToday: { push_simulated: 2 } });
    const base = toFlyLabsStats(legacy);
    expect(result).toEqual({
      ...base,
      push: "simulated",
      counts: { ...base.counts, pushSimulatedToday: 2 },
    });
  });

  it("adds 7-day totals of the installed-app and push counters", () => {
    const result = toFlyLabsStats({
      ...legacy,
      pushLast7Days: { pwa_launch_standalone: 120, pwa_launch_browser: 40, push_device_on: 5, push_simulated: 9 },
    });
    const base = toFlyLabsStats(legacy);
    expect(result.counts).toEqual({
      ...base.counts,
      pwaLaunchStandalone7d: 120,
      pwaLaunchBrowser7d: 40,
      pushDeviceOn7d: 5,
    });
  });

  it("adds the 30-day invite totals, zeros included, within the 40 counts the Console accepts", () => {
    const totals = { invite_install_shown: 12, invite_push_accepted: 3 };
    const { counts } = toFlyLabsStats({ ...legacy, invitesLast30Days: totals });
    expect(counts).toEqual({
      ...toFlyLabsStats(legacy).counts,
      inviteInstallShown30d: 12,
      inviteInstallAccepted30d: 0,
      inviteInstallLater30d: 0,
      inviteInstallNever30d: 0,
      invitePushShown30d: 0,
      invitePushAccepted30d: 3,
      invitePushLater30d: 0,
      invitePushNever30d: 0,
    });

    const every = Object.fromEntries(USAGE_EVENTS.map((name) => [name, 1]));
    const full = toFlyLabsStats({ ...legacy, pushToday: every, pushLast7Days: every, invitesLast30Days: every });
    expect(Object.keys(full.counts).length).toBeLessThanOrEqual(40);
  });

  it("keeps every count a finite number", () => {
    expect(Object.values(toFlyLabsStats(legacy).counts).every(Number.isFinite)).toBe(true);
  });
});
