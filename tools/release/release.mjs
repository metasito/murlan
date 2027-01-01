// The one way production changes, run by .github/workflows/release.yml and by a person
// (docs/operations/HOSTING.md § Releasing).
//
//   npm run release -- <status|all|game|backend|db|redis|site> [flags]
//
//   status   what runs, and whether the database fits it. Changes nothing.
//   game     the image: web, API and live matches are one. `backend` is the same.
//   db       dumps the database; with --drop-accounts=N also recreates it and redeploys.
//   redis    checks Valkey; --restart restarts it.
//   site     rebuilds the website and pushes its repository. `website` is the same.
//   all      game, redis and site.
//
//   --branch=release/<name> release from that branch (default: main)
//   --version=<sha|latest>  a commit of the branch (default: latest); an older one rolls back
//   --forward               refuse a --version without the live commit, as `latest` does
//   --dry-run               every check, no change
//   --prelaunch             needed while deploy/runtime.json says launched false
//   --drop-accounts=N       allow a recreate, naming how many accounts it destroys
//   --skip-side-by-side     do not run the live image beside the candidate (that needs Docker)
//   --restart               with redis
//
// Settings: the environment, else ~/.murlan-deploy.env: COOLIFY_URL, COOLIFY_TOKEN, PUBLIC_URL,
// and MURLAN_SSH (user@host), without which the database is not looked at. METRICS_TOKEN is read
// over SSH when unset. The app's own secrets stay in Coolify.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { runBin } from "../../scripts/lib/proc.mjs";

const REPO = "metasito/murlan";
export const IMAGE = `ghcr.io/${REPO}`;
const SITE_REPO = `${REPO}-royale`;
const TARGETS = ["status", "all", "game", "db", "redis", "site"];
const root = path.resolve(import.meta.dirname, "..", "..");

export function targetOf(word) {
  const target = { backend: "game", website: "site" }[word] ?? word;
  return TARGETS.includes(target) ? target : null;
}

export const isReleaseBranch = (name) => /^(main|release\/[^/]+)$/.test(name);

/** `latest` only moves forward, so a branch without the live hotfix is released only by naming its commit. */
export function forwardRefusal({ version, live, next, contained }) {
  if (version !== "latest" || !live || contained) return null;
  return `${next} does not contain the live ${live}: merge that in first, or release without it with --version=${next}`;
}

/** An image boots on a database made from its own baseline, `first`, whatever either has applied since. */
export const databaseFits = (first, known) => known.map(String).includes(first);

/** `launched` is every word on it, main's and the released commit's: neither an old commit nor a branch decides alone. */
export function dropRefusal({ launched, accounts, accepted }) {
  if (launched.some((value) => value !== false)) return "launched: the database is never recreated (docs/operations/OPERATIONS.md § Launching)";
  if (accepted !== String(accounts)) return `this destroys the database, ${accounts} accounts in it: to accept, pass --drop-accounts=${accounts}`;
  return null;
}

/** DEPLOY-RUNBOOK.md § Rolling back: an older build neither reads newer matches nor an older schema. */
export function rollbackRefusal({ recreated, live, next }) {
  if (recreated) return "the database was recreated";
  if (!live) return "there was no image before";
  const label = "murlan.game-schema-version";
  if (live[label] !== next[label]) return "the stored-match version changed: drain first (DEPLOY-RUNBOOK.md § Rolling back)";
  return null;
}

let flags = {};
let dry = false;
let saved = {};

function fail(message) {
  throw new Error(message);
}
const say = (message) => console.log(`• ${message}`);
const warnings = [];
/** Said where it happens, and again at the end so that a long run does not bury it. */
const warn = (message) => {
  warnings.push(message);
  console.log(`! ${message}`);
};
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: "utf8", cwd: root, ...options }).trim();
/** For the released commit's own code and its dependencies' install scripts: none of them needs a secret. */
const child = (file, args, cwd, env) => {
  const { COOLIFY_TOKEN, METRICS_TOKEN, GH_TOKEN, ...rest } = process.env;
  runBin(file, args, { cwd, stdio: "inherit", env: { ...rest, ...env } });
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const lookup = (name) => process.env[name] || saved[name];
const setting = (name) => lookup(name) || fail(`${name} is not set (docs/operations/HOSTING.md § Releasing)`);

// Windows' own ssh reads the key from the Windows agent; Git's does not.
const SSH = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "OpenSSH", "ssh.exe") : "ssh";
const remote = (script) => run(SSH, ["-o", "BatchMode=yes", setting("MURLAN_SSH"), "bash -s"], { input: `set -euo pipefail\n${script}\n` });

