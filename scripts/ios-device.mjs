#!/usr/bin/env node
/**
 * `npm run ios:device` — the dev build on a real iPhone from Windows, with a free Apple ID (#1316).
 *
 * Waits for the phone, fetches the newest `ios-device.yml` build (dispatching one if there is
 * none), signs and installs it with plumesign when the native fingerprint changed or the 7-day
 * certificate is near expiry, then serves the game on :5000 and Metro on the LAN address.
 * Flags: `--ref <branch>` builds from another branch, `--reinstall` forces a fresh install,
 * `--login` signs in to the Apple ID again, `--diagnostics` serves the diagnostics build and its collector (verdicts unrun), `--bench` installs the Release bench build that gates read,
 * `--gates` (implies `--bench`) waits for the run a plain icon tap starts and writes its verdict table to diagnostics/.
 * `--table` (implies `--bench`) has the icon play only the table with its effects on and off, six minutes, and show the figures on the phone and here. It refuses a build that is not of the branch's latest commit; `--older-build` plays that one.
 * `--gpu` (with `--table`) also reads the graphics chip and the screen's own frames over USB (scripts/lib/iosGpu.mjs), asking before it installs the reader; `--gpu-remove` deletes that reader.
 * `--resume <diagnostics/….ndjson>` continues an earlier run: the scenarios that file shows finished cleanly on a Release bundle are skipped, and its rows keep going into the same file, so one verdict covers both days.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PLAY_PORT } from "../tools/suites/browser/e2ePortRange.mjs";
import { COLLECTOR_PORT } from "./bench/diagnostics-collector.mjs";
import { doneScenarios, gateTable, readRows, untilRunEnd, waitForRunEnd } from "./bench/bench-gates.mjs";
import { ensureGpuReader, removeGpuReader, startGpu, withGpu } from "./lib/iosGpu.mjs";
import { rewriteZipText } from "./lib/zipEntry.mjs";
import { killTree, runBin, startBin } from "./lib/proc.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// bitxeno patch build: claration 2.6.5/2.7.3 hardcode an anisette server Apple now 503s
// ("macOS" identity) and crash on its "Busy" reply; this fork allows switching servers.
const PLUMESIGN = {
  version: "v2.7.1-patch.24",
  repo: "bitxeno/PlumeImpactor",
  asset: "plumesign-windows-x86_64.exe",
  sha256: "a5647307591050755e53573ae0808ad5b6f7d8d47b9d76f4e6461ceb4bec0d08",
};
const ANISETTE_SERVERS = ["https://ani.iloader.app", "https://new.ani.sidestore.io", "https://ani.sidestore.io", "https://ani3.stikstore.app"];
const RESIGN_AFTER_MS = 6 * 24 * 60 * 60 * 1000;
const SERVER_PORT = PLAY_PORT;
const USBMUXD_PORT = 27015;

export function needsInstall(state, { fingerprint, now }) {
  return !state || state.fingerprint !== fingerprint || now - state.installedAt > RESIGN_AFTER_MS;
}

/** The first private IPv4 address on a physical adapter: the one the phone on the same Wi-Fi reaches. */
export function lanAddress(interfaces) {
  const candidates = Object.entries(interfaces)
    .filter(([name]) => !/vEthernet|WSL|Docker|VirtualBox|VMware|Hyper-V|Loopback|Tailscale|ZeroTier|VPN|NordLynx|WireGuard|Wintun|TAP-|Mullvad/i.test(name))
    .flatMap(([, addrs]) => addrs ?? [])
    .filter((a) => a.family === "IPv4" && !a.internal)
    .map((a) => a.address);
  return candidates.find((ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) ?? null;
}

export function parseDevices(xml) {
  return xml
    .split("<key>Properties</key>")
    .slice(1)
    .map((chunk) => ({
      udid: /<key>SerialNumber<\/key>\s*<string>([^<]+)<\/string>/.exec(chunk)?.[1],
      id: /<key>DeviceID<\/key>\s*<integer>(\d+)<\/integer>/.exec(chunk)?.[1],
      connection: /<key>ConnectionType<\/key>\s*<string>([^<]+)<\/string>/.exec(chunk)?.[1],
    }))
    .filter((d) => d.udid)
    .sort((a, b) => Number(b.connection === "USB") - Number(a.connection === "USB"));
}

/** A build still running is newer than any finished one, and may carry a native change: wait for it. */
export function pickRun(runs) {
  const newest = runs[0];
  if (newest && newest.status !== "completed") return { wait: newest.databaseId };
  const ok = runs.find((r) => r.conclusion === "success");
  if (!ok) return null;
  return ok === newest ? { use: ok.databaseId } : { use: ok.databaseId, newerFailed: newest.databaseId };
}

/** Reads a line from a raw-mode TTY without echoing it; Backspace edits, Ctrl+C exits. */
export function readHidden(input, output, prompt) {
  output.write(prompt);
  return new Promise((resolve) => {
    let line = "";
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === "\u0003") process.exit(130);
        if (ch === "\r" || ch === "\n") {
          input.off("data", onData);
          input.setRawMode(false);
          input.pause();
          output.write("\n");
          return resolve(line);
        }
        line = ch === "\u007f" || ch === "\b" ? line.slice(0, -1) : line + ch;
      }
    };
    input.setRawMode(true);
    input.on("data", onData);
    input.resume();
  });
}

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

