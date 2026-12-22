import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { needsOf, type Workflow } from "./workflow.ts";

/**
 * What `${{ needs.<job>.outputs.<name> }}` is worth in `job`, found by running the step that writes
 * it beside nothing but `manifest` as deploy/runtime.json: a step that spells its answer, or reads
 * it elsewhere, gives away that it did. `undefined` when `value` is no such expression or `job`
 * cannot read it.
 */
export function outputFromManifest(workflow: Workflow, job: string, value: string, manifest: object): string | undefined {
  const [, from, name] = /^\$\{\{\s*needs\.([\w-]+)\.outputs\.([\w-]+)\s*\}\}$/.exec(value) ?? [];
  if (!from || !needsOf(workflow.jobs[job]!).includes(from)) return undefined;
  const source = workflow.jobs[from];
  const [, id, key] = /^\$\{\{\s*steps\.([\w-]+)\.outputs\.([\w-]+)\s*\}\}$/.exec(source?.outputs?.[name!] ?? "") ?? [];
  const step = id ? source?.steps?.find((s) => s.id === id) : undefined;
  if (!step?.run || step.if) return undefined;
  const dir = mkdtempSync(path.join(tmpdir(), "workflow-output-"));
  try {
    const output = path.join(dir, "output");
    mkdirSync(path.join(dir, "deploy"));
    writeFileSync(path.join(dir, "deploy", "runtime.json"), JSON.stringify(manifest));
    writeFileSync(output, "");
    const ran = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step.run], {
      cwd: dir,
      env: { ...process.env, GITHUB_OUTPUT: output },
      encoding: "utf8",
    });
    if (ran.status !== 0) return undefined;
    return readFileSync(output, "utf8").split(/\r?\n/).findLast((line) => line.startsWith(`${key}=`))?.slice(key!.length + 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
