import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { getDb } from "@/lib/db/client";
import { dispatchNotification, dispatchWithBodies } from "@/lib/notifications/dispatch";
import { describeDb, makeScope } from "@/test/int/fixtures";

// A notice of the family groups reaches every person of the family, each on
// their own channels (App, Email, Phone); the draft reminder stays with the holder.
describeDb("family notices", () => {
  const scope = makeScope("famnotice");
  const { sql } = scope;
  let maria: string;
  let former: string;

  beforeAll(async () => {
    await scope.createMember();
    maria = await scope.createExtraMember("maria");
    former = await scope.createExtraMember("former");
    await sql`UPDATE members SET household_of = ${scope.memberId} WHERE member_id = ${maria}`;
    await sql`UPDATE members SET household_of = ${scope.memberId}, active = false WHERE member_id = ${former}`;
  });
  afterAll(async () => {
    await sql`UPDATE members SET household_of = NULL WHERE member_id IN (${maria}, ${former})`;
    await scope.cleanup();
  });
  beforeEach(async () => {
    await sql`DELETE FROM notifications WHERE member_id IN (${scope.memberId}, ${maria}, ${former})`;
    await sql`DELETE FROM notification_preferences WHERE member_id IN (${scope.memberId}, ${maria}, ${former})`;
  });

  const rows = async (member: string) => sql`SELECT type, title FROM notifications WHERE member_id = ${member}`;

  it("writes one notice per active person of the family", async () => {
    await dispatchNotification(getDb(), { memberId: scope.memberId, type: "pickup_changed", title: "Ritiro cambiato", body: "x" });
    expect(await rows(scope.memberId)).toHaveLength(1);
    expect(await rows(maria)).toHaveLength(1);
    expect(await rows(former)).toHaveLength(0);
  });

  it("follows each person's own choice", async () => {
    await sql`INSERT INTO notification_preferences (member_id, category, app_enabled, email_enabled, updated_at)
      VALUES (${maria}, 'pickup', false, false, now())`;
    await dispatchNotification(getDb(), { memberId: scope.memberId, type: "pickup_changed", title: "Ritiro cambiato", body: "x" });
    expect(await rows(scope.memberId)).toHaveLength(1);
    expect(await rows(maria)).toHaveLength(0);
  });

  it("does the same in batches with per-member bodies", async () => {
    await dispatchWithBodies(getDb(), [{ memberId: scope.memberId, title: "Ordine chiuso", body: "Addebito 5,00 €" }], "order_closed");
    expect(await rows(maria)).toHaveLength(1);
  });

  it("sends the draft reminder to the family too, and keeps unknown types with the holder", async () => {
    await dispatchNotification(getDb(), { memberId: scope.memberId, type: "order_draft_reminder", title: "Conferma", body: "x" });
    await dispatchNotification(getDb(), { memberId: scope.memberId, type: "some_admin_type", title: "Admin", body: "x" });
    expect(await rows(scope.memberId)).toHaveLength(2);
    expect(await rows(maria)).toHaveLength(1);
  });

  it("does not fan out a notice addressed to the relative themself", async () => {
    await dispatchNotification(getDb(), { memberId: maria, type: "pickup_changed", title: "Ritiro cambiato", body: "x" });
    expect(await rows(maria)).toHaveLength(1);
    expect(await rows(scope.memberId)).toHaveLength(0);
  });
});