function gh(args, opts = {}) {
  const r = spawnSync("gh", args, { cwd: ROOT, encoding: "utf8", ...opts });
  if (r.status !== 0) fail(`gh ${args.join(" ")} failed:\n${r.stderr ?? ""}`);
  return r.stdout;
}

function usbmuxd(message) {
  const body = Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>` +
      Object.entries({ ClientVersionString: "murlan", ProgName: "murlan", ...message })
        .map(([k, v]) => `<key>${k}</key><string>${v}</string>`)
        .join("") +
      `</dict></plist>`,
  );
  const header = Buffer.alloc(16);
  header.writeUInt32LE(16 + body.length, 0);
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(8, 8);
  header.writeUInt32LE(1, 12);
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const socket = net.connect(USBMUXD_PORT, "127.0.0.1", () => socket.write(Buffer.concat([header, body])));
    socket.setTimeout(5000, () => socket.destroy(new Error("usbmuxd did not answer")));
    socket.on("error", reject);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= buf.readUInt32LE(0)) {
        socket.end();
        resolve(buf.subarray(16, buf.readUInt32LE(0)).toString());
      }
    });
  });
}

/** The iPhones this PC sees now, those on a cable first. */
export const connectedIphones = async () => parseDevices(await usbmuxd({ MessageType: "ListDevices" }));

/** `%LOCALAPPDATA%\murlan-ios`, where the iPhone tools keep what they download. */
export const iosHome = () => path.join(process.env.LOCALAPPDATA ?? os.homedir(), "murlan-ios");

async function waitForIphone() {
  let told = false;
  for (;;) {
    let devices;
    try {
      devices = await connectedIphones();
    } catch (error) {
      if (error.code === "ECONNREFUSED") {
        fail('Windows cannot talk to iPhones. Install "Apple Devices" from the Microsoft Store, open it once, and rerun.');
      }
      fail(`The Apple Mobile Device service failed: ${error.message}. Reopen the Apple Devices app and rerun.`);
    }
    if (devices[0]) return devices[0];
    if (!told) {
      console.log(
        "• Waiting for the iPhone: plug it in by USB (a data cable, not charge-only), unlock it,\n" +
          "  open the Apple Devices app, and tap Trust on the phone if it asks.",
      );
      told = true;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function ensurePlumesign(home) {
  const exe = path.join(home, `plumesign-${PLUMESIGN.version}.exe`);
  if (existsSync(exe) && createHash("sha256").update(readFileSync(exe)).digest("hex") === PLUMESIGN.sha256) return exe;
  console.log(`• Downloading plumesign ${PLUMESIGN.version}…`);
  const res = await fetch(`https://github.com/${PLUMESIGN.repo}/releases/download/${PLUMESIGN.version}/${PLUMESIGN.asset}`, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) fail(`plumesign download failed: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== PLUMESIGN.sha256) fail(`plumesign checksum mismatch (${digest}); refusing to run it.`);
  writeFileSync(`${exe}.part`, bytes);
  renameSync(`${exe}.part`, exe);
  return exe;
}

