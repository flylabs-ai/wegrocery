import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { load, JSON_SCHEMA } from "js-yaml";

const read = path => readFileSync(path, "utf8");
const review = "Compute budget changed. Review wakeups, retry deadlines and rollback in docs/2026-12-17-neon-compute.md.";
const expected = [
  "/api/cron/open-cycles 0 5 * * *",
  "/api/cron/draft-reminders 0 5 * * *",
  "/api/cron/draft-reminders 0 17 * * *",
  "/api/cron/push-deliveries 2 * * * *",
  "/api/cron/push-deliveries 17 5 * * *",
  "/api/cron/push-deliveries 17 17 * * *",
].sort();
function checkCron(jobs) {
  assert.deepEqual(jobs.map(job => job.path + " " + job.schedule).sort(), expected, review);
}
// Daily jobs are in `crons`, the hourly one in `schedules` (Hobby refuses it in `crons`).
const vercel = JSON.parse(read("vercel.json"));
const jobs = [...vercel.crons, ...Object.values(vercel.schedules)];
test("only reviewed Vercel wake windows", () => checkCron(jobs));

function schedules(file, source) {
  const workflow = load(source, { schema: JSON_SCHEMA });
  return (workflow.on?.schedule ?? []).map(job => file + " " + job.cron);
}
test("only reviewed Actions schedules", () => {
  const dir = ".github/workflows/";
  const actual = readdirSync(dir).filter(f => /\.ya?ml$/.test(f))
    .flatMap(file => schedules(file, read(dir + file)));
  assert.deepEqual(actual.sort(), [
    "backup.yml 0 3 * * *", "demo-reset.yml 0 2 * * *",
    "kit-sync.yml 0 6 * * 1", "restore-test.yml 30 4 * * 0",
  ], review);
});

function checkPolling(path, source) {
  // The payment confirmation banner has a bounded, user-triggered refresh.
  if (path === "components/ricarica/pending-refresh.tsx") {
    assert.match(source, /if \(runs >= 10\) clearInterval\(id\);\s*}, 3000\);/, review);
    source = source.replace("const id = setInterval(", "");
  }
  assert.doesNotMatch(source, /\b(setInterval|refetchInterval|refreshInterval|pollingInterval)\b/, path + ": " + review);
}
test("no new periodic polling or shorter foreground cooldown", () => {
  for (const root of ["app", "components", "lib", "public"]) {
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.[cm]?[jt]sx?$/.test(file) || /\.test\./.test(file)) continue;
      const path = root + "/" + file;
      checkPolling(path, read(path));
    }
  }
  assert.match(read("lib/ui/refresh.ts"), /REFRESH_AFTER_HIDDEN_MS = 5 \* 60 \* 1000;/, review);
});
test("rejects minute cron, duplicate probes and new polling", () => {
  assert.throws(() => checkCron([{ ...jobs[0], schedule: "* * * * *" }, ...jobs.slice(1)]), /Compute budget/);
  assert.throws(() => checkCron([...jobs, jobs[0]]), /Compute budget/);
  assert.throws(() => checkPolling("app/page.tsx", "window.setInterval(refresh, 1000)"), /Compute budget/);
  assert.deepEqual(schedules("new.yml", 'on: {schedule: [{cron: "*/5 * * * *"}]}'), ["new.yml */5 * * * *"]);
});
