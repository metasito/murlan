import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { trackedFiles } from "../helpers/trackedFiles.ts";
import type { Workflow } from "../helpers/workflow.ts";
import { outputFromManifest } from "../helpers/workflowOutput.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");

const POSTGRES_REF = /(?:[\w.-]+\/)*postgres:\d[\w.-]*(?:@sha256:[0-9a-f]{64})?/g;

const manifest = JSON.parse(read("deploy/runtime.json")) as { postgres: number; postgresImage: string };
const image = manifest.postgresImage;
const ci = read(".github/workflows/ci.yml");

const NEXT = { postgres: 97, postgresImage: "registry.test/postgres:97-alpine" };

test("the manifest's image is its major, from Google's mirror, by digest", () => {
  // ECR Public caps anonymous pulls at 500 GB a month, and CI's pulls got "toomanyrequests: Data limit exceeded".
  // A mirror's tag can be repointed; the digest is the image that was verified.
  const major = /^mirror\.gcr\.io\/library\/postgres:(\d+)-alpine@sha256:[0-9a-f]{64}$/.exec(image)?.[1];
  assert.equal(Number(major), manifest.postgres, image);
});

test("every Postgres image spelled anywhere is the manifest's", () => {
  const refs = trackedFiles(repoRoot, ".github", "scripts").filter((f) => /\.(ya?ml|sh|mjs|js|ts)$/.test(f)).flatMap((file) =>
    [...read(file).matchAll(POSTGRES_REF)].map(([ref]) => ({ file, ref })),
  );
  const count = (file: string) => refs.filter((r) => r.file === file).length;
  assert.ok(count(".github/workflows/soak.yml") >= 1, "soak.yml: its Postgres service");
  assert.ok(count("scripts/dev/dev-stack.mjs") >= 1, "dev-stack.mjs: the Postgres it runs");
  assert.deepEqual(
    refs.filter((r) => r.ref !== image).map((r) => `${r.file}: ${r.ref}`),
    [],
  );
});

/** The jobs of ci.yml whose Postgres is neither the manifest's image nor read from the manifest. */
function strayServices(source: string): string[] {
  const workflow = parse(source) as Workflow;
  const served = Object.entries(workflow.jobs).flatMap(([job, { services }]) => (services?.postgres ? [{ job, value: services.postgres.image }] : []));
  assert.deepEqual(served.map((s) => s.job), ["verify", "build"], "ci.yml's two Postgres services");
  return served.flatMap(({ job, value }) =>
    value === image || outputFromManifest(workflow, job, value, NEXT) === NEXT.postgresImage ? [] : [`${job}: ${value}`],
  );
}

describe("ci.yml's Postgres services run the manifest's image", () => {
  test("they do", () => assert.deepEqual(strayServices(ci), []));

  const REF = "${{ needs.scope.outputs.postgres-image }}";
  const reading = (run: string, ref = REF) => {
    const workflow = parse(ci) as Workflow;
    const { scope, verify, build } = workflow.jobs;
    scope!.outputs = { ...scope!.outputs, "postgres-image": "${{ steps.postgres.outputs.image }}" };
    scope!.steps = [...scope!.steps!.filter((s) => s.id !== "postgres"), { id: "postgres", run }];
    verify!.services!.postgres!.image = build!.services!.postgres!.image = ref;
    return JSON.stringify(workflow);
  };
  const READS = `node -p '"image=" + JSON.parse(require("fs").readFileSync("deploy/runtime.json")).postgresImage' >> "$GITHUB_OUTPUT"`;

  test("read from an output the manifest feeds, they do", () => assert.deepEqual(strayServices(reading(READS)), []));

  for (const [name, planted, value] of [
    ["another image", reading(READS, image.replace("sha256:", "sha256:0")), image.replace("sha256:", "sha256:0")],
    ["an output that spells the image", reading(`echo "image=${image}" >> "$GITHUB_OUTPUT"`), REF],
    ["an output no step writes", reading(":"), REF],
    ["an output of a job this one does not need", reading(READS, "${{ needs.lint.outputs.postgres-image }}"), "${{ needs.lint.outputs.postgres-image }}"],
    ["the output with a fallback", reading(READS, "${{ needs.scope.outputs.postgres-image || 'x' }}"), "${{ needs.scope.outputs.postgres-image || 'x' }}"],
  ] as const) {
    test(`planted: ${name} is caught`, () => assert.deepEqual(strayServices(planted), [`verify: ${value}`, `build: ${value}`]));
  }
});
