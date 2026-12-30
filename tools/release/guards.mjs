// What a release refuses (docs/operations/HOSTING.md § Guards), and the image labels it reads to decide.
import { readFileSync } from "node:fs";
import path from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");

const LABELS = {
  "murlan.protocol-version": ["shared/protocol.ts", "PROTOCOL_VERSION"],
  "murlan.min-protocol-version": ["shared/protocol.ts", "MIN_PROTOCOL_VERSION"],
  "murlan.game-schema-version": ["shared/persistedEnvelope.ts", "GAME_SCHEMA_VERSION"],
};

/** Read as text, so labelling an image needs no `npm ci`. */
export function sourceLabels() {
  return Object.fromEntries(
    Object.entries(LABELS).map(([label, [file, name]]) => {
      const value = new RegExp(`^export const ${name} = (\\d+);`, "m").exec(readFileSync(path.join(root, file), "utf8"))?.[1];
      if (!value) throw new Error(`${file} has no \`export const ${name} = <number>;\``);
      return [label, value];
    })
  );
}

function number(labels, label, image) {
  const value = labels?.[label];
  if (!/^\d+$/.test(value ?? "")) throw new Error(`the ${image} image has no ${label} label`);
  return Number(value);
}

/**
 * Why `candidate` may not be released, one line each. `live` is null before the first release;
 * `oldestStore` is deploy/oldest-store-protocol, empty while no store build exists.
 */
export function refusals(candidate, live, oldestStore) {
  const found = [];
  const min = number(candidate, "murlan.min-protocol-version", "candidate");
  const store = oldestStore.trim();
  if (store && !/^\d+$/.test(store)) throw new Error(`deploy/oldest-store-protocol is not a number: ${store}`);
  if (store && min > Number(store)) {
    found.push(`MIN_PROTOCOL_VERSION ${min} would lock out the oldest supported store build (protocol ${store})`);
  }
  const next = number(candidate, "murlan.game-schema-version", "candidate");
  if (live) {
    const now = number(live, "murlan.game-schema-version", "live");
    if (next !== now && next !== now + 1) {
      found.push(`GAME_SCHEMA_VERSION would go from ${now} to ${next}: live matches survive only the same version or one up`);
    }
  }
  return found;
}

// guards.mjs labels            → `name=value` lines for the image build
// guards.mjs check             → env CANDIDATE_LABELS, LIVE_LABELS (JSON; LIVE_LABELS empty on a first release)
if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [command] = process.argv.slice(2);
  if (command === "labels") {
    for (const [label, value] of Object.entries(sourceLabels())) console.log(`${label}=${value}`);
  } else if (command === "check") {
    const { CANDIDATE_LABELS, LIVE_LABELS } = process.env;
    const found = refusals(
      JSON.parse(CANDIDATE_LABELS ?? "null"),
      LIVE_LABELS ? JSON.parse(LIVE_LABELS) : null,
      readFileSync(path.join(root, "deploy/oldest-store-protocol"), "utf8")
    );
    for (const why of found) console.log(`::error::${why}`);
    process.exit(found.length ? 1 : 0);
  } else {
    console.error("usage: guards.mjs labels|check");
    process.exit(1);
  }
}
