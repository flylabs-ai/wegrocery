import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Agents load AGENTS.md at every start and some cut it at 32 KB without saying
// so: it stays well under, and the detail lives in docs/agents/.
const MAX_BYTES = 24 * 1024;
const DIR = "docs/agents";

const references = readdirSync(DIR)
  .filter((name) => name.endsWith(".md"))
  .map((name) => `${DIR}/${name}`);
const files = ["AGENTS.md", ...references];

// Named on purpose although they are not in the repository.
const ABSENT = new Set([
  "scripts/reconcile-balances.mjs", // removed one-off script, quoted as an example
  "lib/provisioning/app-role.ts", // in the FlyLabs Console repository
]);

function repoPaths(text: string): string[] {
  const quoted = [...text.matchAll(/`([^`\s]+)`/g)].map((match) => match[1]);
  return quoted.filter(
    (value) =>
      /^(app|components|docs|drizzle|lib|public|scripts|test|\.github|\.claude)\/[\w./[\]-]+\.\w+$/.test(value) &&
      !/NNNN|\.\.\./.test(value),
  );
}

function linkedPaths(file: string, text: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((match) => match[1].split("#")[0])
    .filter((target) => target !== "" && !/^[a-z]+:/.test(target))
    .map((target) => path.join(path.dirname(file), target));
}

describe("agent instructions", () => {
  it("keeps AGENTS.md small enough to be read whole", () => {
    expect(Buffer.byteLength(readFileSync("AGENTS.md"))).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("points to every reference file", () => {
    const main = readFileSync("AGENTS.md", "utf8");
    expect(references.filter((file) => !main.includes(`(${file})`))).toEqual([]);
  });

  it.each(files)("%s names only paths that exist", (file) => {
    const text = readFileSync(file, "utf8");
    const missing = [...repoPaths(text), ...linkedPaths(file, text)].filter(
      (target) => !ABSENT.has(target) && !existsSync(target),
    );
    expect(missing).toEqual([]);
  });
});
