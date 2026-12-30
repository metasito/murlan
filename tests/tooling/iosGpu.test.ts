import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { figuresTable } from "../../scripts/dev/ios-device.mjs";
import { clockAhead, gpuEnv, gpuFigures, gpuRow, ensureGpuReader, placeImage, readGpu, reasonOf, removeGpuReader, withGpu } from "../../scripts/lib/iosGpu.mjs";
import { identityOf } from "../../scripts/lib/proc.mjs";

const UDID = "00008140-000A11112222801C";
const sample = (chip: number, fps: number) => JSON.stringify({ "Device Utilization %": chip, "Renderer Utilization %": chip - 1, "Tiler Utilization %": 3, CoreAnimationFramesPerSecond: fps, name: "Someone's iPhone", udid: UDID });

test("a sample keeps its four figures and nothing that names the phone", () => {
  assert.deepEqual(gpuRow(sample(34, 118), 5), { k: "gpu", wall: 5, chip: 34, renderer: 33, tiler: 3, fps: 118 });
  for (const line of ["", "not json", "null", "[1]", '{"event":"x"}', '{"Device Utilization %":"34"}', '{"Device Utilization %":340}']) assert.equal(gpuRow(line, 5), null, line);
});

test("the reader keeps to its own folder and is told nothing of the owner's", () => {
  const env: Record<string, string> = gpuEnv({ USERPROFILE: "C:\\Users\\someone", PATH: "p", HTTPS_PROXY: "x", GH_TOKEN: "secret", UV_INSECURE_HOST: "*", UV_INDEX_URL: "z" }, "F", UDID);
  assert.deepEqual([env.PATH, env.HTTPS_PROXY], ["p", "x"]);
  for (const key of ["USERPROFILE", "APPDATA", "LOCALAPPDATA", "UV_CACHE_DIR", "UV_PYTHON_INSTALL_DIR"]) assert.ok(env[key]!.startsWith("F"), key);
  for (const key of ["GH_TOKEN", "UV_INSECURE_HOST", "UV_INDEX_URL", "TEMP"]) assert.ok(!(key in env), key);
});

test("a reason is always in our own words", () => {
  const said = (text: string) => reasonOf(`2026-12-28 13:55:11 pc __main__[22] ERROR ${text}\nINFO Run again with -v for the full traceback\n`);
  assert.match(said(`Device ${UDID} is password protected. Please unlock and retry.`), /^the iPhone is locked/);
  assert.match(said("The device does not trust this computer."), /tap Trust/);
  assert.match(said("Developer Mode is disabled. You can try"), /^Developer Mode is off/);
  assert.match(said(`Device not found: ${UDID}`), /^the iPhone is not connected/);
  assert.equal(reasonOf('Traceback\n  usbmuxd.select(x)  # Failed to connect to usbmuxd\nValueError: no\n'), "the reader gave an error");
  assert.equal(said(`Someone's iPhone at fe80::1 closed. Make sure you first enabled "Developer Mode" via`), "the reader gave an error");
});

test("only an explicit yes installs, and the question says what goes to Apple and onto the phone", async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "gpu-"));
  const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  let asked = "";
  try {
    for (const answer of ["", "n", "yarn install", "ok", "1"]) assert.equal(await ensureGpuReader(home, async (q: string) => ((asked = q), answer), () => {}), false, answer);
    assert.ok(!existsSync(path.join(home, "gpu")));
    for (const part of [/\[y\/N\] $/, /GitHub/, /identifier is sent to Apple/, /put on the iPhone/]) assert.match(asked, part);
  } finally {
    if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    rmSync(home, { recursive: true, force: true });
  }
});

