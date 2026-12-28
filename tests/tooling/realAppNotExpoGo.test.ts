// tests/tooling/realAppNotExpoGo.test.ts — Expo Go cannot host a UI suite, and the
// evidence took four sessions to find. Its dev-menu window sits above the app's
// own and takes the touch: run 33397453801's simulator log has the tap on
// "Salta il tutorial" dispatched `to window: <EXDevMenuWindow>`, which then
// resigns key — the tap is spent dismissing an invisible window and the app
// never sees it. A `back` **key** works on the same screen, because keys go to
// the app rather than through window hit-testing (#627).
//
// Across every Android and iOS run this repo has recorded, the only taps that
// ever landed were on Expo Go's own native dialogs. So "the flow passed" under
// Expo Go was never a claim about the app.
//
// What this pins is that both device jobs install and drive a build of *this
// app*, which carries its own bundle.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { allSteps, loadAction, loadWorkflow } from "../helpers/workflow.ts";
import { emulatorStep } from "../helpers/androidAction.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

/**
 * The file with its whole-line comments removed: commenting out the build, or
 * the `maestro` line, is the ordinary way somebody bisects a red device job, and
 * against the raw text every claim in this file would go on passing while the
 * job drove nothing.
 */
const code = (rel: string) => read(rel).replace(/^[ \t]*#.*$/gm, "");

const FLOWS = [
  ".maestro/smoke.yaml",
  ".maestro/offline-game.yaml",
  ".maestro/exchange-phase.yaml",
  ".maestro/new-match.yaml",
];

/** Everything after the `---` that ends the config header, a `runFlow` of a `_*.yaml` sibling replaced by its commands. */
function flowBody(rel: string, src: (rel: string) => string = read): string {
  return src(rel)
    .split(/^---$/m)
    .slice(1)
    .join("---")
    .replace(/^- runFlow:(?: (_\w+\.yaml)|\n {4}file: (_\w+\.yaml)(?:\n {4,}.*)*)/gm, (_m, inline, file) => flowBody(`.maestro/${inline ?? file}`, src));
}

/** The one top-level block containing a device-wide `setOrientation: LANDSCAPE_*`. */
function landscapeBlock(rel: string): string {
  const blocks = flowBody(rel, code).split(/^(?=- )/m);
  const found = blocks.filter((b) => /setOrientation: LANDSCAPE_(LEFT|RIGHT)/.test(b));
  assert.equal(found.length, 1, `${rel} should rotate to landscape from exactly one block`);
  return found[0];
}

const DEVICE_JOBS = ["ios.yml", "maestro.yml"];

const INSTALLER = "tools/ci/install-maestro.sh";

/**
 * The one place that reaches the Maestro installer: a script, so the iOS and Android jobs and the
 * diagnostics action cannot pin different versions. Whole-line comments are removed, so a pin
 * left in a comment is not one.
 */
function installScript(): string {
  const text = code(INSTALLER);
  assert.equal(text.match(/get\.maestro\.mobile\.dev/g)?.length, 1, `${INSTALLER} should fetch the installer exactly once`);
  return text;
}

/** Whether a step of the workflow, or of the action, runs the installer script. */
const runsInstaller = (rel: string) =>
  rel.endsWith(".yml") && rel.includes("/actions/")
    ? (loadAction(rel.split("/")[2]).steps ?? []).some((s) => s.run?.includes(INSTALLER))
    : allSteps(loadWorkflow(path.basename(rel))).some((s) => s.run?.includes(INSTALLER));

const pinnedVersion = () => installScript().match(/export MAESTRO_VERSION=(\d+\.\d+\.\d+)/)?.[1];

describe("both device jobs pin the tool that reads the screen", () => {
  // Maestro decides what "the app rendered" means, and installed unpinned it
  // was the one thing in either job that could change between two runs of the
  // same commit (#701).
  for (const rel of [...DEVICE_JOBS.map((j) => `.github/workflows/${j}`), ".github/actions/diagnostics-ios/action.yml"]) {
    test(`${rel} installs it through the one pinned script`, () => {
      assert.ok(runsInstaller(rel), `${rel} does not run ${INSTALLER}`);
      assert.doesNotMatch(read(rel), /get\.maestro\.mobile\.dev|MAESTRO_VERSION=/, `${rel} carries an install of its own`);
    });
  }

  test("the script asks for a version, before it fetches", () => {
    const text = installScript();
    const pin = text.search(/export MAESTRO_VERSION=\d+\.\d+\.\d+/);
    assert.notEqual(pin, -1, `${INSTALLER} takes whatever version is current`);
    // The install script reads the variable from its own environment, so a
    // pin written below the pipe sets nothing and installs latest in silence.
    assert.ok(pin < text.indexOf("get.maestro.mobile.dev"), `${INSTALLER} names the version after fetching, which pins nothing`);
  });

  test("the script reads the pin back off the binary that arrived", () => {
    // Asking is not getting. A tag that does not resolve leaves the
    // installer exiting 0 with nothing installed, so the check is what turns
    // a typo - or a retagged release - into a named failure rather than a
    // run driven by whatever is on the box.
    assert.match(installScript(), /--version[^\n]*\)\n(?:echo [^\n]*\n)?grep -q "\$MAESTRO_VERSION" <<<"\$v"/, `${INSTALLER} never checks which Maestro it actually installed`);
  });

  test("the machine a developer reproduces on runs the same version", () => {
    // `maestro.yml` holds both jobs to "a failure here and a failure locally
    // mean the same thing". A CI pin that local does not share moves the drift
    // rather than removing it.
    assert.ok(
      read("docs/agents/device-runs.md").includes(`export MAESTRO_VERSION=${pinnedVersion()}`),
      "docs/agents/device-runs.md installs a different Maestro than CI drives",
    );
  });
});

