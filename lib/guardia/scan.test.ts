import { describe, expect, it } from "vitest";
import { scanSources } from "./scan";
import { RULE_IDS, type RuleId } from "./rules";
import type { GuardiaConfig } from "./config";

function fixture(files: Record<string, string>, enabled: RuleId[] = ["white-text"], extra: Partial<GuardiaConfig> = {}) {
  const config: GuardiaConfig = { dirs: ["app", "components"], tokenFiles: [],
    disabled: Object.fromEntries(RULE_IDS.filter((id) => !enabled.includes(id)).map((id) => [id, "Not relevant to this isolated fixture"])), ...extra };
  const read = (file: string): string => {
    if (!(file in files)) throw new Error("Missing fixture file");
    return files[file];
  };
  const list = (dir: string) => {
    const names = new Map<string, boolean>();
    for (const file of Object.keys(files)) {
      if (!file.startsWith(dir + "/")) continue;
      const [name, ...rest] = file.slice(dir.length + 1).split("/");
      names.set(name, rest.length > 0);
    }
    return [...names].map(([name, directory]) => ({ name, directory }));
  };
  return () => scanSources({ root: "/fake", read, list, config });
}

describe("scanSources", () => {
  it("returns deterministic relative file and 1-based line, excludes tests and non-TS files", () => {
    const run = fixture({ "/fake/app/z.tsx": "ok\r\ntext-white\r\n", "/fake/app/a.ts": "text-white",
      "/fake/app/no.test.ts": "text-white", "/fake/app/no.spec.tsx": "text-white", "/fake/app/x.js": "text-white" });
    expect(run()).toEqual([{ rule: "white-text", file: "app/a.ts", line: 1 }, { rule: "white-text", file: "app/z.tsx", line: 2 }]);
  });
  it("validates before reading and applies only the named file waiver", () => {
    expect(fixture({}, ["white-text"], { disabled: { "white-text": "" } })).toThrow(/reason/i);
    expect(fixture({ "/fake/app/a.ts": "text-white", "/fake/app/b.ts": "text-white" }, ["white-text"], {
      exceptions: [{ rule: "white-text", file: "app/a.ts", reason: "Synthetic image rendering" }],
    })()).toEqual([{ rule: "white-text", file: "app/b.ts", line: 1 }]);
  });
  it("scans lib only for legacy classes, deduplicates directories and applies directory waivers", () => {
    const run = fixture({ "/fake/app/a.ts": "text-white", "/fake/lib/a.ts": "text-white bg-brand-gray" }, ["white-text", "legacy-classes"], {
      dirs: ["app", "app"], libDirs: ["lib"], exceptions: [{ rule: "white-text", file: "app/**", reason: "Fixture waiver" }],
    });
    expect(run()).toEqual([{ rule: "legacy-classes", file: "lib/a.ts", line: 1 }]);
  });
  it("reads CSS, layout and package only for their enabled checks", () => {
    expect(fixture({ "/fake/app/globals.css": "--color-brand-gray: red;" }, ["legacy-css"], { tokenFiles: ["app/globals.css"] })())
      .toEqual([{ rule: "legacy-css", file: "app/globals.css", line: 1 }]);
    expect(fixture({}, ["font-layout"])).toThrow(/layoutFiles/);
    expect(fixture({}, ["fixed-contrast"], { tokenFiles: ["app/globals.css"] })).toThrow();
  });
  it("rejects traversal and symlinks from the injected listing", () => {
    const config: GuardiaConfig = { dirs: ["app"], tokenFiles: [] };
    for (const entry of [{ name: "../outside.ts", directory: false }, { name: "secret.ts", directory: false, symlink: true }]) {
      expect(() => scanSources({ root: "/fake", config, read: () => "", list: () => [entry] })).toThrow();
    }
  });
});
