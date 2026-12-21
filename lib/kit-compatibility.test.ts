import { createHmac } from "node:crypto";
import { expect, it, vi } from "vitest";
import { receiveStripeWebhook, type ReceiveDependencies } from "./payments/shared/receive";
import { deviceState, reconciledState, type DeviceEnv } from "./web-push/device-state";
import { isTheme, parseTheme } from "./theme";
import { checkHealth } from "./health";

it("retries a failed webhook independently and ignores replays of both event IDs", async () => {
  const secret = "synthetic-webhook-fixture";
  const nowSeconds = 1700000000;
  const states = new Map<string, "running" | "done">();
  const handle = vi.fn<ReceiveDependencies["handle"]>(async () => {}).mockRejectedValueOnce(new Error("synthetic detail"));
  const report = vi.fn();
  const config: ReceiveDependencies = {
    secret, nowSeconds, livemode: false, handle, report, isPermanentError: () => false,
    store: {
      async claim(id) {
        const state = states.get(id);
        if (state === "done") return "duplicate";
        if (state === "running") return "in_progress";
        states.set(id, "running");
        return "claimed";
      },
      async release(id) { states.delete(id); },
      async markDone(id) { states.set(id, "done"); },
      async markDoneWithError(id) { states.set(id, "done"); },
    },
  };
  const receive = (id: string) => {
    const body = JSON.stringify({ id, type: "example.updated", created: nowSeconds, livemode: false, data: { object: {} } });
    const digest = createHmac("sha256", secret).update(nowSeconds + "." + body).digest("hex");
    return receiveStripeWebhook(body, "t=" + nowSeconds + ",v1=" + digest, config);
  };
  expect(await receive("evt_retry")).toEqual({ kind: "failed" });
  expect(await receive("evt_other")).toEqual({ kind: "processed" });
  expect(await receive("evt_retry")).toEqual({ kind: "processed" });
  expect(await receive("evt_other")).toEqual({ kind: "duplicate" });
  expect(await receive("evt_retry")).toEqual({ kind: "duplicate" });
  expect(handle.mock.calls.map(([event]) => event.id)).toEqual(["evt_retry", "evt_other", "evt_retry"]);
  expect(report.mock.calls).toEqual([[{ code: "handler_failed", eventId: "evt_retry", eventType: "example.updated" }]]);
});

it("requires both browser permission and the current account for active push", () => {
  const env: DeviceEnv = { hasServiceWorker: true, hasPush: true, permission: "granted", userAgent: "test", standalone: true };
  const local = deviceState(env, true);
  expect(reconciledState(local, "mine")).toBe("on");
  expect(reconciledState(local, "other")).toBe("off");
  expect(reconciledState(local, null)).toBe("off");
  expect(reconciledState(local, "none")).toBe("incomplete");
  expect(reconciledState(deviceState({ ...env, permission: "denied" }, true), "mine")).toBe("denied");
  expect(reconciledState(deviceState(env, false), "mine")).toBe("off");
});

it("round-trips explicit themes and falls back to system for invalid cookies", () => {
  for (const value of ["light", "dark", "system"]) {
    expect(isTheme(value)).toBe(true);
    expect(parseTheme(value)).toBe(value);
  }
  for (const value of [" dark", "DARK", "light;dark", "", null, undefined]) {
    expect(isTheme(value)).toBe(false);
    expect(parseTheme(value)).toBe("system");
  }
});

it("reports database recovery without exposing probe data to the Console", async () => {
  const probe = vi.fn(async () => "synthetic detail").mockRejectedValueOnce(new Error("synthetic detail"));
  const read = () => checkHealth(probe, { version: "1.65.0" });
  const failed = await read();
  expect(failed).toMatchObject({ ok: false, db: false, version: expect.any(String) });
  expect(JSON.stringify(failed)).not.toContain("synthetic detail");
  expect(await read()).toEqual({ ...failed, ok: true, db: true });
});
