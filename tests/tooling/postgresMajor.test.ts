import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { workflowFiles, type Workflow } from "../helpers/workflow.ts";
import { outputFromManifest } from "../helpers/workflowOutput.ts";

/**
 * Production's major (`deploy/runtime.json`) is the one every other Postgres in the project
 * follows (its images: tests/tooling/postgresImage.test.ts). A dump is only portable backwards, so
 * a CI client newer than its service container fails the restore proof.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const readRepoFile = (...parts: string[]) => readFileSync(path.join(repoRoot, ...parts), "utf8");

const major: number = JSON.parse(readRepoFile("deploy", "runtime.json")).postgres;
const ci = readRepoFile(".github", "workflows", "ci.yml");

const NEXT = { postgres: 97, postgresImage: "registry.test/postgres:97-alpine" };

// The install command, not a mention of it: an error message naming the package would otherwise satisfy this on its own.
const CLIENT = /apt-get install[^\n]*postgresql-client-(\d+|"?\$\{?PG_MAJOR\}?"?)/g;

/** The clients a workflow installs that are neither the manifest's major nor read from the manifest, and how many it installs. */
function clients(source: string): { installed: number; stray: string[] } {
  const workflow = parse(source) as Workflow;
  const found = Object.entries(workflow.jobs).flatMap(([job, { steps = [] }]) =>
    steps.flatMap((step) => [...(step.run ?? "").matchAll(CLIENT)].map(([, client]) => ({ job, step, client: client! }))),
  );
  const stray = found.filter(({ job, step, client }) => {
    if (/^\d/.test(client)) return Number(client) !== major;
    if (outputFromManifest(workflow, job, String(step.env?.PG_MAJOR ?? ""), NEXT) !== String(NEXT.postgres)) return true;
    // Debian's pg_wrapper runs a local cluster's own major, and the runner's image carries a cluster.
    return !/^\s*echo "?\/usr\/lib\/postgresql\/\$\{?PG_MAJOR\}?\/bin"? >> "\$GITHUB_PATH"$/m.test(step.run!);
  });
  return { installed: found.length, stray: stray.map((s) => `${s.job}: ${s.client}`) };
}

describe("every Postgres client in the project is production's major", () => {
  test("the manifest names one", () => {
    assert.ok(Number.isInteger(major), "deploy/runtime.json names no postgres major");
  });

  test("every workflow's clients match it", () => {
    for (const name of workflowFiles()) {
      assert.deepEqual(clients(readRepoFile(".github", "workflows", name)).stray, [], name);
    }
  });

  test("ci.yml installs a Postgres client", () => {
    assert.ok(clients(ci).installed > 0, "ci.yml installs no Postgres client");
  });

  const install = 'sudo apt-get install -y postgresql-client-"$PG_MAJOR"';
  const onPath = 'echo "/usr/lib/postgresql/$PG_MAJOR/bin" >> "$GITHUB_PATH"';
  const reads = `node -p '"major=" + JSON.parse(require("fs").readFileSync("deploy/runtime.json")).postgres' >> "$GITHUB_OUTPUT"`;
  const planted = (run: string, output = reads) =>
    JSON.stringify({
      jobs: {
        scope: { outputs: { major: "${{ steps.pg.outputs.major }}" }, steps: [{ id: "pg", run: output }] },
        verify: { needs: "scope", steps: [{ env: { PG_MAJOR: "${{ needs.scope.outputs.major }}" }, run }] },
      },
    });

  test("a client read from an output the manifest feeds is production's", () => {
    assert.deepEqual(clients(planted(`${install}\n${onPath}`)), { installed: 1, stray: [] });
  });

  for (const [name, source, client] of [
    ["another major", planted(`sudo apt-get install -y postgresql-client-${major + 1}`), String(major + 1)],
    ["an output that spells the major", planted(`${install}\n${onPath}`, `echo major=${major} >> "$GITHUB_OUTPUT"`), '"$PG_MAJOR"'],
    ["a client left behind pg_wrapper", planted(install), '"$PG_MAJOR"'],
  ] as const) {
    test(`planted: ${name} is caught`, () => assert.deepEqual(clients(source), { installed: 1, stray: [`verify: ${client}`] }));
  }
});
