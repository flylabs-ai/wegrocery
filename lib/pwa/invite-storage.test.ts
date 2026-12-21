import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordPushClientUsage } from "@/lib/actions/push-usage";
import { countVisit, recordInviteShown } from "./invite-storage";

vi.mock("@/lib/actions/push-usage", () => ({ recordPushClientUsage: vi.fn(async () => {}) }));

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Mobile";

function storage(blocked = false) {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (blocked) throw new Error("blocked");
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
}

function browser(userAgent: string, standalone: boolean, local = storage()) {
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints: 5, standalone });
  vi.stubGlobal("window", { localStorage: local, sessionStorage: storage() });
  return local;
}

const recorded = () => vi.mocked(recordPushClientUsage).mock.calls.flat();

beforeEach(() => vi.mocked(recordPushClientUsage).mockClear());
afterEach(() => vi.unstubAllGlobals());

describe("invite counters", () => {
  it("counts the first visit of the app installed on iPhone, once", () => {
    const local = browser(IPHONE, true);
    countVisit();
    expect(recorded()).toEqual(["invite_install_accepted"]);

    browser(IPHONE, true, local);
    countVisit();
    expect(recorded()).toHaveLength(1);
  });

  it("does not take a browser visit, an Android app or blocked storage for an install", () => {
    browser(IPHONE, false);
    countVisit();
    browser(ANDROID, true);
    countVisit();
    browser(IPHONE, true, storage(true));
    countVisit();
    expect(recorded()).toEqual([]);
  });

  it("counts an invite as shown once until it is answered", async () => {
    const local = browser(IPHONE, false);
    await Promise.all([recordInviteShown("push"), recordInviteShown("push"), recordInviteShown("install")]);
    await recordInviteShown("push");
    expect(recorded()).toEqual(["invite_push_shown", "invite_install_shown"]);
    expect(JSON.parse(local.getItem("wegrocery.invite.push") ?? "")).toMatchObject({ counted: 1 });
  });

  it("does not mark as counted what never arrived, nor the next round", async () => {
    vi.resetModules();
    const fresh = await import("./invite-storage");
    const usage = vi.mocked((await import("@/lib/actions/push-usage")).recordPushClientUsage);
    browser(IPHONE, false);
    usage.mockRejectedValueOnce(new Error("offline"));
    await fresh.recordInviteShown("push");
    expect(fresh.readInvite("push").counted).toBe(0);

    const sending = fresh.recordInviteShown("push");
    fresh.writeInvite("push", { ...fresh.readInvite("push"), snoozes: 1 });
    await sending;
    expect(fresh.readInvite("push")).toMatchObject({ snoozes: 1, counted: 1 });
  });
});
