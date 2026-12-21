import { buildLock } from "./provenance.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { files, source, assessment, run, validatePolicy, inspect, checkTests, verifyCopy } from "./check.mjs";
import { mkdirSync, readFileSync, writeFileSync, realpathSync, mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const policy = { profile: "saas", signature: "svg", templates: ["backup"], deferred: [] };
const manifest = { profile: "saas", variants: { firma: "svg" }, templates: { backup: "backup.yml" } };
function errors(rows, changes = {}, report = {}) {
  const issues = [];
  inspect({ items: [], warnings: [], files: [], templateFiles: [], adoption: {files: rows}, ...report },
    { ...manifest, ...changes }, policy, (id, message) => issues.push([id, message]));
  return issues;
}

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "kit-copy-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, ".github/kit");
  const original = (_, name) => Buffer.from("fixture " + name);
  for (const name of files) {
    const file = source(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, original(null, name));
  }
  const lock = buildLock(dir, "a".repeat(40), original);
  writeFileSync(join(dir, "lock.json"), JSON.stringify(lock));
  return { dir, original, lock };
}

test("a stale vendor file is rejected before use", t => {
  const { dir } = fixture(t);
  assert.match(verifyCopy(dir), /^[0-9a-f]{40}$/);
  appendFileSync(join(dir, "vendor/scripts/kit-check.mjs"), "// modified");
  assert.throws(() => verifyCopy(dir), /checksum mismatch/);
});

test("strict success cannot mask an unverified adoption or template drift", () => {
  assert.deepEqual(errors([]), []);
  assert.deepEqual(errors([{ key: "firma/paths.ts", status: "da verificare" }]),
    [["evidence", "firma/paths.ts"]]);
  assert.deepEqual(errors([], {}, { templateFiles: [{status: "missing in app", path: "backup.yml"}] }),
    [["drift", "backup.yml"]]);
});

test("rejects blank reasons, hidden deferrals and missing templates", () => {
  for (const patch of [{localChanges: {a: " "}}, {notAdopted: {firma: "later"}},
    {templates: {}}, {variants: {firma: "inline"}}, {fileAdoption: {a: {reason: ""}}}])
    assert.equal(errors([], patch)[0][0], "manifest");
});

test("a missing, skipped or failed test cannot satisfy evidence", () => {
  for (const status of ["missing", "pending", "failed", "passed"]) {
    const issues = [];
    const results = status === "missing" ? [] : [{ name: "test.ts", status: "passed", assertionResults: [{ status }] }];
    checkTests(["test.ts"], results, id => issues.push(id));
    assert.deepEqual(issues, status === "passed" ? [] : ["tests"]);
  }
});

test("a newer catalog alone is informational", () => {
  assert.deepEqual(errors([], {}, { items: [{ kind: "kit", to: "0.36" }] }), []);
  assert.equal(errors([], {}, { items: [{ kind: "module", name: "ui" }] })[0][0], "drift");
});

const configured = JSON.parse(readFileSync(join(import.meta.dirname, "../../kit-ci.json"), "utf8"));

test("missing and invalid policies exclude observations and fail enforcement", t => {
  const dir = mkdtempSync(join(tmpdir(), "kit-policy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const content of [undefined, "{", "null", "{}"]) {
    if (content !== undefined) writeFileSync(join(dir, "kit-ci.json"), content);
    assert.equal(run(dir, true, () => {}), 2);
    assert.equal(run(dir, false, () => {}), 1);
  }
  validatePolicy(configured);
  for (const patch of [{ rules: {} }, { deferred: [""] }, { templates: null },
    { rules: { ...configured.rules, evidence: "off" } }, { rules: { ...configured.rules, typo: "warn" } }])
    assert.throws(() => validatePolicy({ ...configured, ...patch }), /Invalid kit-ci/);
});

test("each rule can be promoted and rolled back without disabling other failures", () => {
  for (const id of Object.keys(configured.rules)) {
    const rules = { ...configured.rules, [id]: "error" };
    const blocking = assessment({ ...configured, rules }, () => {});
    blocking.issue(id, "synthetic regression");
    assert.equal(blocking.finish(), 1, id);

    rules[id] = "warn";
    const other = id === "drift" ? "tests" : "drift";
    rules[other] = "error";
    const restored = assessment({ ...configured, rules }, () => {});
    restored.issue(id, "one exception");
    assert.equal(restored.finish(), ["integrity", "execution"].includes(id) ? 2 : 0, id);
    restored.issue(other, "unrelated regression");
    assert.equal(restored.finish(), 1, id);
  }
});


test("rebuild the lock from reviewed bytes only, without trusting changed files", t => {
  const { dir, original, lock } = fixture(t);
  assert.equal(Object.keys(lock.sha256).length, 6);
  assert.throws(() => buildLock(dir, "main", original), /full Kit commit/);
  assert.throws(() => buildLock(dir, lock.commit, () => Buffer.from("changed")), /align/);
});