test("Apple's developer image is placed only when every file is the pinned one, the manifest last", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gpu-"));
  const hash = (text: string) => createHash("sha256").update(text).digest("hex");
  const image = { url: "u", folder: "image", files: { "Image.dmg": hash("u/Image.dmg"), "BuildManifest.plist": hash("u/BuildManifest.plist") } };
  let calls = 0;
  const serve = (altered = "") => async (url: string) => (calls++, new Response(url === altered ? "other" : url));
  try {
    await assert.rejects(placeImage(dir, serve("u/Image.dmg") as typeof fetch, image), /not the one we checked/);
    assert.ok(!existsSync(path.join(dir, "image", "BuildManifest.plist")));
    calls = 0;
    await placeImage(dir, serve() as typeof fetch, image);
    await placeImage(dir, serve() as typeof fetch, image);
    assert.equal(calls, 2);
    writeFileSync(path.join(dir, "image", "Image.dmg"), "changed");
    await placeImage(dir, serve() as typeof fetch, image);
    assert.equal(readFileSync(path.join(dir, "image", "Image.dmg"), "utf8"), "u/Image.dmg");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("removing it says so, and says what to do when a file is in use", () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "gpu-"));
  const told: string[] = [];
  const say = (line: string) => void told.push(line);
  try {
    mkdirSync(path.join(home, "gpu", "venv"), { recursive: true });
    writeFileSync(path.join(home, "gpu", "ready"), "x");
    const busy = (target: string, options: object) => {
      if (target.endsWith("gpu")) throw Object.assign(new Error("busy"), { code: "EBUSY" });
      rmSync(target, options);
    };
    assert.equal(removeGpuReader(home, say, busy as typeof rmSync), false);
    assert.ok(!existsSync(path.join(home, "gpu", "ready")));
    assert.match(told[0]!, /close any run in progress/);
    assert.equal(removeGpuReader(home, say), true);
    assert.ok(!existsSync(path.join(home, "gpu")) && existsSync(home));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

const PHONE = 1_700_000_000_000;
/** Two turns of ten seconds on a phone whose clock is 3 s behind this PC's. */
function record(ahead = 3000) {
  const turn = (half: string, kind: string, from: number) => ({ k: "turn", half, kind, from, to: from + 10_000 });
  const moment = (name: string, round: number, from: number, to: number) => [
    { k: "moment", t: from, name, round, phase: "start", wall: PHONE + from },
    { k: "moment", t: to, name, round, phase: "end", wall: PHONE + to },
  ];
  const at = (second: number, chip: number, fps: number) => ({ ...gpuRow(sample(chip, fps), PHONE + second * 1000 + ahead)! });
  return [
    ...moment("deal", 1, 1000, 4000),
    ...moment("deal", 2, 21_000, 24_000),
    turn("on", "full", 0),
    turn("off", "full", 20_000),
    turn("on", "bare", 40_000),
    at(3, 40, 100), at(4, 60, 110), at(8, 20, 60),
    at(15, 99, 1),
    at(23, 10, 120), at(28, 20, 60),
    at(45, 99, 1),
    { k: "gpuClock", aheadMs: ahead },
  ];
}

test("samples fall to the half and the moment they were taken in, by the phone's clock", () => {
  const { whole, moments } = gpuFigures(record())!;
  assert.deepEqual(whole.map((h) => [h.samples, h.chip, h.most, h.fps]), [[3, 40, 60, 90], [2, 15, 20, 90]]);
  assert.deepEqual(moments.map((m) => [m.name, ...m.halves.map((h) => h.chip)]), [["deal", 50, 10]]);
});

test("the table shows the chip where the phone had none, and is left alone without samples", () => {
  const sent = "|on|off\nGraphics chip|not available|not available\nMost memory|1 MB|2 MB\nios 27";
  assert.equal(withGpu(sent, record().filter((r) => r.k !== "gpu")), sent);
  const table = figuresTable([...record(), { k: "figures", text: sent }])!;
  assert.match(table, /^Graphics chip busy +40 % +15 %$/m);
  assert.match(table, /^Frames the screen showed +90 \/s +90 \/s$/m);
  assert.match(table, /^ {2}deal +50 %, 105 \/s +10 %, 120 \/s$/m);
  assert.doesNotMatch(table, /not available/);
  assert.ok(table.endsWith("ios 27"));
});

test("only the attempt that finished is counted, by its own clock", () => {
  const own = (r: Record<string, unknown>) => r.k !== "gpu" && r.k !== "gpuClock";
  const old = record().filter(own).map((r) => ({ ...r, session: "a", ...("wall" in r ? { wall: Number(r.wall) - 500_000 } : {}) }));
  const cut = [{ session: "b", k: "scenario", phase: "start" }, { session: "b", k: "turn", half: "off", kind: "full", from: 0, to: 10_000 }, { session: "b", k: "scenario", phase: "start" }];
  const now = record().map((r) => (own(r) ? { ...r, session: "b" } : r));
  assert.deepEqual(gpuFigures([...old, ...cut, ...now, { k: "figures", session: "b", text: "x" }]), gpuFigures(record()));
});

test("what the phone measured stays, and a reading that cannot be placed or was cut is said to be so", () => {
  const sent = "|on|off\nGraphics chip|210 ms/s|140 ms/s";
  assert.match(withGpu(sent, record()), /210 ms\/s\|140 ms\/s\nGraphics chip busy\|40 %/);
  const unmatched = withGpu(sent, record().map((r) => (r.k === "gpuClock" ? { ...r, aheadMs: null } : r)));
  assert.match(unmatched, /140 ms\/s\nThe graphics chip was read.*could not be matched/);
  assert.doesNotMatch(unmatched, /busy/);
  assert.match(withGpu(sent, [...record(), { k: "gpuLost", wall: 1 }]), /cover part of the test/);
});

test("the clocks' difference is the quickest rows', however large, and none where too few came quickly", () => {
  assert.equal(clockAhead([900, 140, 3000, 200, 150, 160]), 140);
  assert.equal(clockAhead([20_300, 20_100, 20_120, 20_130, 20_140, 26_000]), 20_100);
  assert.equal(clockAhead([5000, 9000, 14_000, 20_000, 30_000, 41_000]), null);
  assert.equal(clockAhead([]), null);
});

test("a reader that fails, stays silent or is missing gives a reason; one that works fills the record", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gpu-"));
  const file = path.join(dir, "r.ndjson");
  const read = (script: string, startMs = 20_000) => readGpu(process.execPath, ["-e", script], process.env, file, { startMs });
  try {
    assert.deepEqual(await read(`console.error("no ${UDID} here"); process.exit(1)`), { why: "the reader gave an error" });
    assert.match((await read("setInterval(() => {}, 1000)", 300)).why, /no sample/);
    assert.match((await readGpu(path.join(dir, "none"), [], process.env, file)).why, /could not be started/);
    const dies = `console.log(${JSON.stringify(sample(1, 1))}); setTimeout(() => { console.error("cable gone"); process.exit(1); }, 200)`;
    const why = await new Promise((resolve) => void readGpu(process.execPath, ["-e", dies], process.env, file, { lost: resolve }));
    assert.equal(why, "the reader gave an error");
    const { reader } = await read(`setInterval(() => console.log(${JSON.stringify(sample(34, 118))}), 20)`);
    while (reader.samples() < 4) await new Promise((r) => setTimeout(r, 20));
    reader.stop();
    const rows = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(rows.length >= 3 && rows.every((r) => r.k === "gpu" && r.chip === 34));
    assert.doesNotMatch(readFileSync(file, "utf8"), /iPhone|00008140/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Ctrl-C ends the reader, one still starting too, and leaves the clocks' row", { skip: process.platform !== "linux" }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gpu-"));
  const file = path.join(dir, "r.ndjson");
  const lib = new URL("../../scripts/lib/iosGpu.mjs", import.meta.url).href;
  const run = async (reader: string, until: RegExp) => {
    const own = `const { startGpu } = await import(${JSON.stringify(lib)}); setInterval(() => {}, 1000); await startGpu(${JSON.stringify(dir)}, "", ${JSON.stringify(file)}, console.log, { python: process.execPath, tool: ["-e", ${JSON.stringify(reader)}] });`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", own], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    for await (const chunk of child.stdout) if (until.test((out += chunk))) break;
    const pid = path.join(dir, "pid");
    while (!existsSync(pid)) await new Promise((r) => setTimeout(r, 20));
    const exit = once(child, "exit");
    child.kill("SIGINT");
    assert.deepEqual(await exit, [130, null]);
    const reads = Number(readFileSync(pid, "utf8"));
    rmSync(pid);
    for (let i = 0; i < 100 && identityOf(reads) !== undefined; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(identityOf(reads), undefined);
  };
  const pidOf = `require("fs").writeFileSync(${JSON.stringify(path.join(dir, "pid"))}, String(process.pid));`;
  try {
    await run(`${pidOf} setInterval(() => {}, 1000)`, /Starting/);
    assert.ok(!existsSync(file));
    await run(`${pidOf} setInterval(() => console.log(${JSON.stringify(sample(34, 118))}), 20)`, /being read/);
    assert.match(readFileSync(file, "utf8").trim().split("\n").at(-1)!, /^\{"k":"gpuClock"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
