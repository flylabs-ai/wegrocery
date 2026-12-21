import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { requireActiveMember, requireUserSession } from "@/lib/auth/session";
import { updateNotificationPreference } from "@/lib/actions/notifications";
import { readPushConsentAction, readPushSettingsAction, writePushConsentAction, writePushDetailsAction } from "@/lib/actions/push-consents";

vi.mock("@/lib/auth/session", () => ({
  requireActiveMember: vi.fn(),
  requireUserSession: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describeDb("push consent (WGR-02)", () => {
  const scope = makeScope("push_consent");
  const category = "draft_reminder";
  let relativeId: string;

  function signInAs(personId: string) {
    const user = { personId, memberId: scope.memberId, email: "test@example.invalid" };
    vi.mocked(requireActiveMember).mockResolvedValue({ ...user, role: null });
    vi.mocked(requireUserSession).mockResolvedValue({ user });
  }

  beforeAll(async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "test-public-key");
    await scope.createMember();
    relativeId = await scope.createExtraMember("relative");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await scope.cleanup();
  });

  it("keeps push consent and app/email preferences per person, a relative's never touching the account's", async () => {
    signInAs(scope.memberId);
    expect(await readPushConsentAction(category)).toBe(false);
    expect(await writePushConsentAction(category, true)).toEqual({ ok: true });
    expect(await readPushConsentAction(category)).toBe(true);

    signInAs(relativeId);
    expect(await readPushConsentAction(category)).toBe(false);
    expect(await writePushConsentAction(category, true)).toEqual({ ok: true });
    expect(await readPushConsentAction(category)).toBe(true);
    expect(await writePushConsentAction(category, false)).toEqual({ ok: true });

    const consents = () => scope.sql`
      SELECT person_id, category, enabled, updated_at FROM push_consents
      WHERE person_id IN (${scope.memberId}, ${relativeId}) ORDER BY person_id
    `;
    const before = await consents();
    expect(before).toHaveLength(2);
    expect(await updateNotificationPreference({ category, appEnabled: false, emailEnabled: true })).toEqual({ ok: true });
    expect(await updateNotificationPreference({ category, appEnabled: true, emailEnabled: false })).toEqual({ ok: true });
    expect(await consents()).toEqual(before);

    const prefs = () => scope.sql`
      SELECT app_enabled, email_enabled, updated_at FROM notification_preferences
      WHERE member_id = ${scope.memberId} AND category = ${category}
    `;
    // The relative saved their own App/Email choice: the account's row does not exist.
    expect(await prefs()).toEqual([]);
    expect(await scope.sql`SELECT app_enabled, email_enabled FROM notification_preferences
      WHERE member_id = ${relativeId} AND category = ${category}`).toEqual([{ app_enabled: true, email_enabled: false }]);
    const priorPrefs = await prefs();
    expect(await readPushConsentAction(category)).toBe(false);
    signInAs(scope.memberId);
    expect(await readPushConsentAction(category)).toBe(true);
    expect(await writePushConsentAction(category, false)).toEqual({ ok: true });
    expect(await prefs()).toEqual(priorPrefs);
  });

  it("shows details by default and stores an opt-out for the signed-in person", async () => {
    signInAs(relativeId);
    expect((await readPushSettingsAction()).showDetails).toBe(true);
    expect(await writePushDetailsAction("false")).toEqual({ ok: false });
    expect(await writePushDetailsAction(false)).toEqual({ ok: true });
    expect((await readPushSettingsAction()).showDetails).toBe(false);

    signInAs(scope.memberId);
    expect((await readPushSettingsAction()).showDetails).toBe(true);
  });
});
