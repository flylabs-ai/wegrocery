import { describe, expect, it } from "vitest";
import { hasMergePreviewSelection } from "./merge-preview-state";

describe("hasMergePreviewSelection", () => {
  it("requires an open dialog and both members", () => {
    expect(hasMergePreviewSelection(false, "survivor", "absorbed")).toBe(false);
    expect(hasMergePreviewSelection(true, null, "absorbed")).toBe(false);
    expect(hasMergePreviewSelection(true, "survivor", null)).toBe(false);
    expect(hasMergePreviewSelection(true, "survivor", "absorbed")).toBe(true);
  });
});
