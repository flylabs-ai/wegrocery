// Node 24, no network. Run from either checkout with node .github/kit/check.mjs.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const files = [
  "kit.json", "scripts/kit-check.mjs", "scripts/kit-adoption.mjs", "scripts/kit-fingerprint.mjs",
  "skills/changelog-digest/SKILL.md", "skills/flylabs-playbook/SKILL.md",
];
const checks = ["integrity", "execution", "manifest", "drift", "evidence", "tests", "guardia"];
const json = file => JSON.parse(readFileSync(file, "utf8"));
const reason = value => typeof value === "string" && value.trim().length > 0;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);

// Use the two skills already tracked in the app, without vendoring extra copies.
function source(dir, name) {
  return name.startsWith("skills/") ? resolve(import.meta.dirname, "../../.claude", name) : join(dir, "vendor", name);
}

export function verifyCopy(dir) {
  const lock = json(join(dir, "lock.json"));
  if (!/^[0-9a-f]{40}$/.test(lock.commit) || Object.keys(lock.sha256).length !== files.length)
    throw Error("Invalid Kit lock");
  for (const name of files) {
    const file = source(dir, name);
    if (realpathSync(file) !== file ||
        createHash("sha256").update(readFileSync(file)).digest("hex") !== lock.sha256[name])
      throw Error("Kit checksum mismatch: " + name);
  }
  return lock.commit;
}

export function inspect(report, manifest, policy, issue) {
  for (const item of report.warnings) issue("manifest", item.message);
  for (const item of report.items) {
    // The pinned catalog and the weekly sync have different release schedules.
    if (item.kind === "kit") console.log("Kit update available: " + item.to);
    else issue("drift", item.kind + " " + (item.name ?? ""));
  }
  for (const file of [...report.files, ...report.templateFiles]) {
    if (["missing in app", "modified locally"].includes(file.status)) issue("drift", file.path);
  }
  const deferred = manifest.notAdopted ?? {};
  if (!record(deferred) || !record(manifest.localChanges ?? {}) ||
      manifest.profile !== policy.profile || manifest.variants?.firma !== policy.signature)
    issue("manifest", "Invalid profile, signature or exceptions");
  for (const [name, value] of [...Object.entries(manifest.localChanges ?? {}), ...Object.entries(deferred)]) {
    if (!reason(value)) issue("manifest", "Empty exception: " + name);
  }
  for (const name of Object.keys(deferred)) {
    if (!policy.deferred.includes(name) || Object.hasOwn(manifest.modules ?? {}, name))
      issue("manifest", "Unapproved or conflicting deferral: " + name);
  }
  for (const name of policy.templates) {
    if (!manifest.templates?.[name]) issue("manifest", "Missing template: " + name);
  }
  const tests = new Set();
  const evidence = new Map();
  for (const row of report.adoption.files) {
    if (row.status === "da verificare") issue("evidence", row.key);
    if (row.status === "test dichiarato") {
      tests.add(row.test);
      evidence.set(row.key, row.test);
    }
    if (row.status === "adattato" && !reason(row.reason)) issue("manifest", row.key);
  }
  for (const [key, mapping] of Object.entries(manifest.fileAdoption ?? {})) {
    if (mapping.reason !== undefined && !reason(mapping.reason)) issue("manifest", "Empty reason: " + key);
    if (mapping.test !== undefined && !report.adoption.files.some(row => row.key === key && row.status === "da verificare") && evidence.get(key) !== mapping.test)
      issue("evidence", "Unverified test: " + key);
  }
  return tests;
}

// Verify actual results, not just the presence or hash of a test source.
export function checkTests(tests, results, issue) {
  for (const name of tests) {
    const suite = results.find(item => item.name === name);
    if (suite?.status !== "passed" || !suite.assertionResults?.length ||
        suite.assertionResults.some(test => test.status !== "passed")) issue("tests", name);
  }
}

