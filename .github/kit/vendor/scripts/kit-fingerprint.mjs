#!/usr/bin/env node
// Usage: node scripts/kit-fingerprint.mjs [--kit <kit dir>] [--check]
// Exit codes: 0 up to date/written, 1 stale (--check), 2 usage or file error.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Normalize line endings without decoding or corrupting non-UTF-8 bytes. */
export function fingerprintFile(path) {
  const normalized = readFileSync(path).toString("latin1").replace(/\r\n?/g, "\n");
  return createHash("sha256").update(normalized, "latin1").digest("hex");
}

function moduleFiles(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return moduleFiles(join(dir, entry.name), relative);
    if (entry.isSymbolicLink()) throw new Error(`Registry symlinks are not supported: ${relative}`);
    return entry.isFile() && entry.name !== "README.md" && !/\.test\./.test(entry.name) ? [relative] : [];
  });
}

export function moduleFingerprints(dir) {
  return Object.fromEntries(moduleFiles(dir).sort().map((file) => [file, fingerprintFile(join(dir, file))]));
}

function main() {
  let kitDir = fileURLToPath(new URL("../", import.meta.url));
  let check = false;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check") check = true;
    else if (argv[i] === "--kit" && argv[i + 1] && !argv[i + 1].startsWith("--")) kitDir = argv[++i];
    else throw new Error(`Unknown or incomplete option: ${argv[i]}`);
  }
  const manifestPath = join(kitDir, "kit.json");
  const kit = JSON.parse(readFileSync(manifestPath, "utf8"));
  const stale = [];
  for (const [name, mod] of Object.entries(kit.modules)) {
    const files = moduleFingerprints(join(kitDir, "registry", name));
    const recorded = mod.files ?? {};
    for (const file of [...new Set([...Object.keys(files), ...Object.keys(recorded)])].sort()) {
      if (files[file] !== recorded[file]) stale.push(`${name}/${file}`);
    }
    mod.files = files;
  }
  if (kit.templates) {
    kit.templates = Object.fromEntries(Object.entries(kit.templates).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([name, template]) => {
        const sha256 = fingerprintFile(join(kitDir, "templates", template.path));
        if (sha256 !== template.sha256) stale.push(`templates/${template.path}`);
        return [name, { ...template, sha256 }];
      }));
  }
  if (check) {
    if (stale.length > 0) {
      process.stderr.write(`Kit fingerprints are stale:\n${stale.map((file) => `- ${file}`).join("\n")}\nRun: node scripts/kit-fingerprint.mjs\n`);
      process.exitCode = 1;
    }
  } else {
    writeFileSync(manifestPath, `${JSON.stringify(kit, null, 2)}\n`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 2;
  }
}
