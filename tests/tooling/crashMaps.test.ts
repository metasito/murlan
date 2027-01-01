// tests/tooling/crashMaps.test.ts — a phone crash's addresses come back as files and lines, from the map of
// the very build that crashed: the real command, on what each way of building leaves behind.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SourceMapGenerator } from "source-map";

const script = path.resolve(import.meta.dirname, "..", "..", "scripts", "store", "crash.mjs");
const dir = mkdtempSync(path.join(tmpdir(), "crash-maps-"));
after(() => rmSync(dir, { recursive: true, force: true }));

function put(file: string, text: string, mode?: number) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text, { mode });
}
/** Hermes counts bytecode from 0, so the map's column is the address in the stack. */
function mapOf(source: string) {
  const map = new SourceMapGenerator();
  map.addMapping({ generated: { line: 1, column: 4000 }, original: { line: 42, column: 0 }, source });
  return map.toString();
}
const crash = (args: string[], input = "") =>
  spawnSync(process.execPath, [script, ...args], { input, encoding: "utf8", env: { ...process.env, HOME: dir, USERPROFILE: dir, PATH: `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH}` } });
const STACK = "Error: boom\n    at play (address at /var/containers/Bundle/Application/4F2B/Murlan.app/main.jsbundle:1:4000)\n    at apply (native)\n";

test("an iPhone store build's crash is read with the map its own id names", () => {
  put("ios/app.xcarchive/Products/Applications/M.app/EXUpdates.bundle/app.manifest", JSON.stringify({ id: "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }));
  put("ios/main.jsbundle.map", mapOf("/components/GameTable.tsx"));
  const kept = crash(["keep", path.join(dir, "ios")]);
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(kept.stdout, /11111111/);
  assert.equal(statSync(path.join(dir, ".murlan-sourcemaps")).mode & 0o077, 0, "other users of the computer can list the maps");
  const read = crash(["read", "11111111"], STACK);
  assert.match(read.stdout, /GameTable\.tsx:42/, read.stderr);
  assert.match(read.stdout, /at apply \(native\)/);
});

test("an update's two platforms are kept apart", () => {
  const updates = [{ id: "22222222-aaaa-4aaa-8aaa-aaaaaaaaaaaa", platform: "ios" }, { id: "33333333-aaaa-4aaa-8aaa-aaaaaaaaaaaa", platform: "android" }];
  put("dist/eas-update-metadata.json", JSON.stringify({ updates }));
  put("dist/metadata.json", JSON.stringify({ fileMetadata: { ios: { bundle: "js/ios/a.hbc" }, android: { bundle: "js/android/b.hbc" } } }));
  put("dist/js/ios/a.hbc.map", mapOf("/ios.ts"));
  put("dist/js/android/b.hbc.map", mapOf("/android.ts"));
  const kept = crash(["keep", path.join(dir, "dist")]);
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(crash(["read", "22222222"], STACK).stdout, /\/ios\.ts:42/);
  assert.match(crash(["read", "33333333"], STACK).stdout, /\/android\.ts:42/);
});

test("an EAS build's map is fetched from EAS", () => {
  put("eas/android/app/build/generated/assets/createReleaseUpdatesResources/app.manifest", JSON.stringify({ id: "44444444-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }));
  put("eas/android/app/build/generated/sourcemaps/react/release/index.android.bundle.map", mapOf("/eas.ts"));
  const tar = execFileSync("tar", ["-czf", "-", "-C", path.join(dir, "eas"), "android"]).toString("base64");
  put("view.json", JSON.stringify({ artifacts: { buildArtifactsUrl: `data:application/gzip;base64,${tar}` } }));
  put("bin/npx", `#!/bin/sh\ncase "$*" in *"build:view build-id --json") cat "${path.join(dir, "view.json")}" ;; *) exit 9 ;; esac\n`, 0o755);
  const kept = crash(["keep", "build-id"]);
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(crash(["read", "44444444"], STACK).stdout, /\/eas\.ts:42/);
});

test("with no map, or a build folder that is not one build's, it says so and answers nothing", () => {
  const unknown = crash(["read", "99999999"], STACK);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.stdout, "");
  assert.match(unknown.stderr, /no source map of 99999999/);
  put("empty/app.manifest", JSON.stringify({ id: "55555555-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }));
  const unmapped = crash(["keep", path.join(dir, "empty")]);
  assert.equal(unmapped.status, 1);
  assert.match(unmapped.stderr, /1 app ids and 0 source maps/);
});
