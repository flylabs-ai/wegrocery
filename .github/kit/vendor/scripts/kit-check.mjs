#!/usr/bin/env node
// Compares a FlyLabs app with the kit: kit version applied, module versions,
// modules not yet evaluated and the copied skills (Playbook 9.7).
// Usage: node scripts/kit-check.mjs --app <app dir> [--kit <kit dir>] [--brief] [--json] [--sync-skills] [--strict]
// Exit codes: 0 aligned/warnings only, 1 behind, strict file drift or unresolved deferral, 2 usage or file error.

import { appendFileSync, realpathSync, readFileSync, existsSync, readdirSync, statSync, mkdirSync, copyFileSync } from "node:fs";
import { join, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { adoptionMarkdown, adoptionReport, fingerprintCache, firmaExclusions, resolveWithin } from "./kit-adoption.mjs";

export const APP_MANIFEST = "flylabs-kit.json";
const APP_PROFILES = ["saas", "white-label"];

/** Compares dotted numeric versions ("0.10" > "0.9"). */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/** Returns the CHANGELOG.md sections newer than `since`, newest first. */
export function changelogSince(changelog, since) {
  const sections = changelog.split(/^## /m).slice(1);
  return sections
    .map((s) => ({ version: s.split(/[\s(]/)[0], text: `## ${s.trim()}` }))
    .filter((s) => compareVersions(s.version, since) > 0);
}

function listFiles(dir, root = dir, parents = new Set()) {
  if (!existsSync(dir)) return [];
  const canonical = realpathSync(dir);
  if (parents.has(canonical)) throw new Error("Circular skill directory: " + dir);
  const ancestors = new Set(parents).add(canonical);
  return readdirSync(dir).flatMap(name => {
    const path = resolveWithin(root, relative(resolve(root), resolve(dir, name)));
    return statSync(path).isDirectory() ? listFiles(path, root, ancestors) : [path];
  });
}

/** Files that differ between the kit's skill and the app's copy, relative to the skill dir. */
export function skillDiff(kitSkillDir, appSkillDir, appRoot = appSkillDir) {
  const kitFiles = listFiles(kitSkillDir).map(f => relative(kitSkillDir, f));
  const appFiles = listFiles(appSkillDir, appRoot).map(f => relative(appSkillDir, f));
  const changed = kitFiles.filter((f) => {
    const appPath = join(appSkillDir, f);
    return !existsSync(appPath) || !readFileSync(appPath).equals(readFileSync(join(kitSkillDir, f)));
  });
  const extra = appFiles.filter((f) => !kitFiles.includes(f));
  return [...changed, ...extra];
}

/** Accepts legacy version strings and declarations with an app-relative path. */
function moduleDeclaration(value) {
  const version = typeof value === "string" ? value : value?.version;
  return {
    version: typeof version === "string" && version.length > 0 ? version : null,
    path: typeof value === "object" ? value?.path ?? null : null,
  };
}

// Missing profile metadata in older kit manifests applies to every app.
function supportsProfile(mod, profile) {
  return !APP_PROFILES.includes(profile) || !mod.profiles || mod.profiles.includes(profile);
}

/** Manifest metadata issues are warnings, separate from alignment items. */
function manifestWarnings(kit, app, strict = false) {
  const warnings = [];
  if (app.profile == null) warnings.push({ kind: "profile", message: "profile not declared" });
  else if (!APP_PROFILES.includes(app.profile)) {
    warnings.push({ kind: "profile", message: `unknown profile "${app.profile}" (expected saas or white-label)` });
  }
  for (const [name, declaration] of Object.entries(app.modules ?? {})) {
    const mod = kit.modules[name];
    if (mod && !supportsProfile(mod, app.profile)) {
      warnings.push({ kind: "moduleProfile", name, message: `module ${name} does not support profile ${app.profile}` });
    }
    if (moduleDeclaration(declaration).version === null) {
      warnings.push({ kind: "moduleVersion", name, message: `module ${name}: version missing` });
    }
  }
  for (const name of Object.keys(app.templates ?? {})) {
    if (!kit.templates?.[name]) warnings.push({ kind: "template", name, message: `template ${name}: unknown template` });
  }
  if (strict) {
    for (const [name, reason] of Object.entries(app.notAdopted ?? {})) {
      if (typeof reason === "string" && /\bDA\s+DECIDERE\b/i.test(reason)) {
        warnings.push({ kind: "unresolvedDeferral", name, message: `Rinvio ${name} ancora DA DECIDERE` });
      }
    }
  }
  return warnings;
}

/**
 * Pure comparison between the kit manifest and the app manifest.
 * `skills` maps a skill name to the list of differing files.
 */
export function compare(kit, app, skills = {}) {
  const items = [];
  if (compareVersions(app.kit ?? "0", kit.version) < 0) {
    items.push({ kind: "kit", from: app.kit ?? "nessuna", to: kit.version });
  }
  const adopted = app.modules ?? {};
  const notAdopted = app.notAdopted ?? {};
  for (const [name, mod] of Object.entries(kit.modules)) {
    if (name in adopted) {
      const declaration = moduleDeclaration(adopted[name]);
      if (declaration.version === null || compareVersions(declaration.version, mod.version) < 0) {
        const item = { kind: "module", name, from: declaration.version ?? "?", to: mod.version };
        if (declaration.path !== null) item.path = declaration.path;
        items.push(item);
      }
    } else if (!(name in notAdopted) && supportsProfile(mod, app.profile)) {
      items.push({ kind: "newModule", name, to: mod.version, source: mod.from });
    }
  }
  for (const [name, files] of Object.entries(skills)) {
    if (files.length > 0) items.push({ kind: "skill", name, files });
  }
  return items;
}

function declaredChange(app, name, file) {
  const key = `${name}/${file}`;
  return [app.localChanges?.[key], app.notAdopted?.[key], app.notAdopted?.[name]]
    .find((reason) => typeof reason === "string" && reason.trim().length > 0);
}

function fileStatus(target, expected, reason, hash) {
  const actual = hash(target);
  if (!actual) return { status: "missing in app" };
  if (actual === expected) return { status: "ok" };
  return reason ? { status: "modified (declared)", reason } : { status: "modified locally" };
}

/** Only the current module version has known fingerprints in A2. */
function compareFiles(kit, app, appDir, hash) {
  const files = [];
  const excluded = firmaExclusions(kit, app);
  for (const [name, adopted] of Object.entries(app.modules ?? {})) {
    const mod = kit.modules[name];
    const declaration = moduleDeclaration(adopted);
    if (!mod?.files || declaration.path === null || declaration.version === null
      || compareVersions(declaration.version, mod.version) !== 0) continue;
    const moduleDir = resolveWithin(appDir, declaration.path);
    for (const [file, expected] of Object.entries(mod.files).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
      if (name === "firma" && excluded.has(file)) continue;
      const target = resolveWithin(moduleDir, file, appDir);
      files.push({ module: name, file, path: relative(resolve(appDir), target).split(sep).join("/"),
        ...fileStatus(target, expected, declaredChange(app, name, file), hash),
      });
    }
  }
  return files;
}

function compareTemplates(kit, app, appDir, hash) {
  return Object.entries(app.templates ?? {}).flatMap(([name, path]) => {
    const template = kit.templates?.[name];
    if (!template) return [];
    const target = resolveWithin(appDir, path);
    return [{ template: name, path: relative(resolve(appDir), target).split(sep).join("/"),
      ...fileStatus(target, template.sha256, declaredChange(app, "templates", name), hash),
    }];
  });
}

/** Markdown report for an issue or the terminal. `brief` leaves out the kit's changelog text. */
export function report({ kit, app, items, changelog, brief, files = [], templateFiles = [], warnings = manifestWarnings(kit, app) }) {
  const name = app.app ?? "l'app";
  const warningLines = warnings.length > 0
    ? ["", "## Avvisi", "", ...warnings.map((warning) => `- ${warning.message}`), ""]
    : [];
  const fileLines = files.length > 0 ? ["", "## File dei moduli", "",
    ...files.map((file) => `- \`${file.module}/${file.file}\` (\`${file.path}\`): **${file.status}**${file.reason ? `: ${file.reason}` : ""}.`), "",
  ] : [];
  if (templateFiles.length > 0) fileLines.push("", "## File dei template", "",
    ...templateFiles.map((file) => `- \`${file.template}\` (\`${file.path}\`): **${file.status}**${file.reason ? `: ${file.reason}` : ""}.`), "");
  if (items.length === 0) {
    const summary = [...files, ...templateFiles].some((file) => file.status !== "ok")
      ? `L'app ${name}: versioni allineate a FlyLabs Kit ${kit.version}, con scostamenti nei file.`
      : `L'app ${name} è allineata a FlyLabs Kit ${kit.version}.`;
    return [summary, ...warningLines, ...fileLines].join("\n") + "\n";
  }
  const lines = [`# FlyLabs Kit: ${name} è indietro rispetto alla ${kit.version}`, ""];
  for (const it of items) {
    if (it.kind === "kit") lines.push(`- **Playbook e kit:** applicata la ${it.from}, l'ultima è la ${it.to}.`);
    if (it.kind === "module") lines.push(`- **Modulo \`${it.name}\`:** copiata la ${it.from}, l'ultima è la ${it.to}.`);
    if (it.kind === "newModule") {
      lines.push(`- **Modulo nuovo \`${it.name}\` ${it.to}** (da ${it.source}): da adottare, oppure da segnare in \`notAdopted\` con il motivo.`);
    }
    if (it.kind === "skill") lines.push(`- **Skill \`${it.name}\`:** diversa da quella del kit (${it.files.join(", ")}).`);
  }
  lines.push(...warningLines, ...fileLines);
  lines.push(
    "",
    "## Come si allinea",
    "",
    "In una sessione di Claude con questa repo e `flylabs-ai/flylabs-kit`, chiedere:",
    "",
    "> Allinea l'app all'ultimo flylabs-kit seguendo la issue \"FlyLabs Kit\": leggi il CHANGELOG del kit dalla versione applicata, adotta le regole e i moduli nuovi o rimanda quelli che non servono con il motivo, copia la skill, aggiorna `flylabs-kit.json` e apri una PR.",
    "",
  );
  const kitItem = items.find((it) => it.kind === "kit");
  if (kitItem && changelog && !brief) {
    lines.push("## Novità del kit dalla versione applicata", "");
    for (const s of changelogSince(changelog, app.kit ?? "0")) lines.push(s.text, "");
  }
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = { kit: join(dirname(fileURLToPath(import.meta.url)), "..") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--app" || a === "--kit") args[a.slice(2)] = argv[++i];
    else if (a === "--brief") args.brief = true;
    else if (a === "--json") args.json = true;
    else if (a === "--strict") args.strict = true;
    else if (a === "--sync-skills") args.syncSkills = true;
    else throw new Error(`Opzione sconosciuta: ${a}`);
  }
  if (!args.app) throw new Error("Manca --app <cartella dell'app>");
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const kit = JSON.parse(readFileSync(join(args.kit, "kit.json"), "utf8"));
  const manifestPath = resolveWithin(args.app, APP_MANIFEST);
  const app = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
  const skills = {};
  for (const name of kit.skills ?? []) {
    const kitSkill = join(args.kit, "skills", name);
    const appSkill = resolveWithin(args.app, join(".claude", "skills", name));
    if (args.syncSkills) {
      for (const f of listFiles(kitSkill)) {
        const target = resolveWithin(args.app, join(".claude", "skills", name, relative(kitSkill, f)));
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(f, target);
      }
    }
    skills[name] = skillDiff(kitSkill, appSkill, args.app);
  }
  const items = compare(kit, app, skills);
  const hash = fingerprintCache();
  const files = compareFiles(kit, app, args.app, hash);
  const templateFiles = compareTemplates(kit, app, args.app, hash);
  const changelogPath = join(args.kit, "CHANGELOG.md");
  const changelog = existsSync(changelogPath) ? readFileSync(changelogPath, "utf8") : "";
  const modules = Object.fromEntries(Object.entries(app.modules ?? {}).map(([name, value]) => [name, moduleDeclaration(value)]));
  const adoption = adoptionReport(kit, app, args.app, modules, hash);
  const conflicts = adoption.files.filter(row => row.variantConflict);
  for (const row of conflicts) {
    const file = "by-flylabs.tsx";
    const existing = files.find(item => item.module === row.module && item.file === file && item.path === row.path);
    const conflict = { module: row.module, file, path: row.path, status: "variant mismatch", reason: row.reason };
    if (existing) Object.assign(existing, conflict);
    else files.push(conflict);
  }
  const warnings = manifestWarnings(kit, app, args.strict);
  if (args.json) {
    process.stdout.write(`${JSON.stringify({
      kit: kit.version, app: app.kit ?? null, profile: app.profile ?? null,
      modules, items, files, templateFiles, adoption, warnings,
    }, null, 2)}\n`);
  } else {
    const markdown = report({ kit, app, items, files, templateFiles, changelog, warnings, brief: args.brief });
    const details = adoptionMarkdown(adoption);
    // Installed kit-sync workflows reuse stdout to open, edit and close issues.
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, details);
      process.stdout.write(markdown);
    } else process.stdout.write(markdown + details);
  }
  const strictDrift = args.strict && (conflicts.length > 0 ||
    [...files, ...templateFiles].some((file) => ["modified locally", "missing in app"].includes(file.status)));
  process.exitCode = items.length > 0 || strictDrift || warnings.some(w => w.kind === "unresolvedDeferral") ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 2;
  }
}