function runsOf(ref, workflow) {
  return JSON.parse(
    gh(["run", "list", "--workflow", workflow, "--branch", ref, "-L", "10", "--json", "databaseId,status,conclusion,headSha"]),
  );
}

function watch(id) {
  console.log(`• Waiting for build ${id} (a native change compiles in ~20 min, anything else ~4)…`);
  const from = Date.now();
  const beat = setInterval(() => console.log(`  …still building, ${((Date.now() - from) / 60_000).toFixed(1)} min so far`), 30_000);
  return new Promise((resolve) =>
    spawn("gh", ["run", "watch", String(id), "--exit-status", "--compact", "--interval", "30"], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] }).on(
      "exit",
      (code) => {
        clearInterval(beat);
        if (code === 0) resolve(id);
        else fail(`Build ${id} failed: gh run view ${id} --log-failed`);
      },
    ),
  );
}

export function artifactFor(bench) {
  return bench
    ? { workflow: "ios-bench.yml", name: "murlan-ios-bench", ipa: "murlan-bench.ipa" }
    : { workflow: "ios-device.yml", name: "murlan-ios-dev", ipa: "murlan-dev.ipa" };
}

export function withBenchHost(configJson, ip, skip = [], only = [], build = "") {
  const config = JSON.parse(configJson);
  // The download is patched where it lies, so an earlier run's choice may still be in it.
  const { benchSkip, benchOnly, ...extra } = config.extra ?? {};
  return JSON.stringify({ ...config, extra: { ...extra, benchHost: ip, ...(build ? { benchBuild: build } : {}), ...(skip.length ? { benchSkip: skip } : {}), ...(only.length ? { benchOnly: only } : {}) } });
}

/** expo-constants serves this file as `Constants.expoConfig`; the app reads `extra.benchHost` at launch (lib/diagnostics/benchLaunch.ts). */
export function patchBenchHost(ipa, ip, skip = [], only = [], build = "") {
  const { zip, edited } = rewriteZipText(readFileSync(ipa), (name) => /^Payload\/[^/]+\.app\/EXConstants\.bundle\/app\.config$/.test(name), (text) => withBenchHost(text, ip, skip, only, build));
  if (edited.length !== 1) fail(`${ipa} has ${edited.length} EXConstants.bundle/app.config entries to carry the PC's address, not 1.`);
  writeFileSync(`${ipa}.part`, zip);
  renameSync(`${ipa}.part`, ipa);
}

export function benchUrl(ip, skip = [], only = []) {
  return `murlan://bench?host=${ip}&scenario=${only.length ? only.join(",") : "all"}${skip.length ? `&skip=${skip.join(",")}` : ""}`;
}

const TABLE_TEST = "lib/diagnostics/scenarios/effectsOnOff.ts";

/** Why `--table` will not play in the build made of `built`, in one sentence; null when it will. */
export function tableRefusal({ built, head, hasTest, older }) {
  if (!hasTest) return `The newest usable build (${built.slice(0, 9)}) is from before this test existed: start ios-bench.yml on the branch, and run this again once it is green.`;
  if (built !== head && !older) return `The newest usable build (${built.slice(0, 9)}) is not of the branch's latest commit (${head.slice(0, 9)}): start ios-bench.yml on the branch and run this again once it is green, or add --older-build to play that one.`;
  return null;
}

/** GitHub's answer to `api`, or null where it knows no such thing. */
function ghOrNull(api, jq) {
  const r = spawnSync("gh", ["api", api, "--jq", jq], { cwd: ROOT, encoding: "utf8" });
  if (r.status === 0) return r.stdout.trim();
  return /HTTP 404/.test(r.stderr ?? "") ? null : fail(`gh api ${api} failed:\n${r.stderr ?? ""}`);
}

function refuseUnlessTable(built, ref, older) {
  const head = ghOrNull(`repos/{owner}/{repo}/commits/${encodeURIComponent(ref)}`, ".sha");
  if (!head) fail(`GitHub knows no branch ${ref}.`);
  const hasTest = ghOrNull(`repos/{owner}/{repo}/contents/${TABLE_TEST}?ref=${built}`, ".sha") !== null;
  const refusal = tableRefusal({ built, head, hasTest, older });
  if (refusal) fail(refusal);
}

