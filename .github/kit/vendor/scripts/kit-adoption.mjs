import { lstatSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fingerprintFile } from "./kit-fingerprint.mjs";

function outside(root, target) {
  const rel = relative(root, target);
  return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

// Resolve each existing ancestor too. A missing leaf must not hide an external symlink.
export function resolveWithin(root, path, boundary = root) {
  const invalid = () => new Error(`Expected a relative path within ${root}: ${path}`);
  if (typeof path !== "string" || !path || isAbsolute(path)) throw invalid();
  const target = resolve(root, path);
  if (outside(resolve(root), target)) throw invalid();
  if (!lstatSync(boundary, { throwIfNoEntry: false })) return target;
  const base = realpathSync(boundary);
  let current = base;
  for (const part of relative(resolve(boundary), target).split(sep)) {
    current = join(current, part);
    const entry = lstatSync(current, { throwIfNoEntry: false });
    if (!entry) break;
    if (entry.isSymbolicLink()) {
      current = realpathSync(current);
      if (outside(base, current)) throw invalid();
    }
  }
  return target;
}

export function fingerprintCache() {
  const hashes = new Map();
  return target => {
    if (!statSync(target, { throwIfNoEntry: false })?.isFile()) return null;
    const key = realpathSync(target);
    if (!hashes.has(key)) hashes.set(key, fingerprintFile(key));
    return hashes.get(key);
  };
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Only the catalog can exempt files. Legacy manifests keep the full comparison.
export function firmaExclusions(kit, app) {
  if (app.variants === undefined) return new Set();
  if (!object(app.variants)) throw new Error("Invalid variants");
  const variant = app.variants.firma;
  if (variant === undefined) return new Set();
  const choices = kit.modules.firma?.variantExclusions;
  if (typeof variant !== "string" || !choices || !Object.hasOwn(choices, variant))
    throw new Error("Invalid variants.firma");
  return new Set(choices[variant]);
}

function classify(row, mapping, applicable, deferred) {
  if (!applicable) return "non applicabile";
  if (deferred && !row.path) return "rinviato";
  if (!row.current || !row.fileHash) return "da verificare";
  if (row.originHash === row.fileHash) return "identico";
  if (mapping.originHash !== row.originHash || mapping.fileHash !== row.fileHash) return "da verificare";
  if (mapping.test != null || mapping.testHash != null)
    return row.testHash && mapping.testHash === row.testHash ? "test dichiarato" : "da verificare";
  return row.reason ? "adattato" : "da verificare";
}

// This is evidence about files only. It never imports or runs the app's tests.
export function adoptionReport(kit, app, appDir, modules, hash) {
  const excluded = firmaExclusions(kit, app);
  const mappings = app.fileAdoption ?? {};
  if (!object(mappings)) throw new Error("Invalid fileAdoption");
  const files = [];
  const gaps = new Set();
  const owners = new Map();
  const unknown = new Set(Object.keys(mappings));
  for (const [name, mod] of Object.entries(kit.modules)) {
    const declaration = modules[name];
    const version = declaration?.version ?? null;
    const moduleRoot = declaration?.path == null ? null : resolveWithin(appDir, declaration.path);
    for (const [file, originHash] of Object.entries(mod.files ?? {})) {
      const key = name + "/" + file;
      const mapping = unknown.delete(key) ? mappings[key] : {};
      if (!object(mapping)) throw new Error("Invalid fileAdoption entry: " + key);
      const policy = mod.filePolicy?.[file] ?? {};
      const profiles = policy.profiles ?? mod.profiles;
      const inProfile = !profiles || (profiles.length > 0 &&
        (!["white-label","saas"].includes(app.profile) || profiles.includes(app.profile)));
      const applicable = inProfile && !(name === "firma" && excluded.has(file));
      const path = mapping.path ?? (moduleRoot ? join(declaration.path, file) : null);
      const target = path == null ? null : resolveWithin(appDir, path);
      const test = mapping.test == null ? null : resolveWithin(appDir, mapping.test);
      if (target) {
        const canonical = lstatSync(target, { throwIfNoEntry: false }) ? realpathSync(target) : target;
        if (owners.has(canonical) && (mapping.path != null || owners.get(canonical).explicit))
          throw new Error("Ambiguous mapping: " + key + " / " + owners.get(canonical).key);
        owners.set(canonical, { key, explicit: mapping.path != null });
        if (test && statSync(test, { throwIfNoEntry: false }) && realpathSync(test) === canonical)
          throw new Error("Test and source must differ: " + key);
      }
      const deferred = app.notAdopted?.[key] ?? app.notAdopted?.[name];
      const reason = [mapping.reason, app.localChanges?.[key], deferred]
        .find(value => typeof value === "string" && value.trim()) ?? null;
      const current = version === mod.version;
      const row = { key, module: name, category: policy.category ?? "app", version, expected: mod.version,
        current, path, reason, originHash, fileHash: current && applicable && target ? hash(target) : null,
        test: mapping.test ?? null, testHash: current && applicable && test ? hash(test) : null };
      row.status = classify(row, mapping, applicable, typeof deferred === "string" && deferred.trim());
      // The registry component is inline. Declaring SVG must not hide its ./paths import.
      if (key === "firma/by-flylabs.tsx" && app.variants?.firma === "svg" && row.status === "identico") {
        row.variantConflict = true;
        row.status = "da verificare";
        row.reason = "Il componente del registro importa ./paths. Usa inline con paths.ts oppure il componente SVG adattato.";
      }
      if (row.status === "da verificare") gaps.add(name);
      files.push(row);
    }
  }
  if (unknown.size) throw new Error("Unknown fileAdoption keys: " + [...unknown].join(", "));
  return { gaps: [...gaps], files };
}

const cell = value => String(value ?? "-").replace(/[\r\n|`<>]/g, " ").replace(/@/g, "@\u200b");
export function adoptionMarkdown({ gaps, files }) {
  if (!files.length) return "";
  return [
    `\n## Adozione per file · ${gaps.length} moduli da verificare`, "",
    "| File | Categoria | App / Kit | Percorso | Stato | Motivo | Test dichiarato |",
    "|---|---|---|---|---|---|---|",
    ...files.map(f => "| " + [f.key, f.category, (f.version ?? "?") + " / " + f.expected,
      f.path, f.status, f.reason, f.test].map(v => "`" + cell(v) + "`").join(" | ") + " |"),
    "",
  ].join("\n");
}
