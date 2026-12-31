// tests/tooling/appVersions.test.ts — the store build counters stay out of app.json, and
// the store profiles carry the server's address and no test-only flag.
//
// eas.json sets `appVersionSource: "remote"`, under which Expo ignores
// `ios.buildNumber` and `android.versionCode` in app config entirely. A value
// added there is therefore never read, never incremented, and drifts from the
// counter the stores enforce — while reading, to anyone opening the file, as
// the authority. `eas build:version:sync` writes exactly that state, so the
// mistake is one command away. docs/operations/DEPLOY-RUNBOOK.md § Store build numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { GAME_URL } from "../../scripts/store/siteHome.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function config(name: string): Record<string, any> {
  return JSON.parse(readFileSync(path.join(repoRoot, name), "utf8"));
}

/** The two paths Expo reads a build counter from, if they are set at all. */
function localCounters(appJson: Record<string, any>): string[] {
  const expo = appJson.expo ?? {};
  return [
    ["ios.buildNumber", expo.ios?.buildNumber],
    ["android.versionCode", expo.android?.versionCode],
  ]
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key} = ${JSON.stringify(value)}`);
}

test("eas.json still sources the build version remotely", () => {
  const eas = config("eas.json");
  assert.equal(
    eas.cli?.appVersionSource,
    "remote",
    "the rule the rest of this file pins comes from remote sourcing; if this moved to " +
      "`local`, app.json becomes the authority and § Store build numbers is now wrong"
  );
  assert.equal(
    eas.build?.production?.autoIncrement,
    true,
    "with nothing incrementing the remote counter, a submission ships the same build number " +
      "twice and the store rejects the second"
  );
});

test("app.json carries no build counter", () => {
  assert.deepEqual(
    localCounters(config("app.json")),
    [],
    "EAS ignores these under `appVersionSource: \"remote\"`. Delete them and read the " +
      "counter with `eas build:version:sync`, reverting the file after"
  );
});

const STORE_PROFILES = ["preview", "production"];

/** Test-only flags a store profile would bake into the bundle; diagnostics also adds cleartext and a microphone prompt. */
function testOnlyFlags(easJson: Record<string, any>): string[] {
  return STORE_PROFILES.flatMap((name) => {
    const profile = easJson.build?.[name];
    assert.ok(profile, `eas.json has no \`${name}\` build profile`);
    return Object.keys(profile.env ?? {})
      .filter((key) => key === "EXPO_PUBLIC_DIAGNOSTICS" || key.startsWith("EXPO_PUBLIC_E2E_"))
      .map((key) => `${name}.env.${key}`);
  });
}

test("no store profile sets a diagnostics or e2e flag", () => {
  assert.deepEqual(testOnlyFlags(config("eas.json")), []);
});

test("every store build talks to the server the website sends players to", () => {
  const { build } = config("eas.json");
  assert.deepEqual(STORE_PROFILES.map((name) => build[name].env?.EXPO_PUBLIC_DOMAIN), STORE_PROFILES.map(() => new URL(GAME_URL).host));
});

test("a flag planted in a store profile is what that check reports", () => {
  const planted = config("eas.json");
  planted.build.production.env = { EXPO_PUBLIC_DIAGNOSTICS: "1", EXPO_PUBLIC_DOMAIN: "x" };
  planted.build.preview.env = { EXPO_PUBLIC_E2E_FAST: "1" };
  assert.deepEqual(testOnlyFlags(planted), ["preview.env.EXPO_PUBLIC_E2E_FAST", "production.env.EXPO_PUBLIC_DIAGNOSTICS"]);
});

// The floor: without this, the test above passes just as happily against a
// typo'd path that inspects nothing at all.
test("a build counter in app.json is what that check reports", () => {
  const planted = config("app.json");
  planted.expo.ios.buildNumber = "7";
  planted.expo.android.versionCode = 7;
  assert.deepEqual(localCounters(planted), [
    'ios.buildNumber = "7"',
    "android.versionCode = 7",
  ]);
});

// Bundled libraries link these protected APIs (audio: microphone, expo-file-system: photos,
// reanimated: motion). App Store Connect rejects an upload without the text (error 90683).
test("app.json explains every protected API the bundled libraries link", () => {
  const { infoPlist } = config("app.json").expo.ios;
  for (const key of ["NSMicrophoneUsageDescription", "NSPhotoLibraryUsageDescription", "NSMotionUsageDescription"]) assert.ok(infoPlist[key], key);
});
