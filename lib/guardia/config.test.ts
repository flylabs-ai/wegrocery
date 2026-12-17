import { describe, expect, it } from "vitest";
import { validateConfig } from "./config";

const base = { dirs: ["app", "components"], tokenFiles: ["app/globals.css"] };
describe("guard configuration", () => {
  it("requires a non-blank reason for every disabled rule and exception", () => {
    expect(() => validateConfig({ ...base, disabled: { "hex-colors": "  " } })).toThrow(/reason/i);
    expect(() => validateConfig({ ...base, exceptions: [{ rule: "hex-colors", file: "app/manifest.ts", reason: "" }] })).toThrow(/reason/i);
    expect(() => validateConfig({ ...base, disabled: { "hex-colors": "Manifest uses browser JSON" } })).not.toThrow();
  });
  it("rejects unknown rules, unsafe paths and invalid text sizes", () => {
    expect(() => validateConfig({ ...base, disabled: { unknown: "typo" } } as never)).toThrow(/rule/i);
    for (const path of ["/app", "../app", "app/../lib", "app\\x", "https://example.invalid"]) {
      expect(() => validateConfig({ ...base, dirs: [path] })).toThrow(/path/i);
    }
    for (const minTextPx of [0, -1, NaN, Infinity]) expect(() => validateConfig({ ...base, minTextPx })).toThrow();
    expect(() => validateConfig({ ...base, exceptions: [{ rule: "hex-colors", file: "**", reason: "too broad" }] })).toThrow();
  });
});
