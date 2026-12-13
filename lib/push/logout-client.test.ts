import { afterEach, expect, it, vi } from "vitest";
import { signOut as endSession } from "@/auth";
import { signOutAction } from "@/lib/actions/logout";
import { removePushDeviceAction } from "@/lib/actions/push-devices";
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
