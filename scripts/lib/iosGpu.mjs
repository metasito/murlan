/**
 * What an app on an iPhone cannot read of itself, read over USB beside `--table` (`--gpu`): how busy
 * the graphics chip is and how many frames a second reach the screen, from Apple's developer
 * services through pymobiledevice3. All of it lives in one folder of ours, and a run never depends on it.
 * `scripts/ios-control.mjs` drives the phone with the same installed tool.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { killTree, spawnBin } from "./proc.mjs";

const UV = {
  url: "https://github.com/astral-sh/uv/releases/download/0.11.32/uv-x86_64-pc-windows-msvc.zip",
  sha256: "acfde570451cfdb8689fa159a138ee805ba4e241c466432750302c86254b0984",
};
const PYTHON = "3.13.14";
/** Apple's developer image for iOS 27, put where the reader looks before it would download them itself. The manifest comes last: it is what the reader takes for a whole copy. */
const IMAGE = {
  url: "https://raw.githubusercontent.com/doronz88/DeveloperDiskImage/ddi-27C47.1/PersonalizedImages/Xcode_iOS_DDI_Cryptex",
  folder: path.join(".pymobiledevice3", "Xcode_iOS_DDI_Cryptex"),
  files: {
    "Image.dmg": "e4b0de4bdf85edaacd01da60813e19aace08c727acb4ceb0e5309c7a3d2d8cea",
    "Image.dmg.trustcache": "d679b8aba65c3b38a0effb50c6e64865bcf83501bf614e212bd1343731b540ba",
    "Image.dmg.cryptex_info": "d4cc2a0ac05e7df055e508a121188f046e0c811fb51df3196b47fa6d27631dfc",
    "Image.dmg.root_hash": "757685da3dbc0d572682359ae9fb6ddcc53bf46f9af178359d55a03c6d40f500",
    "BuildManifest.plist": "82dfaea6380c3c4e4c9f2d367b0f8524d3ccf3669ad5ce7d4a4f84b9daed61cb",
  },
};
const REQUIREMENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "iosGpu.requirements.txt");
const INSTALL_MS = 15 * 60_000;
const MOUNT_MS = 5 * 60_000;
const START_MS = 60_000;
/** The phone gives a sample about once a second, and each tells of the second before it. */
const SAMPLE_MS = 1000;
/** The phone holds its rows while it measures, so only quick ones tell the clocks apart: this many, this close together, are quick. */
const CLOCK_WITHIN_MS = 1000;
const CLOCK_ROWS = 5;

export const gpuFolder = (home) => path.join(home, "gpu");
const pythonOf = (folder) => path.join(folder, "venv", "Scripts", "python.exe");
const wanted = () => createHash("sha256").update(readFileSync(REQUIREMENTS)).update(PYTHON).digest("hex");
const installed = (folder) => existsSync(pythonOf(folder)) && existsSync(path.join(folder, "ready")) && readFileSync(path.join(folder, "ready"), "utf8") === wanted();

