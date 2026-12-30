// `npm run toolchain`: whether this machine runs the toolchain the repo is pinned to, and which
// differences it is silently absorbing. Exit 1 on a difference that changes results; `--inform`
// (the SessionStart hook) prints the same and always exits 0.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installedPlugins, mainCheckout, missingPlugins, missingSkills, wantedPlugins } from "./lib/claudeTools.mjs";
import { isInvokedDirectly } from "./lib/entry.mjs";

const FINGERPRINT_BYTES = 1 << 20;
const BROWSER_DIRS = { chromium: "chromium", "chromium-headless-shell": "chromium_headless_shell", ffmpeg: "ffmpeg" };

/**
 * @param {{
 *   node: string, wantNodeMajor: number,
 *   wantedBrowsers: { name: string, revision: string }[],
 *   browserState: (dir: string) => "present" | { aliasOf: string } | { copyOf: string } | "missing",
 *   dockerUp: boolean,
 *   unreadable?: Map<string, string>,
 *   claudeMissing?: string[],
 * }} facts
 * @returns {{ level: "error" | "warn", text: string }[]}
 */
export function toolchainFindings({ node, wantNodeMajor, wantedBrowsers, browserState, dockerUp, unreadable = new Map(), claudeMissing = [] }) {
  const findings = [];
  if (Number(node.split(".")[0]) !== wantNodeMajor) {
    findings.push({ level: "error", text: `Node ${node} runs here; deploy/runtime.json and .node-version pin ${wantNodeMajor}. Tests and plants can pass here and fail in CI.` });
  }
  for (const name of Object.keys(BROWSER_DIRS)) {
    if (!wantedBrowsers.some((b) => b.name === name)) findings.push({ level: "error", text: `playwright-core lists no ${name} build: nothing here would have checked it.` });
  }
  for (const { name, revision } of wantedBrowsers) {
    const dir = `${BROWSER_DIRS[name]}-${revision}`;
    const state = browserState(dir);
    if (state === "missing") findings.push({ level: "error", text: `${name} ${revision} (${dir}) is not installed: \`npx playwright install ${name}\`.` });
    else if (state !== "present") {
      const [how, of] = "aliasOf" in state ? ["an alias", state.aliasOf] : ["a copy", state.copyOf];
      findings.push({ level: "warn", text: `${dir} is ${how} of ${of}: e2e results here come from a different browser build than CI's.` });
    }
  }
  for (const [dir, why] of unreadable) findings.push({ level: "warn", text: `${dir} in the browser store cannot be read (${why}): it was left out of the comparison of builds.` });
  if (!dockerUp) findings.push({ level: "warn", text: "the docker daemon is not answering; e2e and the integration stack need it (start it by hand in a cloud container)." });
  if (claudeMissing.length > 0) findings.push({ level: "warn", text: `Claude Code skills and plugins this repository uses are not installed here (${claudeMissing.join(", ")}): \`npm run setup -- --claude\`, then restart Claude Code.` });
  return findings;
}

/** The size and both ends of the largest file under `dir`: the browser binary, which two revisions never share, without reading all of it at session start. */
function fingerprint(dir) {
  let biggest = { size: -1, file: "" };
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const file = path.join(d, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && statSync(file).size > biggest.size) biggest = { size: statSync(file).size, file };
    }
  };
  walk(dir);
  if (!biggest.file) return undefined;
  const fd = openSync(biggest.file, "r");
  try {
    const hash = createHash("sha256").update(String(biggest.size));
    const window = Buffer.alloc(Math.min(FINGERPRINT_BYTES, biggest.size));
    for (const at of [0, Math.max(0, biggest.size - window.length)]) {
      readSync(fd, window, 0, window.length, at);
      hash.update(window);
    }
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}

/** The store's builds as `browserState` reads them, and the entries it could not read: one broken symlink among the siblings is a finding of its own, not the end of the check. */
export function readStore(store) {
  const unreadable = new Map();
  const print = (dir) => {
    try {
      return fingerprint(path.join(store, dir));
    } catch (err) {
      unreadable.set(dir, err?.code ?? String(err?.message ?? err));
      return undefined;
    }
  };
  const browserState = (dir) => {
    const at = path.join(store, dir);
    if (!existsSync(at)) return "missing";
    if (lstatSync(at).isSymbolicLink()) return { aliasOf: path.basename(realpathSync(at)) };
    const kind = dir.slice(0, dir.lastIndexOf("-") + 1);
    const mine = fingerprint(at);
    const twin = mine && readdirSync(store).find((d) => d !== dir && d.startsWith(kind) && print(d) === mine);
    return twin ? { copyOf: twin } : "present";
  };
  return { browserState, unreadable };
}

// In a cloud container cloud-session.mjs starts the daemon from a hook that runs beside this one.
function dockerAnswers(inform) {
  const until = Date.now() + (inform && process.env.CLAUDE_CODE_REMOTE === "true" ? 10_000 : 0);
  for (;;) {
    if (spawnSync("docker", ["info"], { stdio: "ignore", timeout: inform ? 2_000 : 15_000 }).status === 0) return true;
    if (Date.now() >= until) return false;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}

function report(inform) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const main = mainCheckout(root);
  const require = createRequire(path.join(root, "package.json"));
  const wantNodeMajor = JSON.parse(readFileSync(path.join(root, "deploy", "runtime.json"), "utf8")).node;
  const browsers = JSON.parse(readFileSync(path.join(path.dirname(require.resolve("playwright-core/package.json")), "browsers.json"), "utf8")).browsers;
  const store = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), ".cache", "ms-playwright");
  const { browserState, unreadable } = readStore(store);
  return toolchainFindings({
    node: process.versions.node,
    wantNodeMajor,
    wantedBrowsers: browsers.filter((b) => b.name in BROWSER_DIRS),
    browserState,
    unreadable,
    claudeMissing: [...missingSkills(main), ...missingPlugins(wantedPlugins(main), installedPlugins(), main)],
    dockerUp: dockerAnswers(inform),
  });
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const inform = process.argv.includes("--inform");
  let findings;
  try {
    findings = report(inform);
  } catch (err) {
    findings = [{ level: "error", text: `the toolchain check itself failed: ${err instanceof Error ? err.message : String(err)}` }];
  }
  for (const { level, text } of findings) console.log(`${level}: ${text}`);
  if (findings.length === 0) console.log("toolchain: as pinned");
  process.exit(!inform && findings.some((f) => f.level === "error") ? 1 : 0);
}