async function latestBuild(home, ref, bench, table, older) {
  const { workflow, name, ipa } = artifactFor(bench);
  let runs = runsOf(ref, workflow);
  let pick = pickRun(runs);
  if (pick?.newerFailed) {
    console.log(
      `⚠ The newest build (${pick.newerFailed}) failed; using ${pick.use}. If the failed one carried a native change,\n` +
        `  the app can crash on a missing native module: gh run view ${pick.newerFailed} --log-failed`,
    );
  }
  if (!pick) {
    const before = new Set(runs.map((r) => r.databaseId));
    console.log(`• No build of ${ref} yet: starting one.`);
    gh(["workflow", "run", workflow, "--ref", ref]);
    for (let i = 0; i < 30 && !pick?.wait; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      runs = runsOf(ref, workflow);
      const fresh = runs.find((r) => !before.has(r.databaseId));
      if (fresh) pick = { wait: fresh.databaseId };
    }
    if (!pick) fail("The dispatched build never showed up in gh run list.");
  }
  if (table) refuseUnlessTable(runs.find((r) => r.databaseId === (pick.use ?? pick.wait)).headSha, ref, older);
  const id = pick.use ?? (await watch(pick.wait));
  const buildsDir = path.join(home, "builds");
  const dir = path.join(buildsDir, String(id));
  if (!existsSync(path.join(dir, ipa))) {
    console.log(`• Downloading build ${id}…`);
    gh(["run", "download", String(id), "-n", name, "-D", dir]);
  }
  for (const old of readdirSync(buildsDir)) if (old !== String(id)) rmSync(path.join(buildsDir, old), { recursive: true, force: true });
  return { ipa: path.join(dir, ipa), fingerprint: readFileSync(path.join(dir, "fingerprint.txt"), "utf8").trim() };
}

export function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    }),
  );
}

async function login(plumesign) {
  if (!process.stdin.isTTY) fail("Signing in needs an interactive terminal: run npm run ios:device in one.");
  console.log("• Sign in with your Apple ID (free is fine). It stays saved; Apple may send a 2FA code.");
  const email = await ask("  Apple ID email: ");
  const password = await readHidden(process.stdin, process.stdout, "  Password (hidden): ");
  // The password goes over stdin, never argv, where any process of this user could read it.
  let log = "";
  const child = spawn(plumesign, ["account", "login", "-u", email], {
    stdio: ["pipe", "inherit", "pipe"],
    env: { ...process.env, PLUME_ANISETTE_URL: undefined, RUST_LOG: "info" },
  });
  child.stderr.on("data", (d) => { log += d; process.stderr.write(d); });
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  child.stdin.write(`${password}\n`);
  process.stdin.pipe(child.stdin);
  process.stdin.resume();
  const code = await new Promise((resolve) => { child.on("exit", resolve); child.on("error", () => resolve(1)); });
  process.stdin.unpipe(child.stdin);
  process.stdin.pause();
  return { ok: code === 0, error: errorLine(log) };
}

export function isAnisetteError(error) {
  return /anisette|provisioning socket|unknown variant .Busy|Plist error.*html|HTTP.*50[23].*(gsa\.apple|grandslam)|environment mismatch/i.test(error ?? "");
}

/** The signing server is slow or down, which says nothing against the saved identity: clearing it here costs a new sign-in. */
export function isServerDown(error) {
  return isAnisetteError(error) && /timed out|deadline|tcp connect|error sending request|HTTP.*50\d/i.test(error ?? "");
}

/** The first server in `servers` that answers, those in `tried` left out; null when none does. */
export async function answeringServer(servers, tried, fetchFn = fetch) {
  const left = servers.filter((server) => !tried.includes(server));
  const up = await Promise.all(left.map((server) =>
    fetchFn(`${server}/v3/client_info`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.ok, () => false)));
  return left[up.indexOf(true)] ?? null;
}

