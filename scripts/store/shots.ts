/**
 * Every App Store picture, from the app a player installs: `npm run store:shots`.
 *
 *   npm run store:shots -- [--lang it] [--size large] [--shot 1-table] [--app <MurlanRoyale.app>]
 *
 * Builds the player's Release app for the simulator, starts the real server on a throwaway schema, and
 * walks the screens on simulators of its own, so nobody's running simulator is touched. Needs macOS
 * with Xcode, Maestro on PATH (or MAESTRO=<its binary>), and DATABASE_URL and REDIS_URL; without
 * those two it starts the Docker stack of scripts/dev-stack.mjs.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { PNG } from "pngjs";
import { encodeStoredSettings } from "../../lib/settingsEnvelope.ts";
import { ACTIVE_ROOM_KEY, AUTH_USER_KEY, OFFLINE_SAVE_KEY, SETTINGS_KEY, TUTORIAL_PROGRESS_KEY, TUTORIAL_SEEN_KEY } from "../../lib/storageKeys.ts";
import { onPad, PICTURES } from "./designs.ts";
import { framed, type Size, type Words } from "./frame.ts";
import { BOMB, FRIENDS_TABLE, TABLE, type Scene } from "./scenes.ts";
import { writeAsyncStorage, writeCookie } from "./simStorage.ts";
import { APP_PORT, offlineSaveOf, openTable, type StoreTable } from "./table.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHOTS_DIR = path.join(ROOT, "docs/app-store/screenshots");
const BUNDLE = "com.metasito.murlan";
const DAY_MS = 86_400_000;
const RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-27-2";
const FLOW_TIMEOUT_MS = 480_000;

type SizeName = "large" | "medium" | "pad";
/** The display classes App Store Connect asks an app for iPhone and iPad for. */
const SIZES: Record<SizeName, Size & { device: string; folder: "iphone" | "ipad" }> = {
  large: { w: 2868, h: 1320, device: "iPhone-18-Pro-Max", folder: "iphone" },
  medium: { w: 2622, h: 1206, device: "iPhone-18-Pro", folder: "iphone" },
  pad: { w: 2752, h: 2064, device: "iPad-Pro-13-inch-M5-12GB", folder: "ipad" },
};

const LANGS: Record<string, { apple: string; region: string; sizes: readonly SizeName[] }> = {
  "en-US": { apple: "en-US", region: "en_US", sizes: ["large", "medium", "pad"] },
  it: { apple: "it-IT", region: "it_IT", sizes: ["large", "medium", "pad"] },
  // App Store Connect has no Albanian: this set is the public site's.
  sq: { apple: "sq-AL", region: "sq_AL", sizes: ["large"] },
};

type Step = string | Record<string, unknown>;
interface Shot {
  id: string;
  signedIn?: true;
  stored: () => Record<string, string>;
  steps: (cue: (what: string) => Step) => Step[];
}

const seen = { [TUTORIAL_SEEN_KEY]: "1" };
const id = (testID: string) => ({ id: testID });
const tap = (testID: string): Step => ({ tapOn: { ...id(testID), retryTapIfNoChange: true } });
const until = (testID: string): Step => ({ extendedWaitUntil: { visible: id(testID), timeout: 30_000 } });
/** The next card of the fan covers all of a card but its left edge. */
const raise = (cards: readonly string[]): Step[] => cards.map((card) => ({ tapOn: { ...id(`hand-card-${card}`), point: "12%,25%" } }));
const still: Step = { waitForAnimationToEnd: { timeout: 4_000 } };

const offlineTable = (name: string, scene: Scene): Shot => ({
  id: name,
  stored: () => ({ ...seen, [OFFLINE_SAVE_KEY]: offlineSaveOf(scene) }),
  steps: () => [until("home-hero"), still, tap("home-hero"), until("game-table"), still, ...raise(scene.raised), still],
});

/** What the tutorial's straight step asks for. */
const TUTORIAL_STRAIGHT = ["5_clubs", "6_diamonds", "7_clubs", "8_diamonds", "9_spades"];

const SHOTS: readonly Shot[] = [
  offlineTable("1-table", TABLE),
  offlineTable("2-bots", BOMB),
  {
    id: "3-friends",
    signedIn: true,
    stored: () => seen,
    steps: (cue) => [until("home-hero"), still, tap("home-hero"), until("game-table"), still, cue("deal"), still, ...raise(FRIENDS_TABLE.raised), still, cue("say")],
  },
  { id: "4-formats", stored: () => seen, steps: () => [until("home-hero"), still, tap("home-hero"), until("room-options"), still] },
  { id: "5-tutorial", stored: () => ({ [TUTORIAL_PROGRESS_KEY]: "straight" }), steps: () => [until("tutorial-marks"), still, ...raise(TUTORIAL_STRAIGHT), still] },
  { id: "6-ranking", signedIn: true, stored: () => seen, steps: () => [until("home-ranking"), still, tap("home-ranking"), until("ladder-podium"), still] },
];