async function coolify(route, method = "GET", body) {
  // A read is asked again: one network blip must not roll back a healthy release.
  const attempts = method === "GET" && !route.startsWith("/deploy?") ? 5 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await request(route, method, body);
    } catch (error) {
      if (attempt >= attempts) throw error;
      await sleep(3_000);
    }
  }
}

async function request(route, method, body) {
  const res = await fetch(`${setting("COOLIFY_URL")}/api/v1${route}`, {
    method,
    // No kept-alive socket: the run blocks for minutes in child processes, and a reused one is dead by then.
    headers: { authorization: `Bearer ${setting("COOLIFY_TOKEN")}`, "content-type": "application/json", connection: "close" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) fail(`Coolify ${method} ${route}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** The uuid of the one named so; `infra/coolify-resources.sh` makes them under these names. */
const named = (list, name) => list.find((item) => item.name === name) ?? fail(`Coolify has nothing named \`${name}\``);
const application = async () => named(await coolify("/applications"), "murlan");
const store = async (name) => named(await coolify("/databases"), name).uuid;

/** Asked before anything changes: a setting found missing afterwards would roll back a good release. */
function requireVerifySettings() {
  setting("PUBLIC_URL");
  if (!lookup("METRICS_TOKEN")) setting("MURLAN_SSH");
}

const refOf = (tag) => (tag.startsWith("sha256-") ? `${IMAGE}@sha256:${tag.slice(7)}` : `${IMAGE}:${tag}`);
const inspect = (ref, part) => JSON.parse(run("docker", ["buildx", "imagetools", "inspect", ref, "--format", `{{json .${part}}}`]));

export function image(ref) {
  const found = inspect(ref, "Image");
  const labels = (found.config ?? found["linux/amd64"].config).Labels;
  const revision = labels["org.opencontainers.image.revision"];
  if (!/^[0-9a-f]{40}$/.test(revision ?? "")) fail(`${ref} names no commit`);
  return { ref, labels, revision, digest: inspect(ref, "Manifest").digest };
}

/** What Coolify is set to run is the truth about production, a failed release included. */
function liveImage(tag) {
  if (!tag.startsWith("sha256-")) {
    let released = true;
    try {
      inspect(`${IMAGE}:live`, "Manifest");
    } catch {
      released = false;
    }
    if (released) fail(`a release exists, but Coolify runs tag '${tag}', not a digest: set it back to the live digest`);
    try {
      inspect(refOf(tag), "Manifest");
    } catch {
      return null; // The placeholder tag of a new application: a first release.
    }
  }
  return image(refOf(tag));
}

const at = (revision, name) => JSON.parse(run("git", ["show", `${revision}:${name}`]));
const launchedAt = (revision) => ["origin/main", revision].map((commit) => at(commit, "deploy/runtime.json").launched);

/** A commit this clone does not know, its branch deleted, counts as missing. */
export function contains(tip, revision) {
  try {
    run("git", ["merge-base", "--is-ancestor", revision, tip], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

const psql = (postgres, query) =>
  remote(`docker exec -i ${postgres} sh -c 'psql -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'\n${query}\nSQL`);

/** Whether `revision`'s image boots on the database, and what a recreate would destroy. */
function database(postgres, revision) {
  if (psql(postgres, "select to_regclass('public.__drizzle_migrations') is not null;") !== "t") {
    return { fits: true, accounts: 0, summary: "empty" };
  }
  const [first, latest] = psql(postgres, "select min(created_at), max(created_at) from public.__drizzle_migrations;").split("|");
  const [accounts, rounds, rooms] = psql(
    postgres,
    "select (select count(*) from users), (select count(*) from round_history), (select count(*) from rooms);",
  ).split("|");
  const known = at(revision, "migrations/meta/_journal.json").entries.map((entry) => entry.when);
  return {
    fits: databaseFits(first, known),
    accounts: Number(accounts),
    summary: `${accounts} accounts, ${rounds} rounds, ${rooms} rooms; baseline ${first}, newest migration ${latest}`,
  };
}

const refusedDrop = (revision, state) => dropRefusal({ launched: launchedAt(revision), accounts: state.accounts, accepted: flags["drop-accounts"] });

function dump(postgres) {
  const file = remote(`
mkdir -p /root/murlan-dumps; chmod 700 /root/murlan-dumps; umask 077
f=/root/murlan-dumps/murlan-$(date -u +%Y%m%dT%H%M%SZ).dump
docker exec ${postgres} sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$f"
docker exec -i ${postgres} pg_restore -l < "$f" > /dev/null
echo "$f"`);
  say(`dumped to ${file} on the server`);
}

/** Dump first: until it succeeds, nothing is lost. */
function recreate(postgres, onDrop = () => {}) {
  dump(postgres);
  onDrop();
  remote(
    `docker exec ${postgres} sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE \\"$POSTGRES_DB\\" WITH (FORCE)" -c "CREATE DATABASE \\"$POSTGRES_DB\\""'`,
  );
  say("database recreated");
}

/** Coolify spells a digest as the tag `sha256-<hex>`. */
const setTag = (app, tag) => coolify(`/applications/${app}`, "PATCH", { docker_registry_image_name: IMAGE, docker_registry_image_tag: tag });

async function deploy(app) {
  const deployment = (await coolify(`/deploy?uuid=${app}`, "POST")).deployments?.[0]?.deployment_uuid ?? fail("Coolify started no deployment");
  say(`Coolify deployment ${deployment}`);
  for (let i = 0; i < 90; i++) {
    const { status } = await coolify(`/deployments/${deployment}`);
    if (status === "finished") return;
    if (status !== "queued" && status !== "in_progress") fail(`deployment ${deployment} ended '${status}': see its log in Coolify`);
    await sleep(10_000);
  }
  fail(`deployment ${deployment} did not finish in 15 minutes`);
}

const container = (app) => `$(docker ps -a --format '{{.Names}}' | grep '^${app}' | head -1)`;

async function verify(app, revision, tries = 24) {
  const url = setting("PUBLIC_URL");
  const token =
    lookup("METRICS_TOKEN") ??
    remote(`docker inspect "${container(app)}" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^METRICS_TOKEN=//p'`);
  const get = (route, headers) =>
    fetch(url + route, { headers, signal: AbortSignal.timeout(10_000) })
      .then((res) => res.text())
      .catch((error) => String(error));
  let ready = "";
  let served = "";
  for (let i = 0; i < tries; i++) {
    ready = await get("/health/ready");
    served = await get("/metrics", { authorization: `Bearer ${token}` });
    if (/"db":"connected"/.test(ready) && /"redis":"connected"/.test(ready) && served.includes(`murlan_build_info{commit="${revision}"}`)) {
      say(`${url} is ready and serves ${revision}`);
      return;
    }
    if (i < tries - 1) await sleep(5_000);
  }
  fail(`${url} is not ready on ${revision}: ${ready} ${served.match(/^murlan_build_info.*$/m)?.[0] ?? ""}`);
}

let scratch;
let tree;
/** The released commit's own files, installed: a rollback is not tested with a newer protocol. */
function checkout(revision) {
  if (tree) return tree;
  scratch = mkdtempSync(path.join(tmpdir(), "murlan-release-"));
  tree = path.join(scratch, "tree");
  run("git", ["worktree", "add", "--detach", tree, revision]);
  child("npm", ["ci"], tree);
  return tree;
}

async function game(revision) {
  const runs = JSON.parse(run("gh", ["run", "list", "-R", REPO, "--workflow", "publish-image.yml", "--limit", "300", "--json", "conclusion,displayTitle,headSha"]));
  // By head for a run from before the title named its commit.
  if (!runs.some((r) => r.conclusion === "success" && (r.displayTitle.endsWith(revision) || r.headSha === revision))) warn(`no successful Publish image run for ${revision}`);
  const app = await application();
  const tag = app.docker_registry_image_tag;
  const next = image(`${IMAGE}:${revision}`);
  const live = liveImage(tag);
  say(live ? `live ${live.revision} (tag ${tag})` : "first release: there is no live image to compare with");
  say(`next ${next.revision} (${next.digest})`);
  execFileSync(process.execPath, ["tools/release/guards.mjs", "check"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, CANDIDATE_LABELS: JSON.stringify(next.labels), LIVE_LABELS: live ? JSON.stringify(live.labels) : "" },
  });
  const behind = forwardRefusal({ version: flags.forward ? "latest" : flags.version, live: live?.revision, next: revision, contained: live && contains(revision, live.revision) });
  if (behind) (dry ? warn : fail)(behind);
  if (at("origin/main", "deploy/runtime.json").launched !== true && !flags.prelaunch) {
    if (!dry) fail("not launched: pass --prelaunch for a rehearsal");
    say("not launched: a real release needs --prelaunch");
  }

  let postgres;
  let state = { fits: true };
  if (lookup("MURLAN_SSH")) {
    postgres = await store("murlan-postgres");
    state = database(postgres, revision);
    say(`database ${state.fits ? "fits" : "does NOT fit"} the next image: ${state.summary}`);
    if (!state.fits) {
      const refused = refusedDrop(revision, state);
      const cannot = "the next image cannot boot on this database, made from another baseline";
      if (refused && !dry) fail(`${cannot}. ${refused}`);
      warn(`${cannot}: ${refused ?? "it will be recreated"}`);
    }
  } else {
    warn("MURLAN_SSH is not set: the database is not checked");
  }
  if (dry) return;
  requireVerifySettings();

  const cwd = checkout(revision);
  if (!live) say("nothing to run side by side");
  else if (next.digest === live.digest) say("same image as the live one: nothing to run side by side");
  else if (flags["skip-side-by-side"]) warn("the two versions were not run side by side");
  else {
    try {
      run("docker", ["info"], { stdio: "pipe" });
    } catch {
      fail("Docker is not running, and the side-by-side step needs it (or pass --skip-side-by-side)");
    }
    child(process.execPath, ["tools/release/two-version.ts"], cwd, { LIVE_IMAGE: live.ref, CANDIDATE_IMAGE: `${IMAGE}@${next.digest}` });
  }
  let recreated = false;
  try {
    await setTag(app.uuid, next.digest.replace(":", "-"));
    if (!state.fits) {
      recreate(postgres, () => (recreated = true));
    }
    await deploy(app.uuid);
    await verify(app.uuid, revision);
    child(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "tools/release/match.ts", setting("PUBLIC_URL")], cwd);
  } catch (error) {
    console.error(`release failed: ${error.message} ${error.cause?.message ?? ""}`);
    if (lookup("MURLAN_SSH")) {
      try {
        console.error(remote(`docker logs --tail 80 "${container(app.uuid)}" 2>&1`));
      } catch {
        console.error("(could not read the container's log)");
      }
    }
    const refused = rollbackRefusal({ recreated, live: live.labels, next: next.labels });
    if (refused) fail(`not rolled back, ${refused}. Coolify is set to the new image; before it: ${tag}`);
    await setTag(app.uuid, tag);
    await deploy(app.uuid);
    await verify(app.uuid, live.revision);
    fail(`rolled back to ${tag}`);
  }
  try {
    run("docker", ["buildx", "imagetools", "create", "--tag", `${IMAGE}:live`, `${IMAGE}@${next.digest}`], { stdio: "pipe" });
    say("tagged :live");
  } catch (error) {
    const why = String(error.stderr).trim().split("\n").pop();
    warn(`not tagged :live, which needs a ghcr.io login that may write packages (${why})`);
    if (process.env.GITHUB_ACTIONS) process.exitCode = 1;
  }
  logProblems(app.uuid);
  const done = `released ${revision}; before it: ${live?.revision ?? "nothing"}`;
  say(done);
  // The Actions run's history of releases, which a rollback reads its version from.
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${done}\n`);
}

/** The new container's own complaints: a healthy release can still be logging errors. */
function logProblems(app) {
  if (!lookup("MURLAN_SSH")) return;
  let lines;
  try {
    lines = remote(`docker logs --since 1h "${container(app)}" 2>&1 | grep -iE 'error|warn|fatal|unhandled' | tail -10 || true`);
  } catch (error) {
    return warn(`could not read the server's log: ${error.message}`);
  }
  if (lines) warn(`the server logged, in the last hour:\n${lines}`);
  else say("no errors or warnings in the server's last hour of log");
}

/** What production serves now, asked once. */
async function health() {
  const app = await application();
  if (!app.status?.startsWith("running:healthy")) warn(`Coolify reports the application as ${app.status}`);
  const live = liveImage(app.docker_registry_image_tag);
  if (!live) return warn("nothing has been released yet");
  await verify(app.uuid, live.revision, 1);
  logProblems(app.uuid);
  if (!lookup("MURLAN_SSH")) return;
  const disk = Number(remote("df --output=pcent / | tail -1 | tr -dc 0-9"));
  if (disk >= 80) warn(`the server's disk is ${disk}% full`);
  else say(`server disk ${disk}% full`);
}

async function db() {
  const app = await application();
  const postgres = await store("murlan-postgres");
  const live = liveImage(app.docker_registry_image_tag) ?? fail("nothing has been released yet");
  const state = database(postgres, live.revision);
  say(`database ${state.fits ? "fits" : "does NOT fit"} the live image: ${state.summary}`);
  if (dry) return;
  if (flags["drop-accounts"] === undefined) return dump(postgres);
  requireVerifySettings();
  const refused = refusedDrop(live.revision, state);
  if (refused) fail(refused);
  recreate(postgres);
  await deploy(app.uuid);
  await verify(app.uuid, live.revision);
}

async function redis(revision) {
  const valkey = await store("murlan-valkey");
  if (flags.restart && !dry) {
    await coolify(`/databases/${valkey}/restart`, "POST");
    say("Valkey restart asked");
    await sleep(20_000);
  }
  const policy = remote(
    `docker exec ${valkey} sh -c 'valkey-cli \${REDIS_PASSWORD:+--no-auth-warning -a "$REDIS_PASSWORD"} config get maxmemory-policy'`,
  )
    .split("\n")
    .pop();
  const wanted = at(revision, "deploy/runtime.json").keyValue.maxmemoryPolicy;
  if (policy !== wanted) fail(`Valkey maxmemory-policy is '${policy}', not '${wanted}'`);
  say(`Valkey answers, ${policy}`);
}

function site(revision) {
  if (dry) return say(`site: would rebuild from ${revision} and push ${SITE_REPO}`);
  const cwd = checkout(revision);
  const out = path.join(mkdtempSync(path.join(tmpdir(), "murlan-site-")), "site");
  run("gh", ["repo", "clone", SITE_REPO, out]);
  child("npx", ["playwright", "install", "chromium"], cwd);
  child("npm", ["run", "store:site", "--", out], cwd);
  if (!run("git", ["-C", out, "status", "--porcelain"])) return say("site: unchanged");
  run("git", ["-C", out, "add", "-A"]);
  run("git", ["-C", out, "commit", "-m", `Site from ${revision}`]);
  run("git", ["-C", out, "push"]);
  say("site pushed");
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      branch: { type: "string", default: "main" },
      version: { type: "string", default: "latest" },
      forward: { type: "boolean" },
      "dry-run": { type: "boolean" },
      prelaunch: { type: "boolean" },
      "drop-accounts": { type: "string" },
      "skip-side-by-side": { type: "boolean" },
      restart: { type: "boolean" },
    },
  });
  const target = targetOf(positionals[0]) ?? fail(`usage: npm run release -- <${TARGETS.join("|")}|backend|website> [flags]`);
  flags = values;
  if (!isReleaseBranch(flags.branch)) fail(`only main and release/<name> are released, not '${flags.branch}'`);
  dry = Boolean(flags["dry-run"]) || target === "status";
  const file = path.join(homedir(), ".murlan-deploy.env");
  if (existsSync(file)) {
    saved = Object.fromEntries([...readFileSync(file, "utf8").matchAll(/^[ \t]*(\w+)[ \t]*=[ \t]*["']?([^"'\r\n]*)/gm)].map((m) => [m[1], m[2].trim()]));
  }

  // Every branch: the live commit may be another release branch's.
  run("git", ["fetch", "--quiet", "origin"]);
  const branch = `origin/${flags.branch}`;
  // main's newest published image, not its tip, whose CI may still be running. A release branch's is
  // its tip or nothing: the commit before it is the release without the hotfix.
  const latest = () => (flags.branch === "main" ? image(`${IMAGE}:latest`).revision : branch);
  const version = flags.version === "latest" ? latest() : flags.version;
  const revision = run("git", ["rev-parse", "--verify", `${version}^{commit}`]);
  if (!contains(branch, revision)) fail(`${revision} is not on ${flags.branch}`);
  if (run("git", ["diff", "--name-only", "origin/main", "--", "tools/release", "deploy"])) {
    warn("tools/release or deploy/ differ from origin/main: the guards are this checkout's");
  }

  if (target === "status") await health();
  if (target === "game" || target === "all" || target === "status") await game(revision);
  if (target === "db") await db();
  if (target === "redis" || target === "all" || (target === "status" && lookup("MURLAN_SSH"))) await redis(revision);
  if (target === "site" || target === "all") site(revision);
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exitCode = 1;
  } finally {
    if (warnings.length > 0) console.log(`\n${warnings.length} warning(s):\n${warnings.map((w) => `! ${w}`).join("\n")}`);
    else if (!process.exitCode) console.log("\nno warnings");
    if (tree) {
      try {
        run("git", ["worktree", "remove", "--force", tree]);
      } catch {
        console.error(`remove the checkout by hand: ${tree}`);
      }
    }
  }
}