const PASSED_ON = ["SystemRoot", "PATH", "TEMP", "TMP", "ALLUSERSPROFILE", "ProgramData", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"];

/**
 * All that either tool is told: no token of the owner's, and no `UV_*` of theirs, some of which turn
 * checks off. Everything they keep goes into `folder`: no registry entry, no PATH, nothing in the
 * user's own folders.
 */
export const gpuEnv = (env, folder, udid = "") => ({
  ...Object.fromEntries(PASSED_ON.filter((name) => env[name] !== undefined).map((name) => [name, env[name]])),
  UV_CACHE_DIR: path.join(folder, "cache"),
  UV_PYTHON_INSTALL_DIR: path.join(folder, "python"),
  UV_PYTHON_INSTALL_REGISTRY: "0",
  UV_PYTHON_INSTALL_BIN: "0",
  UV_PYTHON_PREFERENCE: "only-managed",
  UV_NO_CONFIG: "1",
  USERPROFILE: folder,
  APPDATA: folder,
  LOCALAPPDATA: folder,
  PYMOBILEDEVICE3_DEFAULT_FALLBACK: "userspace",
  PYMOBILEDEVICE3_UDID: udid,
  NO_COLOR: "1",
});

const UNKNOWN = "the reader gave an error";
/** @type {[RegExp, string][]} */
const REASONS = [
  [/password protected|passcode/i, "the iPhone is locked: unlock it"],
  [/not trust|refused to trust|trust dialog|not paired|pairing record/i, "the iPhone does not trust this PC: unlock it and tap Trust"],
  [/developer mode is disabled/i, "Developer Mode is off: Settings › Privacy & Security › Developer Mode"],
  [/failed to connect to usbmuxd/i, "the Apple Devices app is not answering: open it"],
  [/does not support feature/i, "Apple's developer image can only be put on iOS 26.4 or later here"],
  [/not connected|device not found|no device/i, "the iPhone is not connected by USB"],
];

/** Our own words for what the reader said: its own may name the phone or its address, and this terminal gets pasted. */
export function reasonOf(stderr) {
  const lines = String(stderr).split(/\r?\n/).filter((line) => line.trim());
  // Its other lines quote its own code, which names what did not fail.
  const said = lines.findLast((line) => /\bERROR\b/.test(line)) ?? lines.at(-1) ?? "";
  return REASONS.find(([known]) => known.test(said))?.[1] ?? UNKNOWN;
}

/** A file a virus scanner still holds stays; the next install clears it. */
const clear = (folder) => {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {}
};

/** `--gpu-remove`. */
export function removeGpuReader(home, say = console.log, remove = rmSync) {
  try {
    // First, so that a reader half removed is never taken for a whole one.
    remove(path.join(gpuFolder(home), "ready"), { force: true });
    remove(gpuFolder(home), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    say("• The graphics chip's reader is gone from this PC.");
    return true;
  } catch {
    say("• Part of the graphics chip's reader is still in use, so it is not all gone: close any run in progress and use --gpu-remove again.");
    return false;
  }
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The bytes at `url`, only if they are the ones we pinned. */
async function pinned(url, hash, what, fetchFn = fetch) {
  let bytes;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(INSTALL_MS) });
    if (res.ok) bytes = Buffer.from(await res.arrayBuffer());
  } catch {}
  if (!bytes) throw new Error(`${what} could not be downloaded`);
  if (sha256(bytes) !== hash) throw new Error(`${what} is not the one we checked, so it was not used`);
  return bytes;
}

/** Puts Apple's developer image in the reader's folder, each checked, so that it never downloads its own. */
export async function placeImage(folder, fetchFn = fetch, /** @type {{ url: string, folder: string, files: Record<string, string> }} */ { url, folder: inside, files } = IMAGE) {
  const to = path.join(folder, inside);
  const right = ([name, hash]) => existsSync(path.join(to, name)) && sha256(readFileSync(path.join(to, name))) === hash;
  if (Object.entries(files).every(right)) return;
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const [name, hash] of Object.entries(files)) writeFileSync(path.join(to, name), await pinned(`${url}/${name}`, hash, "Apple's developer image", fetchFn));
}

async function install(folder) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "uv.zip"), await pinned(UV.url, UV.sha256, "its installer"));
  const env = gpuEnv(process.env, folder);
  const step = async (file, args) => {
    const r = await spawnBin(file, args, { cwd: folder, env, timeoutMs: INSTALL_MS });
    if (r.status !== 0) throw new Error(r.timedOut ? "the download took too long" : "its installation failed");
  };
  // Windows' own tar reads a zip; one from Git, first in PATH, does not.
  await step(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", "uv.zip"]);
  const uv = path.join(folder, "uv.exe");
  await step(uv, ["venv", "--python", PYTHON, "venv"]);
  await step(uv, ["pip", "sync", "--python", pythonOf(folder), "--require-hashes", "--only-binary", ":all:", REQUIREMENTS]);
  for (const spent of ["uv.zip", "cache"]) clear(path.join(folder, spent));
  writeFileSync(path.join(folder, "ready"), wanted());
}