/** Moves to a server not in `tried` and clears the identity the last one made, which Apple rejects from another. */
async function rotateAnisette(plumesign, tried) {
  const server = await answeringServer(ANISETTE_SERVERS, tried);
  if (!server) fail("No signing server answers right now. They are public and free, and often back within the hour: run the same command again later. Nothing on the iPhone changed.");
  tried.push(server);
  console.log(`• Signing through ${server}, with a fresh identity…`);
  const r = spawnSync(plumesign, ["anisette", "server", "--set", server], { encoding: "utf8", env: { ...process.env, PLUME_ANISETTE_URL: undefined } });
  if (r.status !== 0) console.log(`  (anisette server set failed: ${r.stderr || r.stdout || r.status})`);
  const dir = path.join(process.env.APPDATA ?? "", "PlumeImpactor");
  for (const name of ["anisette", "state.plist"]) rmSync(path.join(dir, name), { recursive: true, force: true });
}

const SIGN_INS_MAX = 2;
let signIns = 0;

async function loginWithFallback(plumesign) {
  const failed = () => fail("Apple ID sign-in failed (log above). Wait 10 min between attempts; repeated logins can lock the Apple ID.");
  const tried = [];
  for (;;) {
    if (signIns++ >= SIGN_INS_MAX) failed();
    await rotateAnisette(plumesign, tried);
    const r = await login(plumesign);
    if (r.ok) return;
    if (!isAnisetteError(r.error)) failed();
    await new Promise((res) => setTimeout(res, 5000));
  }
}

/** The `Error:` line plumesign exits with; its info lines ("Restoring session…") must not be read as failures. */
export function errorLine(log) {
  return log.split(/\r?\n/).findLast((l) => l.startsWith("Error:")) ?? "";
}

async function sign(plumesign, ipa) {
  const { udid } = await waitForIphone();
  return new Promise((resolve) => {
    let log = "";
    const child = spawn(plumesign, ["sign", "--package", ipa, "--apple-id", "--register-and-install", "--udid", udid], {
      stdio: ["inherit", "inherit", "pipe"],
      env: { ...process.env, PLUME_ANISETTE_URL: undefined, RUST_LOG: "info" },
    });
    child.stderr.on("data", (d) => {
      log += d;
      process.stderr.write(d);
    });
    child.on("error", (e) => resolve({ ok: false, error: `Error: ${e.message}` }));
    child.on("exit", (code) => resolve({ ok: code === 0, error: errorLine(log) }));
  });
}

async function install(home, plumesign, build, forceLogin) {
  const accounts = path.join(process.env.APPDATA ?? "", "PlumeImpactor", "accounts.json");
  if (forceLogin || !existsSync(accounts)) await loginWithFallback(plumesign);
  console.log("• Signing and installing on the iPhone…");
  let result = await sign(plumesign, build.ipa);
  for (let wait = 0; !result.ok && isServerDown(result.error) && wait < 3; wait++) {
    console.log("• The signing server is slow; your sign-in is kept. Trying again in 30 seconds…");
    await new Promise((res) => setTimeout(res, 30_000));
    result = await sign(plumesign, build.ipa);
  }
  if (!result.ok && isServerDown(result.error)) fail("The signing server is still slow. Your sign-in is kept: run the same command later, or add --login to sign in again through another server.");
  const tried = [];
  while (!result.ok && isAnisetteError(result.error) && tried.length < ANISETTE_SERVERS.length) {
    await rotateAnisette(plumesign, tried);
    await new Promise((res) => setTimeout(res, 5000));
    result = await sign(plumesign, build.ipa);
  }
  if (!result.ok && /login|session|authenticat|token|No account/i.test(result.error)) {
    await loginWithFallback(plumesign);
    result = await sign(plumesign, build.ipa);
  }
  if (!result.ok && /pair|trust|password protected|locked/i.test(result.error)) {
    fail("The iPhone has not trusted this PC: unlock it, open the Apple Devices app, tap Trust on the phone, then rerun.");
  }
  if (!result.ok) fail("Install failed (log above). Keep the iPhone unlocked; if a free-account limit is named, delete an old sideloaded app.");
  const first = !existsSync(path.join(home, "state.json"));
  writeFileSync(path.join(home, "state.json"), JSON.stringify({ fingerprint: build.fingerprint, installedAt: Date.now() }));
  if (first) {
    console.log(
      "\n  First install, on the iPhone once:\n" +
        "   1. Settings › General › VPN & Device Management › your Apple ID › Trust.\n" +
        "   2. Settings › Privacy & Security › Developer Mode › On, restart, confirm.\n",
    );
  }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => (s.end(), resolve(true)));
    s.setTimeout(1000, () => (s.destroy(), resolve(false)));
    s.on("error", () => resolve(false));
  });
}

