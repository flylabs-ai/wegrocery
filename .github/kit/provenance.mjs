// Compare the allowlisted files with a local Kit commit. No network or checkout.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { files, source } from "./check.mjs";

export function buildLock(dir, commit, fromGit) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw Error("Use a full Kit commit SHA");
  const sha256 = {};
  for (const name of files) {
    const path = source(dir, name);
    const original = fromGit(commit, name);
    if (realpathSync(path) !== path || !readFileSync(path).equals(original))
      throw Error("Review and align the local copy first: " + name);
    sha256[name] = createHash("sha256").update(original).digest("hex");
  }
  return { commit, sha256 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [kit, commit, option] = process.argv.slice(2);
  if (!kit || !commit || (option && option !== "--print"))
    throw Error("Usage: node .github/kit/provenance.mjs KIT_DIRECTORY COMMIT_SHA [--print]");
  const git = (...args) => execFileSync("git", ["--no-replace-objects", "-C", kit, ...args]);
  if (!/^[0-9a-f]{40}$/.test(commit) || git("cat-file", "-t", commit).toString().trim() !== "commit")
    throw Error("Expected an existing commit SHA");
  const lock = buildLock(import.meta.dirname, commit,
    (sha, name) => git("cat-file", "blob", sha + ":" + name));
  const rendered = JSON.stringify(lock, null, 2) + "\n";
  if (option === "--print") process.stdout.write(rendered);
  else if (rendered !== readFileSync(join(import.meta.dirname, "lock.json"), "utf8"))
    throw Error("The lock does not match the reviewed Kit commit");
  else console.log("Verified Kit provenance at " + commit);
}