/** Null once the tool is there, else why it is not. Asks before its first download, and never throws. */
export async function installReader(home, ask, purpose, say = console.log) {
  const folder = gpuFolder(home);
  if (installed(folder)) return null;
  if (!process.stdin.isTTY) return "its tool must be installed once, from a terminal you can answer in";
  const answer = await ask(
    `• To ${purpose}, a tool (pymobiledevice3, with its own Python) goes into ${folder}: about 130 MB to download, 500 MB on disk, no administrator.\n` +
      "  If the iPhone does not answer it at first, Apple's developer image (20 MB) is downloaded from the tool author's GitHub and checked, the chip's identifier is sent to Apple, which signs the image for this iPhone, and the image is put on the iPhone.\n" +
      "  Nothing else on this PC changes; `npm run ios:device -- --gpu-remove` deletes the tool from it. Install it? [y/N] ",
  );
  if (!/^y(es)?$/i.test(answer.trim())) return "you chose not to install its tool";
  say("• Installing it, a few minutes…");
  try {
    await install(folder);
    return null;
  } catch (error) {
    clear(folder);
    return error.code ? "its folder could not be written" : error.message;
  }
}

/** True once the reader is there; says why not in one sentence. */
export async function ensureGpuReader(home, ask, say = console.log) {
  const why = await installReader(home, ask, "read the graphics chip", say);
  if (why) say(`• The graphics chip will not be read (${why}); everything else is measured as always.`);
  return !why;
}

const TOOL = ["-I", "-X", "utf8", "-m", "pymobiledevice3"];

/** How to start the tool for one iPhone, or null before it is installed. */
export const readerOf = (home, udid) =>
  installed(gpuFolder(home)) ? { python: pythonOf(gpuFolder(home)), tool: TOOL, env: gpuEnv(process.env, gpuFolder(home), udid) } : null;

/** Puts Apple's developer image on the iPhone. Throws only where the image itself could not be had. */
export async function mountImage(command, tool, env, folder, place = placeImage) {
  await place(folder);
  // Any other kind of image would be downloaded without our check.
  return spawnBin(command, [...tool, "mounter", "auto-mount", "--image", "cryptex"], { env, timeoutMs: MOUNT_MS });
}

/** Apple names these for people, so the words are matched and not the whole key. */
const shareOf = (said, word) => share(said[Object.keys(said).find((key) => key.toLowerCase().startsWith(`${word} utili`))]);
const share = (v) => (typeof v === "number" && v >= 0 && v <= 100 ? v : undefined);

/** One sample as the record keeps it: the four figures and nothing else the phone said. Null where a line holds none of them. */
export function gpuRow(line, wall) {
  let said;
  try {
    said = JSON.parse(line);
  } catch {
    return null;
  }
  if (said === null || typeof said !== "object" || Array.isArray(said)) return null;
  const fps = said.CoreAnimationFramesPerSecond;
  const row = {
    chip: shareOf(said, "device"),
    renderer: shareOf(said, "renderer"),
    tiler: shareOf(said, "tiler"),
    fps: typeof fps === "number" && fps >= 0 && fps <= 240 ? fps : undefined,
  };
  return Object.values(row).some((v) => v !== undefined) ? { k: "gpu", wall, ...row } : null;
}

/** A sample that cannot be written is lost; the run it was read beside goes on. */
function keep(file, row) {
  try {
    appendFileSync(file, `${JSON.stringify(row)}\n`);
  } catch {}
}

/**
 * Appends every sample to `file` as it comes. Resolves once the phone has given one, or with the reason it did not.
 * `began` gets what ends it, at once;
 * `lost`: it had given samples, and ended by itself.
 */