function run(cmd: string, args: string[], opts: { env?: NodeJS.ProcessEnv; cwd?: string } = {}): string {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opts });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(" ")} failed:\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
  return r.stdout.trim();
}
const simctl = (...args: string[]) => run("xcrun", ["simctl", ...args]);

function buildApp(): string {
  const env = { ...process.env, EXPO_PUBLIC_DOMAIN: `http://127.0.0.1:${APP_PORT}`, EXPO_PUBLIC_E2E_FAST: "" };
  const derived = path.join(ROOT, "ios/build/store");
  console.log("building the player's app for the simulator (several minutes the first time)");
  run("npx", ["expo", "prebuild", "--platform", "ios", "--no-install"], { env });
  run("pod", ["install"], { env, cwd: path.join(ROOT, "ios") });
  run("xcodebuild", ["-workspace", "ios/MurlanRoyale.xcworkspace", "-scheme", "MurlanRoyale", "-configuration", "Release", "-sdk", "iphonesimulator",
    "-derivedDataPath", derived, "ONLY_ACTIVE_ARCH=YES", "ARCHS=arm64", "CODE_SIGNING_ALLOWED=NO", "-quiet", "build"], { env });
  return path.join(derived, "Build/Products/Release-iphonesimulator/MurlanRoyale.app");
}

/** iOS sometimes paints the camera's black pill into a capture; no colour of the app's is pure black there. */
function showsIsland(file: string): boolean {
  const { width, height, data } = PNG.sync.read(readFileSync(file));
  const [across, middle] = [Math.round(width * 0.037), height >> 1];
  return [across, width - across].some((x) => data.readUIntBE((middle * width + x) * 4, 3) === 0);
}

/** A simulator of this script's own, found by name or made. */
function simulator(size: SizeName, app: string): string {
  const name = `Murlan store ${size}`;
  const { devices } = JSON.parse(simctl("list", "devices", "-j")) as { devices: Record<string, { name: string; udid: string; state: string }[]> };
  const found = Object.values(devices).flat().find((d) => d.name === name);
  const udid = found?.udid ?? simctl("create", name, `com.apple.CoreSimulator.SimDeviceType.${SIZES[size].device}`, RUNTIME);
  if (found?.state !== "Booted") simctl("boot", udid);
  simctl("bootstatus", udid);
  simctl("install", udid, app);
  return udid;
}

