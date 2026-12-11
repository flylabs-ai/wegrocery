import { expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { formatDeadlineLong } from "@/lib/i18n/deadline";
import { draftReminderPayload, notificationPushPayload, serializePushPayload, testPushPayload } from "./payload";

vi.mock("@/lib/brand/get-brand", () => ({
  getBrand: async () => ({ shortName: "Test Co-op" }),
}));

it("includes the installed brand, formatted deadline and only the allowed fields", async () => {
  const closeAt = "2026-11-28T11:00:00.000Z";
  const payload = await draftReminderPayload({ cycleId: "test cycle", closeAt, eventKey: "test-event" });
  expect(payload).toEqual({
    title: "Test Co-op",
    body: expect.stringContaining(formatDeadlineLong(closeAt)),
    url: "/ordine?cycleId=test+cycle",
    tag: "test-event",
    schemaVersion: 1,
  });
  expect(Buffer.byteLength(serializePushPayload(payload))).toBeLessThanOrEqual(3072);
});

it("keeps money notices generic on the lock screen and carries the title of the other groups", async () => {
  const base = { eventKey: "notification:n1", title: "Addebito ordine: 23,40 €", href: "/storico" };
  const money = await notificationPushPayload({ ...base, type: "order_closed" });
  expect(money).toEqual({ title: "Test Co-op", body: t.pwa.paymentNews, url: "/storico", tag: "notification:n1", schemaVersion: 1 });
  expect(JSON.stringify(money)).not.toContain("23,40");
  const cycle = await notificationPushPayload({ ...base, type: "cycle_opened", title: "Nuovo ciclo: Farine" });
  expect(cycle.body).toBe("Nuovo ciclo: Farine");
});

it.each([
  [null, "/notifiche"],
  ["", "/notifiche"],
  ["https://evil.example/x", "/notifiche"],
  ["//evil.example/x", "/notifiche"],
  ["/\\evil.example", "/notifiche"],
  ["/ordine?cycleId=c1", "/ordine?cycleId=c1"],
])("opens only a path of this app: %s", async (href, url) => {
  expect((await notificationPushPayload({ eventKey: "k", type: "cycle_opened", title: "x", href })).url).toBe(url);
});

it("builds the test notification", async () => {
  expect(await testPushPayload("push_test:p:1")).toMatchObject({ title: "Test Co-op", body: t.pwa.testPush, url: "/profilo/notifiche", tag: "push_test:p:1" });
});