export function readGpu(command, args, env, file, /** @type {{ startMs?: number, began?: (stop: () => void) => void, lost?: (why: string) => void }} */ { startMs = START_MS, began = () => {}, lost = () => {} } = {}) {
  return new Promise((resolve) => {
    let child;
    let samples = 0;
    let stderr = "";
    let settled = false;
    let stopped = false;
    const reader = { samples: () => samples, stop: () => {} };
    const settle = (why) => {
      if (settled) return;
      settled = true;
      clearTimeout(late);
      if (why) reader.stop();
      resolve(why ? { why } : { reader });
    };
    const late = setTimeout(() => settle("the phone gave no sample within a minute"), startMs);
    try {
      child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch {
      return settle("it could not be started");
    }
    reader.stop = () => {
      stopped = true;
      try {
        if (child.pid && child.exitCode === null && child.signalCode === null) killTree(child.pid);
      } catch {}
    };
    began(reader.stop);
    child.on("error", () => settle("it could not be started"));
    child.on("close", () => {
      if (settled && !stopped) lost(reasonOf(stderr));
      settle(reasonOf(stderr));
    });
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-20_000); });
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      const row = gpuRow(line, Date.now());
      if (!row || stopped) return;
      // The first one tells of no whole second.
      if (samples++ > 0) keep(file, row);
      settle();
    });
  });
}

/** How far this PC's clock is ahead of the phone's: the quickest a row stamped by the phone ever came here. Null where too few came quickly. */
export function clockAhead(delays) {
  const least = delays.reduce((a, b) => Math.min(a, b), Infinity);
  return delays.filter((d) => d - least <= CLOCK_WITHIN_MS).length >= CLOCK_ROWS ? least : null;
}

/** Notes how long each `moment` row took to reach `file`. */
function watchDelays(file) {
  const delays = [];
  let at = existsSync(file) ? statSync(file).size : 0;
  let rest = "";
  const timer = setInterval(() => {
    let fd;
    try {
      if (!existsSync(file)) return;
      fd = openSync(file, "r");
      const size = fstatSync(fd).size;
      if (size <= at) return;
      const bytes = Buffer.alloc(size - at);
      at += readSync(fd, bytes, 0, bytes.length, at);
      const lines = (rest + bytes.toString("latin1")).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const wall = line.includes('"k":"moment"') && Number(/"wall":(\d+)/.exec(line)?.[1]);
        if (wall) delays.push(Date.now() - wall);
      }
    } catch {
      // A read that failed is made again at the next turn.
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }, 100);
  return { delays, stop: () => clearInterval(timer) };
}

/** Starts the reader beside a run whose rows land in `file`. Says how it went, and returns what ends it; so does the end of this process, Ctrl-C included. */
export async function startGpu(home, udid, file, say = console.log, /** @type {{ python?: string, tool?: string[], place?: (folder: string) => Promise<void> }} */ { python, tool = TOOL, place = placeImage } = {}) {
  const folder = gpuFolder(home);
  const command = python ?? pythonOf(folder);
  const env = gpuEnv(process.env, folder, udid);
  mkdirSync(path.dirname(file), { recursive: true });
  const watch = watchDelays(file);
  let stop = () => {};
  let reading = false;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    watch.stop();
    stop();
    if (reading) keep(file, { k: "gpuClock", aheadMs: clockAhead(watch.delays) });
  };
  // Before the listeners already there: one that throws keeps the later ones from running.
  process.prependListener("exit", end);
  process.on("SIGINT", () => process.exit(130));
  say("• Starting to read the graphics chip over USB: keep the iPhone plugged in and unlocked…");
  const lost = (why) => {
    keep(file, { k: "gpuLost", wall: Date.now() });
    say(`• The graphics chip is no longer being read (${why}); the test goes on and its other figures are not touched.`);
  };
  const start = () => readGpu(command, [...tool, "developer", "dvt", "graphics"], env, file, { began: (ends) => { stop = ends; }, lost });
  let { why } = await start();
  if (why) {
    say("• It did not answer; giving the iPhone Apple's developer image and trying once more…");
    try {
      const mount = await mountImage(command, tool, env, folder, place);
      ({ why } = await start());
      if (why === UNKNOWN && mount.status !== 0) why = reasonOf(mount.stderr);
    } catch (error) {
      if (why === UNKNOWN && !error.code) why = error.message;
    }
  }
  reading = !why;
  if (why) end();
  say(why ? `• The graphics chip will not be read (${why}); everything else is measured as always.` : "• The graphics chip is being read.");
  return end;
}

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined);

/** The rows of the attempt the phone's figures speak of: its clock starts anew with the app, and an interrupted test is played again. */
function finishedAttempt(rows) {
  const end = rows.findLastIndex((r) => r.k === "figures");
  const own = end < 0 ? rows : rows.slice(0, end).filter((r) => r.session === rows[end].session);
  return own.slice(own.findLastIndex((r) => r.k === "scenario" && r.phase === "start") + 1);
}

