/**
 * The device gallery: one picture of every screen and every capture state, on one device.
 *
 *   node tools/ci/gallery.mjs flow <device>                        the Maestro flow that takes them, to stdout
 *   node tools/ci/gallery.mjs collect <device> <maestro-dir> <out>  copies them out; exit 1 naming any not reached
 *
 * Written from `app/` and lib/captureStates.ts on each run, so a new screen or state is in it. The flow goes to
 * `.maestro/_gallery.yaml`, beside the flows it runs. `node scripts/gallery.mjs` fetches what a run took.
 */
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { standaloneScreens } from "../../scripts/dev/bundleRoutes.mjs";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { ALL_CAPTURE_STATES } from "../../lib/captureStates.ts";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../app");

/**
 * What is photographed, in order, and the testID on screen once its link has opened it. A screen that needs an
 * account is left out: neither device build has a server, so each would be the sign-in again.
 */
export const galleryShots = () => [
  ...standaloneScreens(APP)
    .filter((s) => !s.account)
    .map((s) => ({ name: s.name, link: `murlan://capture?screen=${s.path}`, id: `at-${s.path}` })),
  { name: "not-found", link: "murlan://capture?screen=/no-such-page", id: "at-/no-such-page" },
  ...ALL_CAPTURE_STATES.map(({ id }) => ({ name: id, link: `murlan://capture?state=${id}`, id: `capture-${id}` })),
];

/** A shot not reached is photographed as `missed-…` and the flow goes on, so one broken screen costs one picture. */
export function galleryFlow(device, shots = galleryShots()) {
  const steps = shots.flatMap(({ name, link, id }, i) => [
    { openLink: link },
    ...(i === 0 ? [{ runFlow: { when: { platform: "iOS" }, file: device.startsWith("ios-pad") ? "_first-link-pad.yaml" : "_first-link.yaml" } }] : []),
    { extendedWaitUntil: { visible: { id }, timeout: 20000, optional: true } },
    { waitForAnimationToEnd: { timeout: 3000 } },
    { runFlow: { when: { visible: { id } }, commands: [{ takeScreenshot: `${device}-${name}` }, { evalScript: `\${output.shot = '${name}'}` }] } },
    { runFlow: { when: { true: `\${output.shot != '${name}'}` }, commands: [{ takeScreenshot: `missed-${device}-${name}` }] } },
  ]);
  const launch = { clearState: true, arguments: { AppleLanguages: "(it-IT)", AppleLocale: "it_IT" } };
  return `${stringify({ appId: "${MAESTRO_APP_ID}" })}---\n${stringify([{ launchApp: launch }, { runFlow: "_launch.yaml" }, ...steps], { lineWidth: 0 })}`;
}

/** Copies the device's pictures out of Maestro's folder and returns the names of those it never took. */
export function collect(device, from, out, shots = galleryShots()) {
  const taken = new Map(
    readdirSync(from, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith(".png"))
      .map((f) => [f.name, path.join(f.parentPath, f.name)])
  );
  mkdirSync(out, { recursive: true });
  return shots
    .map((s) => s.name)
    .filter((name) => {
      const file = [`${device}-${name}.png`, `missed-${device}-${name}.png`].find((f) => taken.has(f));
      if (file) copyFileSync(taken.get(file), path.join(out, file));
      return !file || file.startsWith("missed-");
    });
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [command, device, from, out] = process.argv.slice(2);
  if (command === "flow" && device) process.stdout.write(galleryFlow(device));
  else if (command === "collect" && out) {
    const missed = collect(device, from, out);
    if (missed.length > 0) {
      console.log(`::error::${device} never reached: ${missed.join(", ")}`);
      process.exitCode = 1;
    }
  } else {
    console.error("usage: gallery.mjs flow <device> | collect <device> <maestro-dir> <out>");
    process.exitCode = 2;
  }
}
