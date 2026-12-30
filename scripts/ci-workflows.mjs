import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { load } from "js-yaml";

function workflow(file) {
  return load(readFileSync(new URL(`../.github/workflows/${file}.yml`, import.meta.url), "utf8"));
}

test("UI check subscribes to the completed demo reset by its current name", () => {
  const trigger = workflow("ui-check").on.workflow_run;
  assert.deepEqual(trigger.workflows, [workflow("demo-reset").name]);
  assert.deepEqual(trigger.types, ["completed"]);
});

const PR_ONLY = "github.event_name == 'pull_request' && !github.event.pull_request.draft";
const PUSH_TOO = "github.event_name == 'push' || !github.event.pull_request.draft";

test("a draft PR runs no job, and Ready for review starts them all", () => {
  const { jobs, on } = workflow("ci");
  assert.deepEqual(on.pull_request.types, ["opened", "synchronize", "reopened", "ready_for_review"]);
  const { "ci-required": gate, ...upstream } = jobs;
  assert.equal(gate.steps[0].env.DRAFT, "${{ github.event.pull_request.draft == true }}");
  for (const [id, job] of Object.entries(upstream)) {
    assert.equal(job.if, id === "compute-budget" ? PUSH_TOO : PR_ONLY, id);
  }
});

test("ci-required covers every job and permits only expected main push skips", () => {
  const { jobs, on } = workflow("ci");
  const { "ci-required": gate, ...upstream } = jobs;
  assert.ok(gate, "missing final job");
  assert.deepEqual(on.push.branches, ["main"]);
  assert.deepEqual(gate.needs.toSorted(), Object.keys(upstream).sort());
  assert.equal(gate.if, "always()");
  const [step] = gate.steps;
  assert.equal(step.env.NEEDS, "${{ toJSON(needs) }}");

  for (const event of ["pull_request", "push"]) {
    const expected = Object.fromEntries(Object.entries(upstream).map(([id, job]) => {
      return [id, { result: event === "push" && job.if === PR_ONLY ? "skipped" : "success" }];
    }));
    function run(results, draft = "false") {
      const { status, error } = spawnSync("bash", ["-eo", "pipefail", "-c", step.run], {
        env: { PATH: process.env.PATH, GITHUB_EVENT_NAME: event, NEEDS: JSON.stringify(results), DRAFT: draft },
      });
      assert.ifError(error);
      return status;
    }
    assert.equal(run(expected), 0, event);
    if (event === "pull_request") assert.equal(run(expected, "true"), 1, "a draft never passes the gate");
    for (const id of gate.needs) {
      for (const result of ["failure", "cancelled", "skipped"]) {
        if (result === expected[id].result) continue;
        assert.equal(run({ ...expected, [id]: { result } }), 1, `${event} ${id} ${result}`);
      }
    }
  }
});

test("upstream integration requires Neon even for Dependabot", () => {
  const step = workflow("ci").jobs.integration.steps.find(s => s.id === "neon");
  function check(repository, key, project) {
    return spawnSync("bash", ["-e", "-c", step.run], {
      env: { GITHUB_REPOSITORY: repository, HAS_KEY: key, NEON_PROJECT_ID: project, GITHUB_OUTPUT: "/dev/null" },
    }).status;
  }
  assert.equal(check("flylabs-ai/wegrocery", "false", "project"), 1);
  assert.equal(check("flylabs-ai/wegrocery", "true", ""), 1);
  assert.equal(check("flylabs-ai/wegrocery", "true", "project"), 0);
  assert.equal(check("example/fork", "false", ""), 0);
});
