import { afterEach, expect, it, vi } from "vitest";
import { signOut as endSession } from "@/auth";
import { signOutAction } from "@/lib/actions/logout";
import { removePushDeviceAction } from "@/lib/actions/push-devices";
import { existingSubscription } from "./device-client";
import { signOutWithDevice } from "./logout-client";

vi.mock("@/auth", () => ({ signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/actions/push-devices", () => ({
  removePushDeviceAction: vi.fn(() => new Promise(() => {})),
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("sends the endpoint with sign-out, never as a separate queued Server Action", async () => {
  const unsubscribe = vi.fn().mockResolvedValue(true);
  const clearAppBadge = vi.fn().mockResolvedValue(undefined);
  const signOut = vi.fn().mockResolvedValue(undefined);
  const endpoint = "https://push.example.invalid/test";
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => ({ endpoint, unsubscribe }) },
      }),
    },
    clearAppBadge,
  });

  await signOutWithDevice(signOut);

  expect(removePushDeviceAction).not.toHaveBeenCalled();
  expect(signOut).toHaveBeenCalledWith(endpoint);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(clearAppBadge).toHaveBeenCalledOnce();
  expect(signOut).toHaveBeenCalledOnce();
});

it("uses the observed device if a fresh lookup stalls at logout", async () => {
  vi.useFakeTimers();
  const endpoint = "https://push.example.invalid/slow";
  const unsubscribe = vi.fn(async () => true);
  const getSubscription = vi.fn().mockResolvedValueOnce({ endpoint, unsubscribe }).mockImplementation(() => new Promise(() => {}));
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription } }) } });
  await existingSubscription();
  const action = vi.fn(async () => {});
  const logout = signOutWithDevice(action);
  await vi.advanceTimersByTimeAsync(3000);
  await logout;
  expect(action).toHaveBeenCalledWith(endpoint);
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it("signs out after a stalled lookup without detaching a later account", async () => {
  vi.useFakeTimers();
  const lookup = Promise.withResolvers<unknown>();
  const unsubscribe = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("navigator", {
    serviceWorker: { getRegistration: () => lookup.promise },
  });
  const signOut = vi.fn().mockResolvedValue(undefined);
  const logout = signOutWithDevice(signOut);
  await vi.advanceTimersByTimeAsync(3000);
  await logout;
  expect(signOut).toHaveBeenCalledWith(undefined);
  lookup.resolve({ pushManager: { getSubscription: async () => ({ unsubscribe }) } });
  await vi.advanceTimersByTimeAsync(0);
  expect(unsubscribe).not.toHaveBeenCalled();
});

it("passes the known endpoint even if local unsubscribe stalls", async () => {
  vi.useFakeTimers();
  const endpoint = "https://push.example.invalid/test";
  const subscription = { endpoint, unsubscribe: () => new Promise(() => {}) };
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }),
    },
  });
  const signOut = vi.fn().mockResolvedValue(undefined);
  const logout = signOutWithDevice(signOut);
  await vi.advanceTimersByTimeAsync(3000);
  await logout;
  expect(signOut).toHaveBeenCalledWith(endpoint);
});

it("signs out after a bounded wait when the unbind action never responds", async () => {
  vi.useFakeTimers();
  const endpoint = "https://push.example.invalid/test";
  const logout = signOutAction(endpoint);
  expect(removePushDeviceAction).toHaveBeenCalledWith(endpoint);
  expect(endSession).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  await logout;
  expect(endSession).toHaveBeenCalledOnce();
});

it.each(["rotation", "reactivation", "other tab", "removed"])("uses a fresh subscription after %s", async (scenario) => {
  const old = { endpoint: "https://push.example.invalid/old", unsubscribe: vi.fn() };
  const current = { endpoint: "https://push.example.invalid/new", unsubscribe: vi.fn() };
  const live = scenario === "removed" ? null : current;
  const getSubscription = vi.fn().mockResolvedValueOnce(old).mockResolvedValueOnce(live);
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription } }) } });
  await existingSubscription();
  const logout = vi.fn(async () => {});
  await signOutWithDevice(logout);
  expect(logout).toHaveBeenCalledWith(live?.endpoint);
  expect(old.unsubscribe).not.toHaveBeenCalled();
  expect(current.unsubscribe).toHaveBeenCalledTimes(live ? 1 : 0);
});
