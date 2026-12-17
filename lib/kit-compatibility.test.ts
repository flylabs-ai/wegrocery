import { createHmac } from "node:crypto";
import { expect, it, vi } from "vitest";
import { receiveStripeWebhook, type ReceiveDependencies } from "./payments/shared/receive";
import { deviceState, reconciledState, type DeviceEnv } from "./web-push/device-state";
import { isTheme, parseTheme } from "./theme";
import { checkHealth } from "./health";

it("releases a temporary payment failure, completes once and ignores replay with an event store", async () => {
  const secret = "synthetic-webhook-fixture";
  const nowSeconds = 1700000000;
  const body = JSON.stringify({ id: "evt_retry", type: "example.updated", created: nowSeconds, livemode: false, data: { object: {} } });
  const digest = createHmac("sha256", secret).update(nowSeconds + "." + body).digest("hex");
  let state: "free" | "running" | "done" = "free";
  const handle = vi.fn(async () => {}).mockRejectedValueOnce(new Error("synthetic detail"));
  const report = vi.fn();
  const config: ReceiveDependencies = {
    secret, nowSeconds, livemode: false, handle, report, isPermanentError: () => false,
    store: {
      async claim() {
        if (state === "done") return "duplicate";
        if (state === "running") return "in_progress";
        state = "running";
        return "claimed";
      },
      async release() { state = "free"; },
      async markDone() { state = "done"; },
      async markDoneWithError() { state = "done"; },
    },
  };
  const receive = () => receiveStripeWebhook(body, "t=" + nowSeconds + ",v1=" + digest, config);
  expect(await receive()).toEqual({ kind: "failed" });
  expect(await receive()).toEqual({ kind: "processed" });
  expect(await receive()).toEqual({ kind: "duplicate" });
  expect(handle).toHaveBeenCalledTimes(2);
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
