import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db/client";
import { dispatchNotification, dispatchWithBodies, prepareNotificationBatch } from "@/lib/notifications/dispatch";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { seedPushConsents, PUSH_DETAILS_PREFERENCE } from "./consents";
import { bookNotificationPushes, notificationEventKey } from "./notification-queue";
import { processPushQueue, type QueueDeps } from "./queue";
import { notificationPushPayload } from "./payload";
import { t } from "@/lib/i18n";
import { sendTestPush } from "./test-send";

// The "Telefono" channel on the real tables: a push follows its in-app notice
// to the devices of the person who left that group on. Fake sender, synthetic
// endpoints: no push service is called.
describeDb("notification pushes (Telefono channel)", () => {
  const scope = makeScope("pushnotice");
  const { sql } = scope;
  const now = new Date("2031-06-01T09:00:00Z");
  const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
  let other: string;

  beforeAll(async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "test-public-key");
    await scope.createMember();
    other = await scope.createExtraMember("other");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await scope.cleanup();
  });
  beforeEach(async () => {
    await sql`DELETE FROM push_subscriptions WHERE person_id IN (${scope.memberId}, ${other})`;
    await sql`DELETE FROM push_consents WHERE person_id IN (${scope.memberId}, ${other})`;
    await sql`DELETE FROM notifications WHERE member_id IN (${scope.memberId}, ${other})`;
    await sql`DELETE FROM notification_preferences WHERE member_id IN (${scope.memberId}, ${other})`;
  });

  async function device(personId: string, name: string): Promise<string> {
    const id = scope.id(`sub_${name}`);
    await sql`INSERT INTO push_subscriptions (subscription_id, person_id, endpoint, p256dh, auth)
      VALUES (${id}, ${personId}, ${`https://fcm.googleapis.com/fcm/send/${id}`}, ${keys.p256dh}, ${keys.auth})`;
    return id;
  }
  const consent = (personId: string, category: string, enabled: boolean) => sql`
    INSERT INTO push_consents (person_id, category, enabled) VALUES (${personId}, ${category}, ${enabled})
    ON CONFLICT (person_id, category) DO UPDATE SET enabled = ${enabled}`;
  const setApp = (personId: string, category: string, appEnabled: boolean) => sql`
    INSERT INTO notification_preferences (member_id, category, app_enabled, email_enabled, updated_at)
    VALUES (${personId}, ${category}, ${appEnabled}, false, ${now})
    ON CONFLICT (member_id, category) DO UPDATE SET app_enabled = ${appEnabled}`;
  async function notice(name: string, memberId = scope.memberId, type = "cycle_opened", readAt: Date | null = null) {
    const id = scope.id(`not_${name}`);
    await sql`INSERT INTO notifications (notification_id, member_id, type, title, body, href, read_at, created_at)
      VALUES (${id}, ${memberId}, ${type}, 'Nuovo ciclo', 'Dettagli del ciclo', '/ordine', ${readAt}, ${now})`;
    return id;
  }
  const jobs = () => sql`SELECT event_key, subscription_id, status FROM push_deliveries
    WHERE subscription_id LIKE ${`${scope.id("sub_")}%`} ORDER BY event_key, subscription_id`;

  function deps(extra: Partial<QueueDeps> = {}) {
    const send = vi.fn<QueueDeps["send"]>(async () => ({ outcome: "accepted", code: 201 }));
    const notificationPayload = vi.fn<NonNullable<QueueDeps["notificationPayload"]>>(({ eventKey, title, href }) =>
      ({ title: "Test", body: title, url: href ?? "/notifiche", tag: eventKey, schemaVersion: 1 }));
    const value: QueueDeps = {
      send,
      notificationPayload,
      topic: (key) => `topic-${key.length}`,
      payload: () => ({ title: "Test", body: "Draft", url: "/ordine", schemaVersion: 1 }),
      sleep: async () => {},
      clock: () => now.getTime(),
      ...extra,
    };
    return { value, send, notificationPayload };
  }

  it("books each device of a person who left the group on, once", async () => {
    const a = await device(scope.memberId, "a");
    const b = await device(scope.memberId, "b");
    await device(other, "other");
    await consent(scope.memberId, "cycles", true);
    const id = await notice("one");
    const entries = [{ notificationId: id, memberId: scope.memberId, type: "cycle_opened" }];
    expect(await bookNotificationPushes(getDb(), entries, now)).toBe(2);
    expect(await bookNotificationPushes(getDb(), entries, now)).toBe(0);
    expect((await jobs()).map((row) => [row.event_key, row.subscription_id, row.status])).toEqual([
      [notificationEventKey(id), a, "pending"],
      [notificationEventKey(id), b, "pending"],
    ]);
    const [row] = await sql`SELECT expires_at FROM push_deliveries WHERE subscription_id = ${a}`;
    expect(new Date(row.expires_at).getTime()).toBe(now.getTime() + 12 * 3_600_000);
  });

  it("books nothing without consent, with consent off, for another group, for the draft reminder or for an inactive member", async () => {
    await device(scope.memberId, "a");
    const id = await notice("none");
    const book = (type: string, memberId = scope.memberId) =>
      bookNotificationPushes(getDb(), [{ notificationId: id, memberId, type }], now);
    expect(await book("cycle_opened")).toBe(0);
    await consent(scope.memberId, "cycles", false);
    expect(await book("cycle_opened")).toBe(0);
    await consent(scope.memberId, "cycles", true);
    expect(await book("pickup_changed")).toBe(0);
    await consent(scope.memberId, "draft_reminder", true);
    expect(await book("order_draft_reminder")).toBe(0);
    expect(await book("some_unknown_type")).toBe(0);
    await sql`UPDATE members SET active = false WHERE member_id = ${scope.memberId}`;
    try {
      expect(await book("cycle_opened")).toBe(0);
    } finally {
      await sql`UPDATE members SET active = true WHERE member_id = ${scope.memberId}`;
    }
    expect(await jobs()).toHaveLength(0);
  });

  it("books a relative's draft reminder with their notice, never the holder's (that one has its own booking)", async () => {
    await sql`UPDATE members SET household_of = ${scope.memberId} WHERE member_id = ${other}`;
    try {
      await device(scope.memberId, "holder");
      const relativeDevice = await device(other, "relative");
      await consent(scope.memberId, "draft_reminder", true);
      await consent(other, "draft_reminder", true);
      const holderNotice = await notice("draft_h");
      const relativeNotice = await notice("draft_r", other, "order_draft_reminder");
      const book = (notificationId: string, memberId: string) =>
        bookNotificationPushes(getDb(), [{ notificationId, memberId, type: "order_draft_reminder" }], now);
      expect(await book(holderNotice, scope.memberId)).toBe(0);
      expect(await book(relativeNotice, other)).toBe(1);
      expect(await jobs()).toEqual([{ event_key: notificationEventKey(relativeNotice), subscription_id: relativeDevice, status: "pending" }]);
    } finally {
      await sql`UPDATE members SET household_of = NULL WHERE member_id = ${other}`;
    }
  });

  it("books nothing without a push channel (no VAPID public key)", async () => {
    await device(scope.memberId, "a");
    await consent(scope.memberId, "cycles", true);
    const id = await notice("nokey");
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    try {
      expect(await bookNotificationPushes(getDb(), [{ notificationId: id, memberId: scope.memberId, type: "cycle_opened" }], now)).toBe(0);
    } finally {
      vi.stubEnv("VAPID_PUBLIC_KEY", "test-public-key");
    }
  });

  it("checks a member's effective App preference when booking a notice", async () => {
    await device(scope.memberId, "a");
    await consent(scope.memberId, "cycles", true);
    const id = await notice("before_off");
    const entries = [{ notificationId: id, memberId: scope.memberId, type: "cycle_opened" }];
    await setApp(scope.memberId, "cycle_opened", false);
    expect(await bookNotificationPushes(getDb(), entries, now)).toBe(0);
    await setApp(scope.memberId, "cycle_opened", true);
    expect(await bookNotificationPushes(getDb(), entries, now)).toBe(1);
  });

  it.each([
    { type: "order_draft_reminder", category: "draft_reminder", savedCategory: "draft_reminder" },
    { type: "cycle_opened", category: "cycles", savedCategory: "cycle_opened" },
  ])("checks the relative's own App preference for a queued $type", async ({ type, category, savedCategory }) => {
    await sql`UPDATE members SET household_of = ${scope.memberId} WHERE member_id = ${other}`;
    try {
      await device(other, "relative");
      await consent(other, category, true);
      await setApp(scope.memberId, savedCategory, false);
      const { cycleId } = await scope.createCycle(category);
      await sql`UPDATE order_cycles SET order_close_at = ${new Date(now.getTime() + 2 * 3_600_000)} WHERE cycle_id = ${cycleId}`;
      await sql`INSERT INTO order_drafts (cycle_id, member_id, lines, updated_at)
        VALUES (${cycleId}, ${scope.memberId}, '[]'::jsonb, ${now})`;
      const familyNotice = async (name: string) => {
        const id = await notice(name, other, type);
        await sql`UPDATE notifications SET cycle_id = ${cycleId} WHERE notification_id = ${id}`;
        return id;
      };
      const noticeOn = await familyNotice("app_default");
      expect(await bookNotificationPushes(getDb(), [{ notificationId: noticeOn, memberId: other, type }], now)).toBe(1);
      await consent(scope.memberId, PUSH_DETAILS_PREFERENCE, true);
      await consent(other, PUSH_DETAILS_PREFERENCE, false);
      const firstPass = deps();
      expect(await processPushQueue(getDb(), now, firstPass.value)).toMatchObject({ accepted: 1 });
      expect(firstPass.notificationPayload).toHaveBeenCalledWith(expect.objectContaining({ showDetails: false }));
      expect(firstPass.send).toHaveBeenCalledWith(expect.objectContaining({ personId: other }), expect.anything(), expect.anything());

      const noticeOff = await familyNotice("app_disabled");
      expect(await bookNotificationPushes(getDb(), [{ notificationId: noticeOff, memberId: other, type }], now)).toBe(1);
      await setApp(other, savedCategory, false);
      await setApp(scope.memberId, savedCategory, true);
      const secondPass = deps();
      expect(await processPushQueue(getDb(), now, secondPass.value)).toMatchObject({ claimed: 1, skipped: 1 });
      expect(secondPass.send).not.toHaveBeenCalled();
      expect(await jobs()).toContainEqual(expect.objectContaining({ event_key: notificationEventKey(noticeOff), status: "skipped" }));

      if (category === "draft_reminder") {
        await setApp(other, savedCategory, true);
        const stale = await familyNotice("confirmed");
        expect(await bookNotificationPushes(getDb(), [{ notificationId: stale, memberId: other, type }], now)).toBe(1);
        await sql`DELETE FROM order_drafts WHERE cycle_id = ${cycleId}`;
        const afterConfirmation = deps();
        expect(await processPushQueue(getDb(), now, afterConfirmation.value)).toMatchObject({ claimed: 1, skipped: 1 });
        expect(afterConfirmation.send).not.toHaveBeenCalled();
      }
    } finally {
      await sql`UPDATE members SET household_of = NULL WHERE member_id = ${other}`;
    }
  });

  it("the queue sends the notice, and skips it once read in the app or when the consent is withdrawn", async () => {
    const phone = await device(scope.memberId, "a");
    await consent(scope.memberId, "cycles", true);
    await consent(scope.memberId, "pickup", true);
    const fresh = await notice("fresh");
    const read = await notice("read");
    const withdrawn = await notice("withdrawn", scope.memberId, "pickup_changed");
    await bookNotificationPushes(getDb(), [
      { notificationId: fresh, memberId: scope.memberId, type: "cycle_opened" },
      { notificationId: read, memberId: scope.memberId, type: "cycle_opened" },
      { notificationId: withdrawn, memberId: scope.memberId, type: "pickup_changed" },
    ], now);
    await sql`UPDATE notifications SET read_at = ${now} WHERE notification_id = ${read}`;
    await consent(scope.memberId, "pickup", false);
    const { value, send, notificationPayload } = deps();
    expect(await processPushQueue(getDb(), now, value)).toMatchObject({ claimed: 3, accepted: 1, skipped: 2 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(notificationPayload).toHaveBeenCalledWith({
      eventKey: notificationEventKey(fresh), title: "Nuovo ciclo", body: "Dettagli del ciclo",
      href: "/ordine", cycleTitle: null, showDetails: true,
    });
    const byKey = Object.fromEntries((await jobs()).map((row) => [row.event_key, row.status]));
    expect(byKey).toEqual({
      [notificationEventKey(fresh)]: "accepted",
      [notificationEventKey(read)]: "skipped",
      [notificationEventKey(withdrawn)]: "skipped",
    });
    expect(phone).toBeTruthy();
  });

  it("rechecks App after preparing a delivery adjustment, even with Phone and previews on", async () => {
    await device(scope.memberId, "adjustment");
    await consent(scope.memberId, "payments", true);
    await consent(scope.memberId, PUSH_DETAILS_PREFERENCE, true);
    const prepared = await prepareNotificationBatch(getDb(), [{
      memberId: scope.memberId, title: "Rettifica", body: "Saldo aggiornato",
    }], "order_adjusted", now, "adjustment-test");
    expect(prepared.appRows).toHaveLength(1);
    // Persist the notice before the separate delivery phase, as commitDelivery does.
    const [row] = prepared.appRows;
    await sql`INSERT INTO notifications (notification_id, member_id, type, title, body, created_at)
      VALUES (${row.notificationId}, ${row.memberId}, ${row.type}, ${row.title}, ${row.body}, ${row.createdAt})`;
    await setApp(scope.memberId, "payments", false);
    await prepared.deliver();
    expect(await jobs()).toHaveLength(0);
    await setApp(scope.memberId, "payments", true);
    await prepared.deliver();
    expect(await jobs()).toHaveLength(1);
  });

  it("cannot use lock-screen details as consent for an already queued adjustment", async () => {
    await device(scope.memberId, "queued_adjustment");
    await consent(scope.memberId, "payments", true);
    const type = "order_adjusted";
    const notificationId = await notice("adjustment", scope.memberId, type);
    expect(await bookNotificationPushes(getDb(), [{ notificationId, memberId: scope.memberId, type }], now)).toBe(1);
    await setApp(scope.memberId, "payments", false);
    await consent(scope.memberId, PUSH_DETAILS_PREFERENCE, true);
    const { value, notificationPayload, send } = deps();
    expect(await processPushQueue(getDb(), now, value)).toMatchObject({ skipped: 1 });
    expect(notificationPayload).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([undefined, false])("sends a balance amount by default and a private alert on opt-out (%s)", async (choice) => {
    const memberId = scope.memberId;
    await device(memberId, "balance");
    await consent(memberId, "payments", true);
    if (choice !== undefined) await consent(memberId, PUSH_DETAILS_PREFERENCE, choice);
    const type = "order_corrected";
    const notificationId = await notice("balance", memberId, type);
    const body = "Saldo +10,00 €";
    await sql`UPDATE notifications SET body = ${body} WHERE notification_id = ${notificationId}`;
    expect(await bookNotificationPushes(getDb(), [{ notificationId, memberId, type }], now)).toBe(1);
    const { value, send } = deps({ notificationPayload: notificationPushPayload });
    expect(await processPushQueue(getDb(), now, value)).toMatchObject({ accepted: 1 });
    expect(send.mock.calls[0][1].body).toBe(choice === false ? t.pwa.privatePush : body);
  });

  it("passes the cycle and the current lock-screen preference when the queue delivers", async () => {
    await device(scope.memberId, "details");
    await consent(scope.memberId, "cycles", true);
    const id = await notice("details");
    const { cycleId } = await scope.createCycle("detail");
    const href = `/ordine?cycleId=${cycleId}`;
    await sql`UPDATE order_cycles SET title = 'Farine' WHERE cycle_id = ${cycleId}`;
    await sql`UPDATE notifications SET cycle_id = ${cycleId}, href = ${href} WHERE notification_id = ${id}`;
    expect(await bookNotificationPushes(getDb(), [{ notificationId: id, memberId: scope.memberId, type: "cycle_opened" }], now)).toBe(1);
    await consent(scope.memberId, PUSH_DETAILS_PREFERENCE, false);

    const { value, notificationPayload } = deps();
    expect(await processPushQueue(getDb(), now, value)).toMatchObject({ accepted: 1, skipped: 0 });
    expect(notificationPayload).toHaveBeenCalledWith({
      eventKey: notificationEventKey(id), title: "Nuovo ciclo", body: "Dettagli del ciclo",
      href, cycleTitle: "Farine", showDetails: false,
    });
  });

  it("never sends a notice to a device that belongs to someone else", async () => {
    const phone = await device(scope.memberId, "a");
    await consent(scope.memberId, "cycles", true);
    const id = await notice("foreign", other);
    await sql`INSERT INTO push_deliveries (event_key, subscription_id, status, not_before, expires_at)
      VALUES (${notificationEventKey(id)}, ${phone}, 'pending', ${now}, ${new Date(now.getTime() + 3_600_000)})`;
    const { value, send } = deps();
    expect(await processPushQueue(getDb(), now, value)).toMatchObject({ claimed: 1, accepted: 0, skipped: 1 });
    expect(send).not.toHaveBeenCalled();
  });

  it("dispatch books the push with the in-app notice, only when the app channel is on", async () => {
    await device(scope.memberId, "a");
    await consent(scope.memberId, "cycles", true);
    await dispatchNotification(getDb(), { memberId: scope.memberId, type: "cycle_opened", title: "Nuovo ciclo", body: "x", href: "/ordine" });
    expect(await jobs()).toHaveLength(1);

    await sql`DELETE FROM push_deliveries WHERE subscription_id LIKE ${`${scope.id("sub_")}%`}`;
    await sql`INSERT INTO notification_preferences (member_id, category, app_enabled, email_enabled, updated_at)
      VALUES (${scope.memberId}, 'cycles', false, false, now())`;
    await dispatchWithBodies(getDb(), [{ memberId: scope.memberId, title: "Nuovo ciclo", body: "x" }], "cycle_opened");
    expect(await jobs()).toHaveLength(0);
  });

  it("linking a device turns the groups on once and keeps a choice already made", async () => {
    await consent(scope.memberId, "pickup", false);
    await seedPushConsents(getDb(), scope.memberId);
    const rows = await sql`SELECT category, enabled FROM push_consents WHERE person_id = ${scope.memberId} ORDER BY category`;
    expect(rows).toEqual([
      { category: "cycles", enabled: true },
      { category: "draft_reminder", enabled: true },
      { category: "payments", enabled: true },
      { category: "pickup", enabled: false },
    ]);
  });

  describe("test notification", () => {
    const testDeps = (outcome: "accepted" | "simulated" | "transient" = "accepted") => ({
      send: vi.fn(async () => ({ outcome })),
      payload: (eventKey: string) => ({ title: "Test", body: "ok", url: "/profilo/notifiche", tag: eventKey, schemaVersion: 1 as const }),
      topic: () => "topic",
    });

    it("reports no device, sends to every device, and allows one test a minute", async () => {
      expect(await sendTestPush(getDb(), scope.memberId, now, testDeps())).toEqual({ ok: false, error: "no_device" });
      await device(scope.memberId, "a");
      await device(scope.memberId, "b");
      const first = testDeps();
      expect(await sendTestPush(getDb(), scope.memberId, now, first)).toEqual({ ok: true, outcome: "sent" });
      expect(first.send).toHaveBeenCalledTimes(2);
      expect(await sendTestPush(getDb(), scope.memberId, new Date(now.getTime() + 30_000), testDeps())).toEqual({ ok: false, error: "too_soon" });
      expect(await sendTestPush(getDb(), scope.memberId, new Date(now.getTime() + 61_000), testDeps())).toEqual({ ok: true, outcome: "sent" });
      // The queue never picks a test job up.
      expect((await processPushQueue(getDb(), now, deps().value)).claimed).toBe(0);
    });

    it("tells simulated from failed, and forgets a device the push service dropped", async () => {
      await device(scope.memberId, "a");
      expect(await sendTestPush(getDb(), scope.memberId, now, testDeps("simulated"))).toEqual({ ok: true, outcome: "simulated" });
      expect(await sendTestPush(getDb(), scope.memberId, new Date(now.getTime() + 61_000), testDeps("transient"))).toEqual({ ok: true, outcome: "failed" });
      const gone = { ...testDeps(), send: vi.fn(async () => ({ outcome: "expired" as const })) };
      expect(await sendTestPush(getDb(), scope.memberId, new Date(now.getTime() + 122_000), gone)).toEqual({ ok: true, outcome: "failed" });
      expect(await sql`SELECT 1 FROM push_subscriptions WHERE person_id = ${scope.memberId}`).toHaveLength(0);
    });
  });
});
