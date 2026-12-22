import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { committersIn, keepsReport, MEASURED, timingsCommitters, WEEKLY_REPORT } from "../helpers/timingsCommit.ts";
import { loadWorkflow, step } from "../helpers/workflow.ts";

const ci = loadWorkflow("ci.yml");
const workflow = loadWorkflow("e2e-timings.yml");

test("one place commits the weekly timings: ci.yml, or e2e-timings.yml from the report ci.yml keeps", () => {
  const inCi = committersIn("ci.yml", ci);
  assert.equal(inCi.length > 0, !keepsReport(ci), inCi.length > 0 ? "both would commit" : "neither would commit");
  assert.deepEqual(timingsCommitters().map((c) => `${c.file}:${c.id}`).sort(), [...inCi.map(() => "ci.yml:browser-report"), "e2e-timings.yml:commit"]);
});

test("ci.yml keeps a report only from a green weekly run, and e2e-timings.yml reads that one", () => {
  const report = ci.jobs["browser-report"];
  const uploads = Object.values(ci.jobs).flatMap((j) => (j.steps ?? []).filter((s) => s.with?.name === WEEKLY_REPORT));
  if (keepsReport(ci)) {
    assert.equal(report.env?.KEEP_REPORT, MEASURED);
    const [first, again] = uploads;
    assert.equal(uploads.length, 2);
    assert.equal(first.if, "${{ env.KEEP_REPORT == 'true' }}");
    assert.equal(again.if, `\${{ !cancelled() && steps.${first.id}.outcome == 'failure' }}`);
    for (const s of uploads) assert.equal(s.with?.path, "merged-report.json");
  }
  assert.match(step(workflow.jobs.commit, "report").run ?? "", new RegExp(`/actions/runs/\\$RUN/artifacts\\?name=${WEEKLY_REPORT}"`));
  assert.match(step(workflow.jobs.commit, "Fetch the merged report").run ?? "", new RegExp(`^gh run download "\\$RUN" --name ${WEEKLY_REPORT} --dir "\\$RUNNER_TEMP/report"$`));
});

for (const count of ["0", "1"]) {
  test(`a scheduled run that kept ${count} reports is ${count === "0" ? "a notice and no commit" : "committed from"}, not a red`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "timings-commit-"));
    try {
      const output = path.join(dir, "output");
      writeFileSync(path.join(dir, "gh"), `#!/usr/bin/env bash\necho ${count}\n`);
      chmodSync(path.join(dir, "gh"), 0o755);
      const run = spawnSync("bash", ["-e", "-c", step(workflow.jobs.commit, "report").run ?? "exit 9"], {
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

test("a red commit is filed by the workflow itself: workflow-watch.yml reads only scheduled ones for a red", () => {
  const { report } = workflow.jobs;
  assert.deepEqual([report.needs, report.if], ["commit", "failure()"]);
  assert.deepEqual(report.permissions, { contents: "read", issues: "write" });
  const last = report.steps?.at(-1)?.run ?? "";
  assert.match(last, /bash tools\/ci\/report-to-tracker\.sh "[^"]+" timings-failure\.md bug needs-triage\n?$/);
  assert.doesNotMatch(last, /workflow-red|Workflow red on main/, "workflow-watch.yml would close it on its next run");
});
