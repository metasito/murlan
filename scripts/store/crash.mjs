#!/usr/bin/env node
/**
 * Turns the addresses in an iPhone or Android crash into files and lines.
 *
 *   npm run crash -- keep <folder | EAS build id>   keeps a build's source map, under the id its crashes name
 *   npm run crash -- read <id>                      a crash's stack on stdin; `id` is in its version: "1.0.0 (id)"
 *
 * The maps stay in ~/.murlan-sourcemaps on this computer. They are never uploaded: the repository is
 * public, and so is anything its workflows attach. How to use it: docs/operations/OPERATIONS.md § App crashes.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAPS = path.join(homedir(), ".murlan-sourcemaps");
const die = (/** @type {string} */ why) => {
  console.error(`crash: ${why}`);
  process.exit(1);
};
const json = (/** @type {string[]} */ ...file) => JSON.parse(readFileSync(path.join(...file), "utf8"));

/**
 * Each bundle's id and source map, in what `eas update --emit-metadata` or a store build left in `dir`.
 * @param {string} dir
 * @returns {{ id: string, map: string }[]}
 */
function mapsIn(dir) {
  if (existsSync(path.join(dir, "eas-update-metadata.json"))) {
    const { fileMetadata } = json(dir, "metadata.json");
    return json(dir, "eas-update-metadata.json").updates.map((/** @type {{ id: string, platform: string }} */ u) => ({
      id: u.id,
      map: path.join(dir, `${fileMetadata[u.platform].bundle}.map`),
    }));
  }
  const ids = [...new Set(globSync("**/app.manifest", { cwd: dir }).map((file) => json(dir, file).id))];
  const maps = globSync("**/{main.jsbundle,index.android.bundle}.map", { cwd: dir });
  if (ids.length !== 1 || maps.length !== 1) die(`${dir} holds ${ids.length} app ids and ${maps.length} source maps, not one of each`);
  return [{ id: ids[0], map: path.join(dir, maps[0]) }];
}

/** @param {string} build @param {string} dir */
async function download(build, dir) {
  const view = execFileSync("npx", ["--yes", "eas-cli@latest", "build:view", build, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  const url = JSON.parse(view).artifacts?.buildArtifactsUrl;
  if (!url) die(`build ${build} kept no source map: it is not finished, or older than this command`);
  const res = await fetch(url);
  if (!res.ok) die(`downloading the source map: ${res.status}`);
  const archive = path.join(dir, "artifacts.tar.gz");
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
  execFileSync("tar", ["-xf", archive, "-C", dir]);
}

/** @param {string} from */
async function keep(from) {
  const scratch = mkdtempSync(path.join(tmpdir(), "crash-"));
  try {
    if (!existsSync(from)) await download(from, scratch);
    const found = mapsIn(existsSync(from) ? from : scratch);
    if (found.length === 0) die(`${from} holds no update`);
    mkdirSync(MAPS, { recursive: true, mode: 0o700 });
    for (const { id, map } of found) {
      copyFileSync(map, path.join(MAPS, `${id}.map`));
      console.log(`Kept the source map of ${id.slice(0, 8)} in ${MAPS}`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** @param {string} id */
function read(id) {
  const kept = existsSync(MAPS) ? readdirSync(MAPS).filter((file) => file.endsWith(".map")) : [];
  const [map, another] = kept.filter((file) => file.startsWith(id.toLowerCase()));
  if (!map) die(`no source map of ${id} on this computer. Kept: ${kept.map((file) => file.slice(0, 8)).join(", ") || "none"}`);
  if (another) die(`${id} names more than one build: give more of it`);
  if (process.stdin.isTTY) console.error("Paste the stack, then press Enter and Ctrl-D.");
  const metro = fileURLToPath(import.meta.resolve("metro-symbolicate"));
  execFileSync(process.execPath, [metro, path.join(MAPS, map)], { input: readFileSync(0), stdio: ["pipe", "inherit", "inherit"] });
}

const [command, what] = process.argv.slice(2);
if (command === "keep" && what) await keep(what);
else if (command === "read" && what) read(what);
else die("usage: npm run crash -- keep <folder | EAS build id>, or: npm run crash -- read <id> < stack.txt");
