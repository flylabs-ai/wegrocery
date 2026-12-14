import { expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { formatDeadlineLong } from "@/lib/i18n/deadline";
import { draftReminderPayload, notificationPushPayload, serializePushPayload, testPushPayload } from "./payload";

vi.mock("@/lib/brand/get-brand", () => ({
  getBrand: async () => ({ shortName: "Test Co-op" }),
}));

const draft = { cycleId: "test cycle", cycleTitle: "Farine", closeAt: "2026-11-28T11:00:00.000Z", eventKey: "test-event" };
const closed = {
  eventKey: "notification:n1",
  title: t.notificationsServer.orderClosedTitle,
  body: t.notificationsServer.orderClosedBody("23,40 €"),
  cycleTitle: "Farine",
  href: "/storico?cycleId=c1",
};

it("shows the draft event, the cycle and the formatted deadline", async () => {
  expect(await draftReminderPayload({ ...draft, showDetails: true })).toEqual({
    title: t.email.titleWithCycle(t.notificationsServer.draftReminderTitle, draft.cycleTitle),
    body: expect.stringContaining(formatDeadlineLong(draft.closeAt)),
    url: "/ordine?cycleId=test+cycle",
    tag: draft.eventKey,
    schemaVersion: 1,
  });
});

it("shows the event, cycle and amount in a detailed money notification", async () => {
  expect(await notificationPushPayload({ ...closed, showDetails: true })).toEqual({
    title: t.email.titleWithCycle(closed.title, closed.cycleTitle),
    body: closed.body,
    url: closed.href,
    tag: closed.eventKey,
    schemaVersion: 1,
  });
});

it("uses the same generic display for an opted-out money notification and a draft reminder", async () => {
  const money = await notificationPushPayload({ ...closed, showDetails: false });
  const reminder = await draftReminderPayload({ ...draft, showDetails: false });
  for (const payload of [money, reminder]) {
    expect(payload).toMatchObject({ title: "Test Co-op", body: t.pwa.privatePush, schemaVersion: 1 });
    expect(serializePushPayload(payload)).not.toContain("Farine");
  }
  expect(money.url).toBe(closed.href);
  expect(reminder.url).toBe("/ordine?cycleId=test+cycle");
});

it("keeps pickup text and caps long text without splitting an emoji", async () => {
  const pickup = {
    ...closed,
    title: t.notificationsServer.pickupConfirmedTitle,
    body: t.notificationsServer.pickupConfirmedBody("sabato alle 10"),
  };
  expect((await notificationPushPayload({ ...pickup, showDetails: true })).body).toBe(pickup.body);
  const payload = await notificationPushPayload({ ...pickup, body: "🍎".repeat(300), showDetails: true });
  expect(payload.body).toBe("🍎".repeat(219) + "…");
  expect(Buffer.byteLength(serializePushPayload(payload))).toBeLessThanOrEqual(3072);
});

it.each([
  [null, "/notifiche"],
  ["", "/notifiche"],
  ["https://evil.example/x", "/notifiche"],
  ["//evil.example/x", "/notifiche"],
  ["/\\evil.example", "/notifiche"],
  ["/\tevil.example", "/notifiche"],
  ["/ordine?cycleId=c1", "/ordine?cycleId=c1"],
])("opens only a path of this app: %s", async (href, url) => {
  expect((await notificationPushPayload({ ...closed, href, showDetails: true })).url).toBe(url);
});

it("builds the test notification", async () => {
  expect(await testPushPayload("push_test:p:1")).toMatchObject({ title: "Test Co-op", body: t.pwa.testPush, url: "/profilo/notifiche", tag: "push_test:p:1" });
});
