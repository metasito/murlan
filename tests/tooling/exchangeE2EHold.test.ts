// tests/tooling/exchangeE2EHold.test.ts — #915: only a Maestro-built offline table may
// hold the exchange overlay open past its real duration, and only when
// `EXPO_PUBLIC_E2E_FAST` is set. The forwarding chain's own behaviour is
// proven by `tests/native/exchangeE2EHold.test.tsx`; what is left here is what
// that test cannot see — which builds set the flag at all, and which provider
// is allowed to turn it into an override — read off the source the way
// `tests/ui-rules/reducedMotion.test.ts` reads its own automation flag.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { trackedRootFiles } from "../helpers/trackedFiles.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

const gameContext = read("context/GameContext.tsx");
const driver = read("context/offlineDriver.ts");
const onlineGameContext = read("context/OnlineGameContext.tsx");
const offlineScreen = read("app/game.tsx");

/**
 * The arguments of the first call to `name(` in `source`, respecting nested
 * `()`/`[]`/`{}` — a plain regex up to the first `)` reads
 * `f(x, y)` as ending after `f(x`, and misses the real second argument.
 */
function callArgs(source: string, name: string): string {
  const at = source.indexOf(`${name}(`);
  assert.ok(at >= 0, `${name} is never called`);
  let i = at + name.length + 1;
  let depth = 1;
  const start = i;
  for (; depth > 0; i++) {
    if ("([{".includes(source[i])) depth++;
    else if (")]}".includes(source[i])) depth--;
  }
  return source.slice(start, i - 1);
}

function hasTopLevelComma(args: string): boolean {
  let depth = 0;
  for (const ch of args) {
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === "," && depth === 0) return true;
  }
  return false;
}

describe("the offline exchange overlay's E2E hold", () => {
  test("only the E2E harness's own build configs ever set EXPO_PUBLIC_E2E_FAST", () => {
    // A plain assignment (`= "1"` / `: "1"`), never a read: `lib/e2eConfig.ts`
    // compares against it with `===`, which this flag
    // does not match, so a reader gating its own behaviour is not a setter. `flavour: e2e` asks
    // the ios-app action to set it.
    const FLAG = /EXPO_PUBLIC_E2E_FAST\s*[:=]\s*["']1["']|^\s*flavour:\s*e2e\s*$/m;
    const workflows = readdirSync(path.join(repoRoot, ".github/workflows")).map(
      (name) => `.github/workflows/${name}`
    );
    const scripts = ["scripts", "tools/ci"].flatMap((dir) =>
      readdirSync(path.join(repoRoot, dir), { withFileTypes: true, recursive: true })
        .filter((e) => e.isFile() && /\.(mjs|js|ts|sh)$/.test(e.name))
        .map((e) => path.relative(repoRoot, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    );
    const actions = readdirSync(path.join(repoRoot, ".github/actions")).map(
      (name) => `.github/actions/${name}/action.yml`
    );
    const roots = trackedRootFiles(repoRoot);
    const setters = [...actions, ...workflows, ...scripts, ...roots].filter((rel) => FLAG.test(read(rel)));

    assert.deepEqual(
      setters,
      [
        ".github/actions/ios-app/action.yml",
        ".github/workflows/ios-app-cache.yml",
        ".github/workflows/ios-gallery.yml",
        ".github/workflows/ios.yml",
        ".github/workflows/maestro.yml",
        // debug-ios, whose app never leaves its runner.
        ".github/workflows/render-spike.yml",
        "scripts/dev/e2e-server.mjs",
      ],
      `EXPO_PUBLIC_E2E_FAST zeroes every bot/result delay app/game.tsx has, not only the ` +
        `exchange hold — setting it anywhere a player's build is made ships that: ${setters.join(", ")}`
    );
  });

  test("the offline driver only overrides the hold when EXPO_PUBLIC_E2E_FAST is set", () => {
    assert.match(
      driver,
      /const EXCHANGE_HOLD = exchangeHold\(Platform\.OS\);/,
      "the driver no longer takes its hold from lib/e2eConfig.ts, whose floor test " +
        "(tests/tooling/e2eConfig.test.ts) proves a player's build gets none"
    );
    assert.match(driver, /import \{ (?:E2E_FAST, )?e2e, exchangeHold \} from "@\/lib\/e2eConfig";/);
    assert.doesNotMatch(gameContext, /\bholdMsOverride|ExchangeHold\b/, "the hold is back in a context");
  });

  test("the override reaches the offline screen's own exchangeAnnouncement slot", () => {
    assert.match(driver, /exchangeHold: EXCHANGE_HOLD/, "useOfflineDriver no longer hands the hold out");
    assert.match(
      offlineScreen,
      /holdMsOverride:\s*driver\.exchangeHold/,
      "app/game.tsx no longer passes the driver's hold into the exchangeAnnouncement slot it hands to GameTable"
    );
  });

  test("OnlineGameContext never passes a hold override into useExchangeAnnouncement", () => {
    const args = callArgs(onlineGameContext, "useExchangeAnnouncement");
    assert.equal(
      hasTopLevelComma(args),
      false,
      "the online table now passes a second argument to useExchangeAnnouncement — " +
        "its clock must stay exchangeAnnounceMs() exactly, or the client's overlay " +
        "and the server's hold (server/game/gameTurn.ts, server/game/onlineGameLogic.ts) drift apart"
    );
  });

  test("a device build holds the overlay until exchange-phase.yaml taps it, and the flow does", () => {
    assert.match(
      read("lib/e2eConfig.ts"),
      /return os === "web" \? [^:]+ : "untilTapped";/,
      "a device e2e build is back on a timed hold, which a slow hierarchy read outlasts (#1560)"
    );
    const flow = read(".maestro/exchange-phase.yaml");
    const step = (kind: string, condition = "") =>
      flow.search(new RegExp(`- ${kind}:\\n${condition}\\s+id: "exchange-announce"`));
    const seen = step("extendedWaitUntil", "\\s+visible:");
    const tapped = step("tapOn");
    const gone = step("extendedWaitUntil", "\\s+notVisible:");
    assert.ok(seen >= 0, "the flow no longer waits to see exchange-announce");
    assert.ok(
      tapped > seen,
      "the flow never taps exchange-announce after seeing it, so a device build's overlay never releases"
    );
    assert.ok(gone > tapped, "the flow does not wait for the tapped overlay to go before playing on");
  });
});
