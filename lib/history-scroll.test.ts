import { describe, expect, it } from "vitest";
import { shouldScrollToCycle } from "./history-scroll";

describe("shouldScrollToCycle", () => {
  it("keeps a deep link pending until the orders tab is active", () => {
    expect(shouldScrollToCycle("cycle-1", "movimenti")).toBe(false);
    expect(shouldScrollToCycle("cycle-1", "ordini")).toBe(true);
    expect(shouldScrollToCycle(null, "ordini")).toBe(false);
  });
});