/** The samples of each half's fully measured turns, whole and by moment. Null where none can be placed. */
export function gpuFigures(rows) {
  const attempt = finishedAttempt(rows);
  const marks = attempt.filter((r) => r.k === "moment" && typeof r.wall === "number" && typeof r.t === "number");
  const samples = rows.filter((r) => r.k === "gpu");
  const ahead = rows.findLast((r) => r.k === "gpuClock")?.aheadMs;
  if (!marks.length || typeof ahead !== "number") return null;
  const toWall = marks[0].wall - marks[0].t;
  const turns = attempt.filter((r) => r.k === "turn" && r.kind === "full").map((r) => ({ half: r.half, from: r.from + toWall, to: r.to + toWall }));
  const spans = [];
  const open = new Map();
  for (const { name, round, phase, wall } of marks) {
    if (phase === "start") open.set(`${name} ${round}`, wall);
    else if (open.has(`${name} ${round}`)) spans.push({ name, from: open.get(`${name} ${round}`), to: wall });
  }
  const placed = samples.flatMap((s) => {
    const to = s.wall - ahead;
    const middle = to - SAMPLE_MS / 2;
    const turn = turns.find((t) => middle >= t.from && middle <= t.to);
    return turn ? [{ ...s, half: turn.half, moment: spans.find((m) => middle >= m.from && middle <= m.to)?.name }] : [];
  });
  if (!placed.length) return null;
  const of = (own) => {
    const values = (key) => own.map((s) => s[key]).filter((v) => v !== undefined);
    const chip = values("chip");
    return { samples: own.length, chip: mean(chip), most: chip.length ? Math.max(...chip) : undefined, renderer: mean(values("renderer")), tiler: mean(values("tiler")), fps: mean(values("fps")) };
  };
  const halves = ["on", "off"];
  return {
    whole: halves.map((half) => of(placed.filter((s) => s.half === half))),
    moments: [...new Set(spans.map((m) => m.name))].map((name) => ({ name, halves: halves.map((half) => of(placed.filter((s) => s.half === half && s.moment === name))) })),
  };
}

/** `gpuFigures` as rows of the phone's own table, one cell a half. */
export function gpuLines({ whole, moments }) {
  const cell = (v, unit) => (v === undefined ? "not available" : `${v.toFixed(0)} ${unit}`);
  const line = (said, key, unit) => [said, ...whole.map((h) => cell(h[key], unit))].join("|");
  return [
    line("Graphics chip busy", "chip", "%"),
    line("Graphics chip, busiest second", "most", "%"),
    line("Graphics chip, painting", "renderer", "%"),
    line("Graphics chip, shapes", "tiler", "%"),
    line("Frames the screen showed", "fps", "/s"),
    ["Seconds read", ...whole.map((h) => h.samples)].join("|"),
    ...moments.map((m) => [`  ${m.name}`, ...m.halves.map((h) => (h.samples ? `${cell(h.chip, "%")}, ${cell(h.fps, "/s")}` : "no sample"))].join("|")),
  ];
}

/** The phone's figures with the chip's rows, in place of its own where it had none. */
export function withGpu(text, rows) {
  if (!rows.some((r) => r.k === "gpu")) return text;
  const figures = gpuFigures(rows);
  const lines = text.split("\n");
  const told = lines.findIndex((l) => l.startsWith("Graphics chip|"));
  const empty = told >= 0 && lines[told].split("|").slice(1).every((cell) => cell === "not available");
  if (figures) lines.splice(told < 0 ? lines.findLastIndex((l) => l.includes("|")) + 1 : empty ? told : told + 1, empty ? 1 : 0, ...gpuLines(figures));
  else lines.push("The graphics chip was read over USB, but its seconds could not be matched to the test.");
  if (rows.some((r) => r.k === "gpuLost")) lines.push("The reading over USB stopped before the end: the graphics chip's figures cover part of the test.");
  return lines.join("\n");
}
