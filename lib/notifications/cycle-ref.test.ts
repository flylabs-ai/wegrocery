import { describe, expect, it } from "vitest";
import { cycleIdFromHref } from "./cycle-ref";

describe("cycleIdFromHref", () => {
  it("reads the cycleId of a link", () => {
    expect(cycleIdFromHref("/storico?cycleId=abc")).toBe("abc");
    expect(cycleIdFromHref("/ordine?x=1&cycleId=a%20b#top")).toBe("a b");
  });
  it("is null without one", () => {
    expect(cycleIdFromHref("/storico")).toBeNull();
    expect(cycleIdFromHref("/ordine?cycleId=")).toBeNull();
    expect(cycleIdFromHref(null)).toBeNull();
  });
});
