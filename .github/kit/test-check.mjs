import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect, checkTests, verifyCopy } from "./check.mjs";
import { realpathSync, cpSync, mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const policy = { profile: "saas", signature: "svg", templates: ["backup"], deferred: [] };
const manifest = { profile: "saas", variants: { firma: "svg" }, templates: { backup: "backup.yml" } };
function errors(rows, changes = {}, report = {}) {
  const issues = [];
  inspect({ items: [], warnings: [], files: [], templateFiles: [], adoption: {files: rows}, ...report },
    { ...manifest, ...changes }, policy, (id, message) => issues.push([id, message]));
  return issues;
}

test("a stale vendor file is rejected before use", t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "kit-copy-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(import.meta.dirname, dir, { recursive: true });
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