function stopChild(child) {
  if (child.exitCode === null) killTree(child.pid);
}

export function metroEnv(env, ip, diagnostics) {
  return {
    ...env,
    EXPO_PUBLIC_DOMAIN: `http://${ip}:${SERVER_PORT}`,
    REACT_NATIVE_PACKAGER_HOSTNAME: ip,
    ...(diagnostics ? { EXPO_PUBLIC_DIAGNOSTICS: "1" } : {}),
  };
}

const RUN_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;

/** What came in over the Wi-Fi, from anyone on it: no control or direction characters reach the terminal, and no more than `most` of it. */
export const printable = (text, most) => String(text).slice(0, most).replace(/[^\P{C}\n]/gu, "");

const FIGURES_MAX = 4000;
const GATES_MAX = 100_000;

/** The figures a phone sent as it finished `effectsOnOff`, in columns. */
export function figuresTable(rows) {
  const sent = printable(rows.findLast((r) => r.k === "figures")?.text ?? "", FIGURES_MAX);
  if (!sent) return null;
  const text = printable(withGpu(sent, rows), 2 * FIGURES_MAX);
  const lines = text.split("\n").map((line) => line.split("|"));
  const wide = lines.filter((cells) => cells.length > 1).reduce((w, cells) => cells.map((cell, i) => Math.max(w[i] ?? 0, cell.length)), []);
  return lines.map((cells) => (cells.length > 1 ? cells.map((cell, i) => cell.padEnd(wide[i])).join("  ").trimEnd() : cells[0])).join("\n");
}

async function benchServe(ip, gates, resumeFile, skip, only, gpuHome) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = resumeFile ?? path.join(ROOT, "diagnostics", `${stamp}.ndjson`);
  const earlier = resumeFile ? readRows(file).length : 0;
  if (await portOpen(COLLECTOR_PORT)) fail(`Port ${COLLECTOR_PORT} is taken (a leftover collector?); stop it and rerun.`);
  const collector = spawn(process.execPath, [path.join(ROOT, "scripts", "bench", "diagnostics-collector.mjs"), file], { cwd: ROOT, stdio: "inherit" });
  process.on("exit", () => stopChild(collector));
  if (gates || only.length) collector.on("exit", (code) => fail(`The diagnostics collector exited (${code}); no rows can land.`));
  const stopGpu = gpuHome ? await startGpu(gpuHome, (await waitForIphone()).udid, file) : () => {};
  console.log(`• Bench build installed. Tap the Murlan Royale icon on the iPhone (or open ${benchUrl(ip, skip, only)}, not both) and leave it face up.`);
  if (skip.length) console.log(`• Resuming ${path.basename(file)}: skipping ${skip.join(", ")}.`);
  if (only.length) {
    console.log("• It plays by itself for about six minutes, then shows its figures: take a screenshot. The same figures come here, and the full record. If the phone has finished and nothing came, press its Share button, then Ctrl-C here.");
    await waitForRunEnd(() => readRows(file), { timeoutMs: RUN_TIMEOUT_MS });
    stopGpu();
    console.log(`\n${figuresTable(readRows(file)) ?? "The run ended without figures."}\n\n• Kept in ${path.relative(ROOT, file)}`);
    process.exit(0);
  }
  if (!gates) return;
  console.log("• Waiting for the run to finish (pauses and interruptions are fine; Ctrl-C and rerun with --resume any time)…");
  const { names, timedOut } = await waitForRunEnd(() => readRows(file).slice(earlier), { timeoutMs: RUN_TIMEOUT_MS });
  const { pass, markdown: told } = gateTable(untilRunEnd(readRows(file), earlier), names, timedOut);
  const markdown = printable(told, GATES_MAX);
  const head = !timedOut
    ? ""
    : names.length === 0
      ? "No run reached the collector in 7 days: is the phone on this PC's Wi-Fi, and was the Murlan Royale icon tapped?\n\n"
      : "The run did not finish within 7 days; unfinished scenarios are missing.\n\n";
  const out = path.join(ROOT, "diagnostics", `${stamp}.md`);
  writeFileSync(out, `Device bench, ${pass ? "every gate passed" : "NOT every gate passed"} (${path.basename(file)}).\n\n${head}${markdown}\n`);
  console.log(`\n${head}${markdown}\n\n• ${pass ? "Every gate passed." : "Not every gate passed."} To post it: gh issue comment 1259 --body-file ${path.relative(ROOT, out)}`);
  process.exit(pass ? 0 : 1);
}