function runGuards(root, app, tests, issue) {
  const dir = mkdtempSync(join(tmpdir(), "kit-ci-"));
  try {
    const output = join(dir, "results.json");
    const hits = join(dir, "guardia.json");
    const paths = [...tests].map(file => resolve(root, file));
    if (paths.some(file => !file.startsWith(app + "/") || !/\.test\.tsx?$/.test(file)))
      throw Error("Invalid declared test path");
    const proc = spawnSync(process.execPath, [
      join(app, "node_modules/vitest/vitest.mjs"), "run", "lib/guardia", ...paths,
      "--reporter=default", "--reporter=json", "--outputFile.json=" + output,
    ], { cwd: app, env: { ...process.env, KIT_GUARDIA_REPORT: hits }, stdio: "inherit" });
    if (proc.status !== 0) issue("execution", "Vitest failed or was interrupted");
    const results = json(output).testResults;
    checkTests(paths, results, issue);
    checkTests(["guardia", "compatibility", "config", "rules", "scan"].map(
      name => join(app, "lib/guardia", name + ".test.ts")), results, issue);
    for (const hit of json(hits)) issue("guardia." + hit.rule, hit.file + ":" + hit.line);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function compare(root, dir) {
  const snapshot = mkdtempSync(join(tmpdir(), "kit-catalog-"));
  try {
    for (const name of files) {
      if (!name.startsWith("scripts/")) cpSync(source(dir, name), join(snapshot, name));
    }
    return spawnSync(process.execPath, [join(dir, "vendor/scripts/kit-check.mjs"),
      "--kit", snapshot, "--app", root, "--strict", "--json"], { encoding: "utf8" });
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}

export function validatePolicy(policy) {
  const validList = items => Array.isArray(items) && items.every(reason) &&
    new Set(items).size === items.length;
  if (!record(policy) || !record(policy.rules) ||
      !["saas", "white-label"].includes(policy.profile) ||
      !["svg", "inline"].includes(policy.signature) ||
      !validList(policy.deferred) || !validList(policy.templates) ||
      checks.some(key => !Object.hasOwn(policy.rules, key)) ||
      Object.keys(policy.rules).some(key => !checks.includes(key) && !/^guardia\.[a-z-]+$/.test(key)) ||
      Object.values(policy.rules).some(level => !["warn", "error"].includes(level)))
    throw Error("Invalid kit-ci.json");
}

// Exit 2 identifies incomplete observations, which never count towards promotion.
export function assessment(policy, log = console.log) {
  validatePolicy(policy);
  let failures = 0, warnings = 0, incomplete = false;
  function issue(id, message) {
    if (id === "integrity" || id === "execution") incomplete = true;
    const level = policy.rules[id] ?? policy.rules.guardia;
    if (level === "error") failures++;
    else warnings++;
    const safe = String(message).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
    log("::" + (level === "error" ? "error" : "warning") + "::" + id + " " + safe);
  }
  function finish() {
    log("Kit CI: " + failures + " errors, " + warnings + " warnings");
    if (failures) return 1;
    return incomplete ? 2 : 0;
  }
  return { issue, finish };
}

export function run(root, observe = false, log = console.log) {
  let policy, assessmentResult;
  try {
    policy = json(join(root, "kit-ci.json"));
    assessmentResult = assessment(policy, log);
  } catch {
    // Without a readable policy only the workflow knows the rollout stage.
    log((observe ? "::warning::" : "::error::") + "Missing or invalid kit-ci.json");
    return observe ? 2 : 1;
  }
  const { issue, finish } = assessmentResult;
  const dir = join(root, ".github/kit");
  const app = existsSync(join(root, "web/guardia.config.ts")) ? join(root, "web") : root;
  let tests = new Set();
  let verified = false;
  try {
    console.log("FlyLabs Kit " + verifyCopy(dir));
    verified = true;
    const result = compare(root, dir);
    if (![0, 1].includes(result.status)) throw Error(result.stderr || "kit-check failed");
    const report = JSON.parse(result.stdout);
    if (!report.adoption.files.length) throw Error("Empty Kit report");
    tests = inspect(report, json(join(root, "flylabs-kit.json")), policy, issue);
    console.log(report.adoption.files.length + " files, " + tests.size + " declared tests");
  } catch (error) {
    issue(verified ? "execution" : "integrity", error.message);
  }
  try {
    runGuards(root, app, tests, issue);
  } catch (error) {
    issue("execution", error.message);
  }
  return finish();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = run(realpathSync(resolve(import.meta.dirname, "../..")), process.argv.includes("--observe"));
