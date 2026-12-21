import { describe, expect, it } from "vitest";
import { shouldSyncEmojiValue } from "./emoji-picker-state";

describe("shouldSyncEmojiValue", () => {
  it("syncs a changed non-empty value from the parent", () => {
    expect(shouldSyncEmojiValue("🍎", "🥦")).toBe(true);
  });

  it("keeps a local choice when the prop stays the same or becomes empty", () => {
    expect(shouldSyncEmojiValue("🍎", "🍎")).toBe(false);
    expect(shouldSyncEmojiValue("🍎", "")).toBe(false);
  });
});
