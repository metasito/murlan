// tests/tooling/gallery.test.ts — the device gallery: a screen or state it leaves out, a picture under the
// wrong name, or a shot it missed and did not say so, is a review of something else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseAllDocuments } from "yaml";
import { ALL_CAPTURE_STATES } from "../../lib/captureStates.ts";
import { ARTIFACTS, rowsOf } from "../../scripts/gallery.mjs";
import { collect, galleryFlow, galleryShots } from "../../tools/ci/gallery.mjs";
import { allSteps, loadWorkflow } from "../helpers/workflow.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const temp = () => mkdtempSync(path.join(tmpdir(), "murlan-gallery-"));

test("every screen of app/ that opens without an account or a deal is photographed, and every capture state", () => {
  const shots = galleryShots();
  const names = shots.map((s) => s.name);
  assert.equal(new Set(names).size, names.length, `a name twice: ${names}`);
  for (const { id } of ALL_CAPTURE_STATES) assert.ok(names.includes(id), id);
  // What app/ holds and the gallery does not, each by its reason: layouts and hooks, builds' own tools, a deal, a link's redirect.
  const without = ["_layout", "+native-intent", "+not-found", "bench", "capture", "game", "index"];
  const pages = readdirSync(path.join(root, "app")).filter((f) => f.endsWith(".tsx")).map((f) => f.slice(0, -4));
  const expected = [...pages.filter((p) => !without.includes(p)), "home", "not-found"].sort();
  assert.ok(expected.length >= 8);
  assert.deepEqual(names.filter((n) => !ALL_CAPTURE_STATES.some((s) => s.id === n)).sort(), expected);
});

test("the flow names a picture after the link that opened it, and only once its marker shows", () => {
  const shots = galleryShots();
  const flow = parseAllDocuments(galleryFlow("ios-small")).at(-1)!.toJS() as Record<string, any>[];
  const at = flow.flatMap((c, i) => (c.openLink ? [i] : []));
  assert.equal(at.length, shots.length);
  shots.forEach((shot, n) => {
    const block = flow.slice(at[n], at[n + 1]);
    assert.equal(block[0].openLink, shot.link);
    const [seen, missed] = block.filter((c) => c.runFlow?.commands).map((c) => c.runFlow);
    assert.equal(seen.when.visible.id, shot.id);
    assert.equal(seen.commands[0].takeScreenshot, `ios-small-${shot.name}`);
    assert.equal(seen.commands[1].evalScript, `\${output.shot = '${shot.name}'}`);
    assert.equal(missed.when.true, `\${output.shot != '${shot.name}'}`);
    assert.equal(missed.commands[0].takeScreenshot, `missed-ios-small-${shot.name}`);
  });
});

test("collecting takes one device's pictures and names each it has not got or did not reach", () => {
  const from = temp();
  const out = path.join(temp(), "out");
  mkdirSync(path.join(from, "run", "takeScreenshot"), { recursive: true });
  for (const f of ["a-one.png", "missed-a-two.png", "b-three.png"]) writeFileSync(path.join(from, "run", "takeScreenshot", f), "");
  const shots = ["one", "two", "three"].map((name) => ({ name, link: "", id: "" }));
  assert.deepEqual(collect("a", from, out, shots), ["two", "three"]);
  assert.deepEqual(readdirSync(out).sort(), ["a-one.png", "missed-a-two.png"]);
});

test("the sheets put one name's pictures in one row, device by device", () => {
  assert.deepEqual(rowsOf(["android-small-held.png", "ios-phone-held.png", "missed-ios-small-held.png", "ios-phone-home.png", "sheet-01.png"]), [
    { name: "held", cells: ["ios-phone-held.png", null, "missed-ios-small-held.png", "android-small-held.png", null, null, null] },
    { name: "home", cells: ["ios-phone-home.png", null, null, null, null, null, null] },
  ]);
});

test("the artifacts the review command asks for are the ones the workflows upload", () => {
  const ios = loadWorkflow("ios-gallery.yml");
  const devices = ios.jobs.photograph.strategy?.matrix?.device as string[];
  const uploads = [...allSteps(ios), ...allSteps(loadWorkflow("maestro.yml"))].map((s) => String(s.with?.name ?? ""));
  const names = uploads.filter((n) => n.startsWith("gallery-")).flatMap((n) => (n.includes("matrix.device") ? devices.map((d) => `gallery-${d}`) : [n]));
  assert.deepEqual(names.sort(), [...ARTIFACTS].sort());
});

const monkey = (events: string, says: string) => {
  const dir = temp();
  writeFileSync(path.join(dir, "adb"), `#!/bin/sh\necho "adb $*"\necho "${says}"\n`);
  chmodSync(path.join(dir, "adb"), 0o755);
  return spawnSync("bash", [path.join(root, "tools/ci/monkey.sh")], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, APP_ID: "app.id", MONKEY_EVENTS: events, MONKEY_SEED: "7" },
  });
};

test("the monkey is off without a count, seeded with one, and red when it did not finish", () => {
  for (const off of ["", "0"]) assert.deepEqual([monkey(off, "").status, monkey(off, "").stdout], [0, ""]);
  const ran = monkey("500", "// Monkey finished");
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /shell monkey -p app\.id -s 7 .* 500$/m);
  const died = monkey("500", "** Monkey aborted due to error.");
  assert.equal(died.status, 1);
  assert.match(died.stdout, /::error::.*seed 7/);
});
