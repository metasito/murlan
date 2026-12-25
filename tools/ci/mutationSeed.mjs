// One-off: joins the 148 reports of run 51108596194, the last before mutation.yml kept its results, into a
// first baseline. Delete this file, its test and the workflow step "Adopt the last run that kept no results"
// once a run on main has kept a `mutation-results` artifact; the reports themselves expire in March 2027.
//
//   node tools/ci/mutationSeed.mjs <dir of downloaded artifacts> <out.json>
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { merge, mutantKey } from "./mutation.mjs";

/** `reports`, all of one commit, as one. Shards of one file carried some of each other's mutants: each is kept once. */
export function join(reports) {
  const sources = Object.assign({}, ...reports.flatMap(({ results: { files, testFiles } }) => [files, testFiles]));
  const whole = reports.map(({ slug, results }) => ({ slug, mutate: Object.keys(results.files).map((file) => `${file}:1-${Number.MAX_SAFE_INTEGER}`).join(",") }));
  const joined = merge(reports, whole, (file) => sources[file]?.source);
  if (!joined || Object.keys(joined.files).length === 0) throw new Error("the reports hold no mutant");
  for (const [file, held] of Object.entries(joined.files)) held.mutants = [...new Map(held.mutants.map((m) => [mutantKey(file, m), m])).values()];
  return joined;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  const reports = readdirSync(dir).map((slug) => ({ slug, results: JSON.parse(readFileSync(path.join(dir, slug, "mutation.json"), "utf8")) }));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(join(reports)));
}