export async function serverReady(fetchFn = fetch) {
  try {
    const r = await fetchFn(`http://127.0.0.1:${SERVER_PORT}/health/ready`, { signal: AbortSignal.timeout(1000) });
    if (!r.ok) return false;
    const b = await r.json();
    return b.db === "connected" && b.redis === "connected";
  } catch { return false; }
}

const SERVER_DEADLINE_MS = 10 * 60 * 1000;

/** Starts (or adopts a verified) game server; resolves when /health/ready says db+redis connected. */
async function startServer(home) {
  if (await portOpen(SERVER_PORT)) {
    for (let i = 0; i < 120 && !(await serverReady()); i++) await new Promise((r) => setTimeout(r, 500));
    if (await serverReady()) { console.log(`• Game server already running on :${SERVER_PORT}; using it.`); return; }
    throw new Error(`Port ${SERVER_PORT} is taken by something that is not a ready Murlan server. Stop it (netstat -ano | findstr :${SERVER_PORT}) and rerun.`);
  }
  const logFile = path.join(home, "server.log");
  console.log(`• Starting game server on :${SERVER_PORT} (Docker Postgres+Valkey, api-only; log: ${logFile})…`);
  const t0 = Date.now();
  let lastLine = "";
  const server = spawn(process.execPath, [path.join(ROOT, "scripts", "dev", "e2e-server.mjs"), "--play", "--api-only"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  const out = openSync(logFile, "w");
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (d) => { writeFileSync(out, d); lastLine = String(d).trim().split(/\r?\n/).at(-1) || lastLine; });
  const exited = new Promise((resolve) => server.on("exit", (code, signal) => resolve(code ?? signal)));
  process.on("exit", () => stopChild(server));
  process.on("SIGINT", () => process.exit(130));
  const tail = () => { try { return readFileSync(logFile, "utf8").trim().split(/\r?\n/).slice(-30).join("\n"); } catch { return ""; } };
  let beat = 0;
  while (!(await serverReady())) {
    const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r(null), 500))]);
    if (code !== null) throw new Error(`Game server exited (${code}) before it came up. Last log lines:\n${tail()}`);
    const elapsed = Date.now() - t0;
    if (elapsed > SERVER_DEADLINE_MS) { stopChild(server); throw new Error(`Game server not ready after ${SERVER_DEADLINE_MS / 60000} min. Last log lines:\n${tail()}`); }
    if (elapsed - beat >= 10000) { beat = elapsed; console.log(`  …still starting (${Math.round(elapsed / 1000)}s)${lastLine ? `: ${lastLine}` : ""}`); }
  }
  exited.then((code) => console.error(`\n✖ The game server stopped (${code}); online play is down. See ${logFile}.`));
  console.log(`• Game server up in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}

async function serve(home, diagnostics, serverPromise) {
  const ip = lanAddress(os.networkInterfaces());
  if (!ip) fail("No Wi-Fi/LAN address on this PC; the phone must share a network with it.");
  if (await portOpen(8081)) fail("Port 8081 (Metro) is taken; stop the other Metro and rerun.");
  console.log(`• Metro for the dev build at http://${ip}:8081. First time: scan the QR code with the iPhone camera.\n`);
  if (diagnostics) {
    if (await portOpen(COLLECTOR_PORT)) fail(`Port ${COLLECTOR_PORT} is taken (a leftover collector?); stop it and rerun.`);
    const collector = spawn(process.execPath, [path.join(ROOT, "scripts", "bench", "diagnostics-collector.mjs")], { cwd: ROOT, stdio: "inherit" });
    process.on("exit", () => stopChild(collector));
    collector.on("exit", (code) => fail(`The diagnostics collector exited (${code}).`));
    console.log(`• Diagnostics build: once the app loads, open murlan://bench?host=${ip}&scenario=all on the phone.`);
  }
  const metro = startBin("npx", ["expo", "start", "--dev-client", "--lan", "--no-dev", "--minify", "--port", "8081"], {
    cwd: ROOT, stdio: "inherit", env: metroEnv(process.env, ip, diagnostics),
  });
  metro.on("exit", (code) => process.exit(code ?? 0));
  try { await serverPromise; } catch (e) { fail(e.message); } // Metro warms up while Docker/server finish
  console.log("• Ready: open Murlan on the iPhone (same Wi-Fi).");
}