describe("the iOS job drives this app, not Expo Go", () => {
  const workflow = code(".github/workflows/ios.yml");
  const BUILD = ".github/actions/ios-app/action.yml";

  test("it builds and installs a build of this app", () => {
    assert.ok(allSteps(loadWorkflow("ios.yml")).some((s) => s.uses === "./.github/actions/ios-app"));
    assert.match(code(BUILD), /expo prebuild --platform ios/);
    assert.match(code(BUILD), /xcodebuild/);
    assert.match(workflow, /simctl install .*APP_BUNDLE/);
  });

  test("it tells the flows which app they are driving", () => {
    assert.match(workflow, /maestro .*\btest -e MAESTRO_APP_ID=/);
  });

  test("the app id comes from the built app rather than being written twice", () => {
    assert.match(workflow, /PlistBuddy -c 'Print :CFBundleIdentifier'/);
  });

  test("it tells Maestro which simulator to drive", () => {
    // Left to resolve the target itself, Maestro's driver failed to start in
    // three of eight dispatches. Which device, not where the flag sits —
    // `--device` is accepted both before `test` and on the subcommand.
    assert.match(workflow, /maestro\b[^\n]*--device "\$SIMULATOR_UDID"/);
  });
});

describe("every flow asks for the locale it selects on", () => {
  for (const rel of FLOWS) {
    test(`${rel} launches the app in Italian`, () => {
      // The parentheses are the whole point: AppleLanguages is a list, and
      // NSUserDefaults' argument domain parses `(it-IT)` as one. A bare
      // `it-IT` sets a string, the locale lookup ignores it, and the app comes
      // up in English against a flow that selects on Italian copy — which
      // reads as the app never having rendered.
      const launch = flowBody(rel, code)
        .split(/^(?=- )/m)
        .find((b) => /^- launchApp:/.test(b));
      assert.ok(launch, `${rel} has no top-level launchApp`);
      assert.match(launch, /AppleLanguages:\s*"\(it-IT\)"/, `${rel} does not ask for Italian`);
      assert.match(launch, /AppleLocale:\s*"it_IT"/, `${rel} does not ask for Italian formats`);
    });
  }
});

