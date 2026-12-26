import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// docs/fleet-releases.json is read by the FlyLabs Console from `main`. It
// refuses to update any group when the file is not exactly this shape.

const file = JSON.parse(readFileSync("docs/fleet-releases.json", "utf8")) as Record<string, unknown>;
const changelog = readFileSync("CHANGELOG.md", "utf8");

describe("docs/fleet-releases.json", () => {
  it("has the two lists and nothing else", () => {
    expect(Object.keys(file).sort()).toEqual(["manual", "urgent"]);
  });

  it.each(["manual", "urgent"])("%s: every entry is a released version with a reason", (key) => {
    const rows = file[key];
    expect(Array.isArray(rows)).toBe(true);
    for (const row of rows as { version?: unknown; reason?: unknown }[]) {
      expect(row.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(changelog).toContain(`## [${row.version}]`);
      expect(typeof row.reason === "string" && row.reason.trim().length > 0).toBe(true);
    }
  });
});
