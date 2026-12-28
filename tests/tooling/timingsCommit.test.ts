import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { MEASURED, timingsMeasurers, WEEKLY_REPORT } from "../helpers/timingsCommit.ts";
import { loadWorkflow, step } from "../helpers/workflow.ts";

const ci = loadWorkflow("ci.yml");
const workflow = loadWorkflow("e2e-timings.yml");

test("one place regenerates the weekly timings: e2e-timings.yml, from the report ci.yml keeps", () => {
  assert.deepEqual(timingsMeasurers().map((c) => `${c.file}:${c.id}`), ["e2e-timings.yml:measure"]);
});

test("ci.yml keeps a report only from a green weekly run, and e2e-timings.yml reads that one", () => {
  const report = ci.jobs["browser-report"];
  const uploads = Object.values(ci.jobs).flatMap((j) => (j.steps ?? []).filter((s) => s.with?.name === WEEKLY_REPORT));
  assert.equal(report.env?.KEEP_REPORT, MEASURED);
  assert.deepEqual(uploads.map((s) => [s.if, s.with?.path]), [["${{ env.KEEP_REPORT == 'true' }}", "merged-report.json"]]);
  assert.match(step(workflow.jobs.measure, "report").run ?? "", new RegExp(`/actions/runs/\\$RUN/artifacts\\?name=${WEEKLY_REPORT}"`));
  assert.match(step(workflow.jobs.measure, "Fetch the merged report").run ?? "", new RegExp(`^gh run download "\\$RUN" --name ${WEEKLY_REPORT} --dir "\\$RUNNER_TEMP/report"$`));
});

for (const count of ["0", "1"]) {
  test(`a scheduled run that kept ${count} reports is ${count === "0" ? "a notice and nothing measured" : "measured from"}, not a red`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "timings-commit-"));
    try {
      const output = path.join(dir, "output");
      writeFileSync(path.join(dir, "gh"), `#!/usr/bin/env bash\necho ${count}\n`);
      chmodSync(path.join(dir, "gh"), 0o755);
      const run = spawnSync("bash", ["-e", "-c", step(workflow.jobs.measure, "report").run ?? "exit 9"], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: "o/r", RUN: "7" },
        encoding: "utf8",
      });
      assert.equal(run.status, 0, run.stderr);
      assert.equal(readFileSync(output, "utf8"), `count=${count}\n`);
      assert.equal(/^::notice::/m.test(run.stdout), count === "0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("a red run is filed by the workflow itself: workflow-watch.yml reads only scheduled ones for a red", () => {
  const { report } = workflow.jobs;
  assert.deepEqual([report.needs, report.if], ["measure", "failure()"]);
  assert.deepEqual(report.permissions, { contents: "read", issues: "write" });
  const last = report.steps?.at(-1)?.run ?? "";
  assert.match(last, /bash tools\/ci\/report-to-tracker\.sh "[^"]+" timings-failure\.md bug needs-triage\n?$/);
  assert.doesNotMatch(last, /workflow-red|Workflow red on main/, "workflow-watch.yml would close it on its next run");
});