function databaseEnv(): void {
  if (process.env.DATABASE_URL && process.env.REDIS_URL) return;
  run(process.execPath, ["scripts/dev-stack.mjs", "up"]);
  for (const line of run(process.execPath, ["scripts/dev-stack.mjs", "env"]).split("\n")) {
    const [, key, value] = /^(?:export )?(DATABASE_URL|REDIS_URL)=["']?([^"'\s]+)/.exec(line) ?? [];
    if (key) process.env[key] = value;
  }
}

async function walk(table: StoreTable, udid: string, lang: string, size: SizeName, shots: readonly Shot[], work: string): Promise<void> {
  const { apple, region } = LANGS[lang];

  const cues: Record<string, (shot: Shot) => Promise<void>> = {
    async open(shot) {
      spawnSync("xcrun", ["simctl", "terminate", udid, BUNDLE]);
      const container = simctl("get_app_container", udid, BUNDLE, "data");
      const { name, value } = table.session();
      const entries: Record<string, string> = { [SETTINGS_KEY]: encodeStoredSettings({ soundVolume: 0, musicVolume: 0, offlineClock: "off" }), ...shot.stored() };
      if (shot.signedIn) entries[AUTH_USER_KEY] = JSON.stringify(table.viewer);
      if (shot.id === "3-friends") entries[ACTIVE_ROOM_KEY] = await table.seat();
      else if (shot.signedIn) await table.leave();
      writeAsyncStorage(container, BUNDLE, entries);
      writeCookie(container, BUNDLE, shot.signedIn ? { domain: "127.0.0.1", name, value, expiresAt: Date.now() + DAY_MS } : null);
      simctl("launch", udid, BUNDLE, "-AppleLanguages", `(${apple})`, "-AppleLocale", region);
    },
    deal: () => table.deal(),
    say: () => table.say(),
    async shoot(shot) {
      const file = path.join(work, `${lang}-${size}-${shot.id}.png`);
      for (let tries = 0; ; tries++) {
        simctl("io", udid, "screenshot", file);
        if (SIZES[size].folder === "ipad" || !showsIsland(file)) return;
        if (tries === 8) throw new Error(`${shot.id}: the Dynamic Island stays in the picture`);
        await delay(400);
      }
    },
  };
  let failure: unknown;
  const cueServer = http.createServer((req, res) => {
    const [, what, shotId] = (req.url ?? "").split("/");
    const shot = shots.find((s) => s.id === shotId)!;
    cues[what](shot).then(
      () => res.end("ok"),
      (err: unknown) => {
        failure ??= err;
        res.writeHead(500).end(String(err));
      }
    );
  });
  await new Promise<void>((resolve) => cueServer.listen(0, "127.0.0.1", resolve));
  const { port } = cueServer.address() as AddressInfo;

  writeFileSync(path.join(work, "cue.js"), "const r = http.get(CUE); if (!r.ok) throw new Error(CUE + ': ' + r.body);\n");
  // Taps land only once the device lies down: .maestro/_launch.yaml says why.
  const lieDown: Step = { setOrientation: "LANDSCAPE_LEFT" };
  const flow = shots.flatMap((shot) => {
    const cue = (what: string): Step => ({ runScript: { file: "cue.js", env: { CUE: `http://127.0.0.1:${port}/${what}/${shot.id}` } } });
    return [cue("open"), lieDown, ...shot.steps(cue), cue("shoot")];
  });
  const file = path.join(work, `${lang}-${size}.yaml`);
  writeFileSync(file, `appId: ${BUNDLE}\n---\n${flow.map((step) => `- ${JSON.stringify(step)}`).join("\n")}\n`);

  try {
    const child = spawn(process.env.MAESTRO ?? "maestro", ["--device", udid, "test", "--debug-output", path.join(work, `${lang}-${size}-maestro`), file], {
      cwd: work,
      env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: FLOW_TIMEOUT_MS,
    });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (said += chunk));
    const code = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));
    if (code !== 0) throw new Error(`the walk of ${lang} ${size} stopped (${work}):\n${said.slice(-2500)}`, { cause: failure });
  } finally {
    cueServer.close();
    spawnSync("xcrun", ["simctl", "terminate", udid, BUNDLE]);
  }
}

const { values: flags } = parseArgs({
  options: { lang: { type: "string" }, size: { type: "string" }, shot: { type: "string" }, app: { type: "string" } },
});
const wanted = <T extends string>(name: string, all: readonly T[], asked: string | undefined): readonly T[] => {
  if (asked === undefined) return all;
  const found = all.filter((one) => one === asked);
  if (found.length === 0) throw new Error(`no such ${name}: ${asked} (${all.join(", ")})`);
  return found;
};
const langs = wanted("language", Object.keys(LANGS), flags.lang);
const sizes = wanted("size", Object.keys(SIZES) as SizeName[], flags.size);
const shotIds = wanted("shot", SHOTS.map((s) => s.id), flags.shot);
const shots = SHOTS.filter((s) => shotIds.includes(s.id));
const captions = JSON.parse(readFileSync(path.join(SHOTS_DIR, "captions.json"), "utf8")) as Record<string, Record<string, Words>>;

const app = flags.app ?? buildApp();
if (!existsSync(app)) throw new Error(`no app at ${app}`);
databaseEnv();

const work = mkdtempSync(path.join(tmpdir(), "murlan-store-"));
const browser = await chromium.launch();
const table = await openTable();
try {
  for (const size of sizes) {
    const udid = simulator(size, app);
    for (const lang of langs.filter((l) => LANGS[l].sizes.includes(size))) {
      await walk(table, udid, lang, size, shots, work);
      const dir = path.join(SHOTS_DIR, lang, SIZES[size].folder);
      mkdirSync(dir, { recursive: true });
      await Promise.all(shots.map((shot) =>
        framed(browser, ROOT, SIZES[size].folder === "ipad" ? onPad(PICTURES[shot.id]) : PICTURES[shot.id], captions[shot.id][lang], SIZES[size], path.join(dir, `${size}-${shot.id}.jpg`), path.join(work, `${lang}-${size}-${shot.id}.png`))
      ));
      console.log(`${lang} ${size}: done`);
    }
    simctl("shutdown", udid);
  }
} finally {
  await table.close();
  await browser.close();
}

console.log(`the pictures are in ${path.relative(ROOT, SHOTS_DIR)}/<language>; the bare screens in ${work}`);