describe("the Android job drives this app, not Expo Go", () => {
  const workflow = code(".github/workflows/maestro.yml");
  const action = code(".github/actions/drive-android-flows/action.yml");

  test("it builds and installs a build of this app", () => {
    assert.match(workflow, /expo prebuild --platform android/);
    assert.match(workflow, /assembleRelease/);
    assert.match(action, /adb install .*APP_APK/);
  });

  test("it compiles for the architecture the emulator actually is", () => {
    // Derived from the emulator's own `arch`, never restated: the two live in
    // different files, and a build that compiles an architecture the device
    // cannot execute installs nothing while costing 230s of the 862s of Gradle
    // task time measured on run 33654901506 (#823).
    const arch = emulatorStep().with?.arch as string | undefined;
    assert.ok(arch, "the emulator action names no arch");
    const built = workflow.match(/-PreactNativeArchitectures=(\S+)/)?.[1];
    assert.ok(built, "the build asks for no particular architecture");
    assert.deepEqual(
      built.split(","),
      [arch],
      `the build compiles ${built} for an emulator that is ${arch}`,
    );
  });

  test("it does not lint the tree prebuild regenerates", () => {
    // 116s of the same 862s, on a directory `expo prebuild` recreates from
    // scratch each run. `ci.yml`'s eslint job is the lint gate for our code.
    assert.match(workflow, /-x lintVitalRelease/);
  });

  test("it tells the flows which app they are driving, and names the device", () => {
    assert.match(action, /maestro\b[^\n]*--device\b/);
    assert.match(action, /test -e MAESTRO_APP_ID=/);
  });

  test("the package name comes from the built APK rather than being written twice", () => {
    assert.match(workflow, /dump packagename/);
  });

  test("the crash check looks for our own package", () => {
    // Grepping the host's process name finds nothing once the host is gone,
    // and a check that can no longer match reports nothing rather than failing.
    assert.match(workflow, /find-native-crash\.mjs android "\$APP_ID"/);
  });
});

describe("the landscape screen is read on a landscape device", () => {
  // The app lies down everywhere. iOS draws it turned inside a portrait simulator,
  // and XCUITest then returns only the part of the tree starting within the
  // unrotated width - 173 nodes against 345, missing half the hand and the
  // play button, all of them painted (#685). Nothing about this is visible in
  // a screenshot, which is why it took an artefact to find and a guard to keep.
  // `clearState` resets the app and not the simulator, so no flow inherits it.
  const flows = [
    ".maestro/smoke.yaml",
    ".maestro/offline-game.yaml",
    ".maestro/exchange-phase.yaml",
    ".maestro/new-match.yaml",
  ];

  for (const flow of flows) {
    test(`${flow}: the device is in landscape before the app is read`, () => {
      // One assertion rather than "a rotation happens" plus "landscape appears
      // somewhere", which two flows satisfy together while forbidding neither:
      // `PORTRAIT` before the app and `LANDSCAPE_LEFT` after it passes both
      // and reintroduces the truncation exactly.
      const body = flowBody(flow, code);
      const landscape = body.search(/^\s*- setOrientation: LANDSCAPE_(LEFT|RIGHT)$/m);
      const read = body.search(/^- (assertVisible|extendedWaitUntil|tapOn):/m);
      assert.notEqual(landscape, -1, `${flow} never rotates the device to landscape`);
      assert.notEqual(read, -1, `${flow} no longer reads anything`);
      assert.ok(landscape < read, `${flow} reads the app before rotating, which is too late`);
    });

    test(`${flow}: the Android emulator is never asked to rotate a screen it already turned itself`, () => {
      // The AVD physically rotates on its own once the app's own landscape lock
      // takes effect - confirmed in run 33553366797's
      // logcat, a full second before Maestro's own command starts. Asking
      // Maestro to set the same rotation again is a no-op the WindowManager
      // never reports as a change, and `setOrientation` takes no
      // `waitToSettleTimeoutMs` of its own to cap the settle-wait that follows
      // it - which then polls the table's own looping animations forever (#768).
      const block = landscapeBlock(flow);
      const gate = block.slice(0, block.indexOf("setOrientation:"));
      assert.match(gate, /when:/, `${flow}'s landscape rotation has no condition above it`);
      assert.match(
        gate,
        // Anchored: Maestro reads `platform` as an exact enum, so a value that
        // merely starts with `iOS` matches neither platform and turns the
        // rotation off everywhere - which #685 needs it on.
        /^\s*platform:\s*["']?iOS["']?\s*$/m,
        `${flow} still asks Android to rotate a device that already turned itself`,
      );
    });
  }
});

for (const rel of FLOWS) {
  test(`${rel} drives exactly the app it is given`, () => {
    assert.equal(read(rel).match(/^appId:.*$/m)?.[0], 'appId: "${MAESTRO_APP_ID}"');
  });
}