async function main() {
  if (process.platform !== "win32") fail("Windows only: the pinned plumesign is the Windows x64 build.");
  if (!process.env.APPDATA) fail("APPDATA is not set; plumesign cannot find its account store.");
  const args = process.argv.slice(2);
  const refAt = args.indexOf("--ref");
  const ref = refAt === -1 ? "main" : args[refAt + 1];
  try {
    createRequire(path.join(ROOT, "package.json")).resolve("expo-dev-client/package.json");
  } catch {
    console.log("• Installing dependencies (expo-dev-client is missing)…");
    try {
      runBin("npm", ["install"], { cwd: ROOT, stdio: "inherit" });
    } catch {
      fail("npm install failed.");
    }
  }
  const home = iosHome();
  mkdirSync(path.join(home, "builds"), { recursive: true });

  if (args.includes("--gpu-remove")) {
    process.exitCode = removeGpuReader(home) ? 0 : 1;
    return;
  }
  const gates = args.includes("--gates");
  const table = args.includes("--table");
  if (table && (gates || args.includes("--resume"))) fail("--table plays one short test: leave out --gates and --resume.");
  if (args.includes("--gpu") && !table) fail("--gpu reads the graphics chip beside the table's test: add --table.");
  const bench = gates || table || args.includes("--bench");
  const only = table ? ["effectsOnOff"] : [];
  const resumeAt = args.indexOf("--resume");
  const resumeFile = resumeAt === -1 ? undefined : path.resolve(args[resumeAt + 1] ?? "");
  if (resumeFile && !existsSync(resumeFile)) fail(`--resume needs an existing diagnostics file; ${resumeFile} is not one.`);
  if (resumeFile && !bench) fail("--resume continues a bench run: add --gates or --bench.");
  const skip = resumeFile ? doneScenarios(readRows(resumeFile)) : [];
  const ip = lanAddress(os.networkInterfaces());
  if (bench && !ip) fail("No Wi-Fi/LAN address on this PC; the phone must share a network with it.");
  const gpuHome = args.includes("--gpu") && (await ensureGpuReader(home, ask)) ? home : null;
  const serverPromise = bench ? null : startServer(home);
  serverPromise?.catch(() => {}); // awaited in serve(); avoid unhandled rejection while installing
  const [plumesign, build] = await Promise.all([ensurePlumesign(home), latestBuild(home, ref, bench, table, args.includes("--older-build"))]);
  const statePath = path.join(home, "state.json");
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null;
  const made = build.fingerprint.replace(/^bench-/, "");
  if (bench) build.fingerprint += `@${ip}${skip.length ? `+skip:${skip.join(",")}` : ""}${only.length ? `+only:${only.join(",")}` : ""}`;
  if (args.includes("--reinstall") || args.includes("--login") || needsInstall(state, { fingerprint: build.fingerprint, now: Date.now() })) {
    if (bench) patchBenchHost(build.ipa, ip, skip, only, made);
    await install(home, plumesign, build, args.includes("--login"));
  } else {
    console.log(`• The installed build is current (signed ${((Date.now() - state.installedAt) / 86400000).toFixed(1)} days ago).`);
  }
  if (bench) await benchServe(ip, gates, resumeFile, skip, only, gpuHome);
  else await serve(home, args.includes("--diagnostics"), serverPromise);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
