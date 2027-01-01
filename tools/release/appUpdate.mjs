// Sends the app's JavaScript to installed phones, run by .github/workflows/app-update.yml
// (docs/operations/OPERATIONS.md § Publishing an app update without the stores).
//
//   appUpdate.mjs preview      checks, exports, publishes to the preview channel; outputs its groups
//   appUpdate.mjs production   checks again, then gives production the very update preview got
//   appUpdate.mjs record <app> <sha>   after an upload from a Mac: keeps the build's fingerprint as a tag
//
// Whatever cannot be read throws, and nothing is published.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { gh, git, REPO } from "../../scripts/lib/cli.mjs";
import { sourceLabels } from "./guards.mjs";
import { image, IMAGE } from "./release.mjs";

const PROTOCOL = "murlan.protocol-version";
const HASH = /^[0-9a-f]{40}$/;
const TAG = "store-ios-";

/** Why this commit may not go to phones, one line each. `runtimes` and `builds` are by platform. */
export function refusals({ gate, source, live, runtimes, builds }) {
  const found = [];
  if (gate.length === 0 || gate.some((conclusion) => conclusion !== "success")) found.push(`CI gate is ${gate.join(", ") || "missing"} on this commit: an update needs it green`);
  if (!/^\d+$/.test(live ?? "")) found.push("the live server's PROTOCOL_VERSION could not be read");
  else if (source !== live) found.push(`this app speaks PROTOCOL_VERSION ${source} and the live server ${live}: release the server first`);
  if (Object.keys(runtimes).length === 0) found.push("no platform to publish for");
  for (const [platform, runtime] of Object.entries(runtimes)) {
    if (!HASH.test(runtime ?? "")) found.push(`${platform}: no fingerprint could be made`);
    else if (!builds[platform]?.includes(runtime)) found.push(`${platform}: no recorded store build has fingerprint ${runtime}: native code changed since, or the build was never recorded`);
  }
  return found;
}

/** The commit production says it runs, from its /metrics. */
export function servedCommit(metrics) {
  const commit = /^murlan_build_info\{commit="([0-9a-f]{40})"\} 1$/m.exec(metrics)?.[1];
  if (!commit) throw new Error("the live server did not say which commit it runs");
  return commit;
}

/** The iPhone builds a Mac uploaded, from `git ls-remote --tags`. */
export const recordedBuilds = (refs) => [...refs.matchAll(new RegExp(`refs/tags/${TAG}([0-9a-f]{40})$`, "gm"))].map((match) => match[1]);

/** The groups of a publish that reached exactly the builds the checks were about. */
export function groupsOf(updates, runtimes) {
  const got = Object.fromEntries(updates.map((update) => [update.platform, update.runtimeVersion]));
  const platforms = Object.keys(runtimes);
  if (updates.length !== platforms.length || platforms.some((platform) => got[platform] !== runtimes[platform])) {
    throw new Error(`EAS published for ${JSON.stringify(got)}, not ${JSON.stringify(runtimes)}`);
  }
  return [...new Set(updates.map((update) => update.group))];
}

const need = (name) => {
  if (!process.env[name]) throw new Error(`${name} is not set`);
  return process.env[name];
};
const run = (command, args, env = process.env) => execFileSync(command, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 });
const eas = (...args) => JSON.parse(run("eas", [...args, "--json", "--non-interactive"]));

async function liveProtocol(stage) {
  let tag = "live";
  if (stage === "production") {
    const res = await fetch(`${need("PUBLIC_URL")}/metrics`, { headers: { authorization: `Bearer ${need("METRICS_TOKEN")}` }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`the live server answered /metrics with ${res.status}`);
    tag = servedCommit(await res.text());
  }
  return image(`${IMAGE}:${tag}`).labels[PROTOCOL];
}

async function check(stage) {
  const wanted = need("PLATFORM");
  const platforms = wanted === "all" ? ["ios", "android"] : [wanted];
  const tags = recordedBuilds(git()(["ls-remote", "--tags", "origin"]));
  const runtimes = {};
  const builds = {};
  for (const platform of platforms) {
    runtimes[platform] = JSON.parse(run("npx", ["expo-updates", "runtimeversion:resolve", "--platform", platform])).runtimeVersion;
    const made = eas("build:list", "--platform", platform, "--channel", "production", "--status", "finished", "--limit", "50").map((build) => build.runtime?.version);
    builds[platform] = platform === "ios" ? [...made, ...tags] : made;
  }
  const { check_runs } = JSON.parse(gh(["api", `repos/${REPO}/commits/${git().text(["rev-parse", "HEAD"])}/check-runs?check_name=CI%20gate`]));
  const found = refusals({ gate: check_runs.map((r) => r.conclusion ?? r.status), source: sourceLabels()[PROTOCOL], live: await liveProtocol(stage), runtimes, builds });
  if (found.length > 0) throw new Error(found.join("; "));
  return runtimes;
}

async function preview() {
  const message = need("MESSAGE");
  const runtimes = await check("preview");
  const platforms = Object.keys(runtimes);
  // The store profile's settings, from the one file a store build takes them from, and no .env file's.
  const settings = JSON.parse(readFileSync("eas.json", "utf8")).build.production.env;
  run("npx", ["expo", "export", "--output-dir", "dist", "--dump-assetmap", ...platforms.flatMap((platform) => ["--platform", platform])], { ...process.env, ...settings, EXPO_NO_DOTENV: "1" });
  const { fileMetadata } = JSON.parse(readFileSync("dist/metadata.json", "utf8"));
  for (const platform of platforms) {
    if (!readFileSync(path.join("dist", fileMetadata[platform].bundle)).includes(settings.EXPO_PUBLIC_DOMAIN)) throw new Error(`the ${platform} bundle does not name the server ${settings.EXPO_PUBLIC_DOMAIN}`);
  }
  const updates = eas("update", "--channel", "preview", "--environment", "production", "--platform", need("PLATFORM"), "--skip-bundler", "--input-dir", "dist", "--message", message);
  appendFileSync(need("GITHUB_OUTPUT"), `groups=${groupsOf(updates, runtimes).join(" ")}\n`);
}

async function production() {
  const groups = need("GROUPS_PUBLISHED").split(" ");
  await check("production");
  for (const group of groups) eas("update:republish", "--group", group, "--destination-channel", "production", "--message", need("MESSAGE"));
  appendFileSync(need("GITHUB_STEP_SUMMARY"), `Published to production from preview's ${groups.join(", ")}\n`);
}

/** What Xcode built into the app is what the phone asks updates for, so that is what is kept. */
function record(app, sha) {
  const hash = readFileSync(path.join(app, "EXUpdates.bundle", "fingerprint"), "utf8").trim();
  if (!HASH.test(hash)) throw new Error(`${app} holds no fingerprint`);
  const ref = `refs/tags/${TAG}${hash}`;
  // --no-verify: the hook tests a change, and this commit is already main's.
  if (!git()(["ls-remote", "origin", ref])) git()(["push", "--no-verify", "origin", `${sha}:${ref}`]);
  console.log(`recorded ${TAG}${hash}`);
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    const command = { preview, production, record }[process.argv[2]];
    if (!command) throw new Error("usage: appUpdate.mjs preview|production|record <app> <sha>");
    await command(...process.argv.slice(3));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
