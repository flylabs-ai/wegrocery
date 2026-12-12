import { describe, expect, it } from "vitest";
import { parseDoneIds } from "./cycle-todo-store";

describe("parseDoneIds", () => {
  it("keeps stored string ids and ignores other values", () => {
    expect(parseDoneIds('["cycle:open", 2, null, "cycle:send"]')).toEqual(new Set(["cycle:open", "cycle:send"]));
  });

  it.each([null, "", "not json", "{}"])("returns no ids for invalid storage %s", (raw) => {
    expect(parseDoneIds(raw)).toEqual(new Set());
  });
});
