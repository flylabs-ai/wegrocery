import { writeFileSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";
import config from "../../guardia.config";
import { scanSources } from "./scan";

const root = realpathSync(resolve(import.meta.dirname, "../.."));

// These three module aliases have canonical sources. Never traverse the links.
const aliases = new Map([
  [join(root, "lib/brand/theme.ts"), "../theme.ts"],
  [join(root, "lib/brand/theme-choice.tsx"), "../../components/profile/theme-row.tsx"],
  [join(root, "lib/pwa/sw-core.js"), "../../public/sw-core.js"],
]);

function checkPath(file: string) {
  if (realpathSync(file) !== file) throw new Error(`Unexpected symlink: ${file}`);
}

it("keeps the application on the configured design rules", () => {
  for (const [file, link] of aliases) {
    checkPath(dirname(file));
    const target = resolve(dirname(file), link);
    checkPath(target);
    if (readlinkSync(file) !== link || !lstatSync(target).isFile()) {
      throw new Error(`Unexpected alias: ${file}`);
    }
  }
  const hits = scanSources({
    root, config,
    read(file) {
      checkPath(file);
      return readFileSync(file, "utf8");
    },
    list(dir) {
      checkPath(dir);
      return readdirSync(dir, { withFileTypes: true })
        .filter(entry => !aliases.has(join(dir, entry.name)))
        .map(entry => ({
          name: entry.name, directory: entry.isDirectory(), symlink: entry.isSymbolicLink(),
        }));
    },
  });
  // The CI runner applies the configured severity to every reported hit.
  if (process.env.KIT_GUARDIA_REPORT) {
    writeFileSync(process.env.KIT_GUARDIA_REPORT, JSON.stringify(hits), { flag: "wx" });
    return;
  }
  expect(hits, hits.map(({ file, line, rule }) => `${file}:${line} ${rule}`).join("\n")).toEqual([]);
});
