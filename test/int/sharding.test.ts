import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DURATIONS, splitByDuration } from "./sharding";

const files = Object.keys(DURATIONS);

describe("integration test parts", () => {
  it("runs every file in exactly one part, a new file too", () => {
    const all = [...files, "lib/new.integration.test.ts"];
    const split = splitByDuration(all, 3).flatMap((part) => part.files);
    expect(split.toSorted()).toEqual(all.toSorted());
  });

  it("gives the same answer whatever the order of the files", () => {
    expect(splitByDuration(files.toReversed(), 3)).toEqual(splitByDuration(files, 3));
  });

  it("keeps the three parts within 10% of each other", () => {
    const totals = splitByDuration(files, 3).map((part) => part.seconds);
    expect(Math.max(...totals)).toBeLessThan(Math.min(...totals) * 1.1);
  });

  it("lists only files that exist: rename or remove the line with the file", () => {
    expect(files.filter((file) => !existsSync(file))).toEqual([]);
  });
});
