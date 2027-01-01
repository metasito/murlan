#!/usr/bin/env node
/**
 * `npm run ios:control -- <command>`: see and touch the iPhone on this PC's cable, whatever app is open.
 *
 *   setup                       install the tool and put Apple's developer image on the phone; again after the phone restarts
 *   screenshot <file.png>       the screen, turned the way it is held
 *   tap <x> <y>                 x and y from 0 to 1 across that screenshot, from its top left
 *   swipe <x1> <y1> <x2> <y2> [seconds]
 *   open [bundle id]            Murlan unless told otherwise; an app already running is not restarted
 *   logs [seconds] [process]    Murlan's log lines for that long, 10 seconds unless told otherwise
 *
 * Set up and limits: docs/agents/device-runs.md § Driving the iPhone from Windows. It opens no port.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ask, connectedIphones, iosHome, printable } from "./ios-device.mjs";
import { isInvokedDirectly } from "./lib/entry.mjs";
import { gpuFolder, installReader, mountImage, readerOf, reasonOf } from "./lib/iosGpu.mjs";
import { spawnBin } from "./lib/proc.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMMAND_MS = 60_000;
const LOG_SECONDS_MAX = 600;
const LOG_CHARS_MAX = 200_000;
const CORE = ["developer", "core-device"];

/** The tool takes a point of the panel held upright; ours is of the screen as it is held. */
export function toPanel([x, y], orientation) {
  switch (orientation) {
    case "rot90": return [y, 1 - x];
    case "rot180": return [1 - x, 1 - y];
    case "rot270": return [1 - y, x];
    default: return [x, y];
  }
}

/** The quarter turn, in Pillow's words, that sets a picture of the sideways panel upright. Null where it already is. */
export function turnFor(png, orientation) {
  const sideways = png.readUInt32BE(16) < png.readUInt32BE(20);
  return sideways ? ({ rot90: "ROTATE_270", rot270: "ROTATE_90" }[orientation] ?? null) : null;
}

/** How the lit display is turned, from `get-display-info`. */
export function orientationOf(json) {
  const own = (JSON.parse(json).displays ?? []).filter((d) => !d.external);
  const lit = own.find((d) => d.active) ?? own.find((d) => d.primary) ?? own[0];
  if (!lit) throw new Error("the iPhone did not say how its screen is turned");
  return lit.currentOrientation ?? "rot0";
}

/**
 * What was asked for, checked before anything reaches the phone.
 * @param {string[]} words
 * @param {{ name: string, ios: { bundleIdentifier: string } }} expo
 * @returns {any}
 */
export function parseCommand([name, ...args], expo) {
  const number = (text, least, most, what) => {
    const n = text?.trim() ? Number(text) : NaN;
    if (!(n >= least && n <= most)) throw new Error(`${what} must be a number from ${least} to ${most}, not ${text ?? "left out"}`);
    return n;
  };
  const words = (least, most) => {
    if (args.length < least || args.length > most) throw new Error(`wrong number of words after ${name}`);
  };
  const point = (at) => [number(args[at], 0, 1, "x"), number(args[at + 1], 0, 1, "y")];
  switch (name) {
    case "setup": words(0, 0); return { name };
    case "screenshot": words(1, 1); return { name, file: path.resolve(args[0]) };
    case "tap": words(2, 2); return { name, points: [point(0)] };
    case "swipe": words(4, 5); return { name, points: [point(0), point(2)], seconds: number(args[4] ?? "0.3", 0.05, 10, "seconds") };
    case "open": {
      words(0, 1);
      const bundle = args[0] ?? expo.ios.bundleIdentifier;
      if (!/^\w[\w.-]*$/.test(bundle)) throw new Error(`${bundle} is not a bundle id`);
      return { name, bundle };
    }
    case "logs": words(0, 2); return { name, seconds: number(args[0] ?? "10", 1, LOG_SECONDS_MAX, "seconds"), process: args[1] ?? expo.name.replace(/\W/g, "") };
    default: throw new Error("say one of: setup, screenshot, tap, swipe, open, logs");
  }
}

/** The tool's own words for a touch. */
export function touchArgs({ name, points, seconds }, orientation) {
  const at = points.flatMap((p) => toPanel(p, orientation)).map((n) => n.toFixed(5));
  return [...CORE, "hid", ...(name === "tap" ? ["tap", ...at] : ["drag", "--duration", String(seconds), ...at])];
}

async function phone() {
  let found;
  try {
    found = await connectedIphones();
  } catch {
    throw new Error("the Apple Devices app is not answering: open it");
  }
  if (!found[0]) throw new Error("no iPhone is connected: plug it in by USB and unlock it");
  return found[0].udid;
}

/** The tool's own message may name the phone, so it is kept in a file and never printed. */
function explain(home, { stderr, timedOut }) {
  const log = path.join(home, "control.log");
  appendFileSync(log, `${new Date().toISOString()}\n${stderr}\n`);
  return new Error(`${timedOut ? "the iPhone did not answer in time" : reasonOf(stderr)}. If it restarted since \`setup\`, run \`setup\` again. Full message: ${log}`);
}

async function main() {
  const command = parseCommand(process.argv.slice(2), JSON.parse(readFileSync(path.join(ROOT, "app.json"), "utf8")).expo);
  if (process.platform !== "win32") throw new Error("Windows only: the pinned tool is the Windows x64 build");
  const home = iosHome();
  mkdirSync(home, { recursive: true });
  const udid = await phone();
  if (command.name === "setup") {
    const why = await installReader(home, ask, "control the iPhone");
    if (why) throw new Error(why);
  }
  const reader = readerOf(home, udid);
  if (!reader) throw new Error("its tool is not installed: run `npm run ios:control -- setup` once in a terminal");
  const { python, tool, env } = reader;
  const run = async (args) => {
    const r = await spawnBin(python, [...tool, ...args], { env, timeoutMs: COMMAND_MS });
    if (r.status !== 0) throw explain(home, r);
    return r.stdout;
  };
  const orientation = async () => orientationOf(await run([...CORE, "get-display-info"]));

  switch (command.name) {
    case "setup": {
      const mounted = await mountImage(python, tool, env, gpuFolder(home));
      if (mounted.status !== 0) throw explain(home, mounted);
      await orientation();
      return "The iPhone answers.";
    }
    case "screenshot": {
      await run([...CORE, "screen-capture", "screenshot", command.file]);
      const turn = turnFor(readFileSync(command.file), await orientation());
      if (turn) {
        const code = "import sys; from PIL import Image; i = Image.open(sys.argv[1]); i.transpose(Image.Transpose[sys.argv[2]]).save(sys.argv[1])";
        const r = await spawnBin(python, ["-I", "-c", code, command.file, turn], { env, timeoutMs: COMMAND_MS });
        if (r.status !== 0) throw explain(home, r);
      }
      return command.file;
    }
    case "tap":
    case "swipe":
      await run(touchArgs(command, await orientation()));
      return "Sent.";
    case "open":
      await run([...CORE, "launch-application", "--no-kill-existing", command.bundle]);
      return `Opened ${command.bundle}.`;
    case "logs": {
      const r = await spawnBin(python, [...tool, "syslog", "live", "--process-name", command.process], { env, timeoutMs: command.seconds * 1000 });
      if (!r.timedOut) throw explain(home, r);
      return printable(r.stdout, LOG_CHARS_MAX).trimEnd() || `${command.process} logged nothing in ${command.seconds} seconds.`;
    }
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    console.log(await main());
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exitCode = 1;
  }
}
