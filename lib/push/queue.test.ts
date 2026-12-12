import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredPreferenceRow } from "@/lib/notifications/categories";
import { bookNotificationPushes } from "./notification-queue";
import { bookDraftReminderPushes, draftReminderEventKey, processPushQueue, type QueueDeps } from "./queue";

const now = new Date("2031-06-01T09:00:00Z");
const expiry = new Date("2031-06-01T21:00:00Z");
const dialect = new PgDialect();

function fakeDb(preferences: Array<StoredPreferenceRow & { memberId: string }> = []) {
  const where = vi.fn().mockResolvedValue(preferences);
  const execute = vi.fn();
  const db = { execute, select: () => ({ from: () => ({ where }) }) } as unknown as Parameters<typeof processPushQueue>[0];
  return { db, execute };
}

function queueDeps(): QueueDeps {
  return {
    send: vi.fn<QueueDeps["send"]>(async () => ({ outcome: "simulated", code: null })),
    topic: (key) => key,
    payload: () => ({ title: "Test", body: "Draft", url: "/ordine", schemaVersion: 1 }),
    notificationPayload: () => ({ title: "Test", body: "Notice", url: "/notifiche", schemaVersion: 1 }),
    clock: () => now.getTime(),
  };
}

describe("App preference for phone notifications", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses the holder's draft App default in the booking and resume statements", async () => {
    const booking = dialect.sqlToQuery(bookDraftReminderPushes(sql`reserved`, now));
    expect(booking.sql).toMatch(/COALESCE\(\(SELECT app_enabled FROM notification_preferences\s+WHERE member_id = r\.member_id AND category = \$\d+\),\s+\$\d+\)/);
    expect(booking.params).toContain(true);

    const { db, execute } = fakeDb();
    execute.mockResolvedValueOnce({ rows: [{
      event_key: draftReminderEventKey("cycle", "holder"),
      subscription_id: "holder-phone",
      attempts: 2,
      expires_at: expiry,
    }] }).mockResolvedValue({ rows: [] });
    const deps = queueDeps();
    expect(await processPushQueue(db, now, deps)).toMatchObject({ claimed: 1, skipped: 1 });
    const resume = dialect.sqlToQuery(execute.mock.calls[1][0]);
    expect(resume.sql).toMatch(/COALESCE\(\(SELECT app_enabled FROM notification_preferences\s+WHERE member_id = j\.member_id AND category = \$\d+\),\s+\$\d+\)/);
    expect(resume.params).toContain(true);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("books no push for a legacy App opt-out even with an in-app notice", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "synthetic");
    const { db, execute } = fakeDb([{
      memberId: "person", category: "cycle_opened", appEnabled: false, emailEnabled: true,
    }]);
    expect(await bookNotificationPushes(db, [{ notificationId: "notice", memberId: "person", type: "cycle_opened" }], now)).toBe(0);
    expect(execute).not.toHaveBeenCalled();
  });

  it("checks each relative's effective preferences when resuming queued notices", async () => {
    const { db, execute } = fakeDb([
      { memberId: "holder", category: "cycles", appEnabled: false, emailEnabled: false },
      { memberId: "relative-off", category: "cycle_opened", appEnabled: false, emailEnabled: true },
    ]);
    const notices = ["relative-off", "relative-default"].map((id) => ({
      event_key: `notification:${id}`, subscription_id: `${id}-phone`, person_id: id,
      attempts: 2, expires_at: expiry, type: "cycle_opened", title: "New cycle",
      href: "/ordine", household_of: "holder",
    }));
    execute
      .mockResolvedValueOnce({ rows: notices })
      .mockResolvedValueOnce({ rows: notices })
      .mockResolvedValueOnce({ rows: notices.map(({ person_id }) => ({ person_id, category: "cycles" })) })
      .mockResolvedValue({ rows: [] });

    const deps = queueDeps();
    expect(await processPushQueue(db, now, deps)).toMatchObject({ claimed: 2, simulated: 1, skipped: 1 });
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.send).toHaveBeenCalledWith(
      expect.objectContaining({ personId: "relative-default" }),
      expect.anything(),
      expect.anything(),
    );
    expect(dialect.sqlToQuery(execute.mock.calls[3][0]).params).toContain("skipped");
  });
});
