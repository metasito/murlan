import { test } from "node:test";
import assert from "node:assert/strict";
import { refusals, sourceLabels } from "../../tools/release/guards.mjs";
import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "../../shared/protocol.ts";
import { ENVELOPE_UPGRADES, GAME_SCHEMA_VERSION, OLDEST_GAME_SCHEMA_VERSION } from "../../shared/persistedEnvelope.ts";

const image = (min: number, schema: number) => ({ "murlan.min-protocol-version": String(min), "murlan.game-schema-version": String(schema) });

test("an image is labelled with the versions the server runs", () => {
  assert.deepEqual(sourceLabels(), {
    "murlan.protocol-version": String(PROTOCOL_VERSION),
    "murlan.min-protocol-version": String(MIN_PROTOCOL_VERSION),
    "murlan.game-schema-version": String(GAME_SCHEMA_VERSION),
  });
});

test("a release may not lock out the oldest store build", () => {
  assert.equal(refusals(image(38, 18), null, "37\n").length, 1);
  assert.deepEqual(refusals(image(37, 18), null, "37\n"), []);
  assert.deepEqual(refusals(image(99, 18), null, ""), [], "no store build yet");
  assert.throws(() => refusals(image(37, 18), null, "1.2.0"), /not a number/);
});

test("the stored-match version stays or moves one up from the live one", () => {
  for (const [next, allowed] of [[17, false], [18, true], [19, true], [20, false]] as const) {
    assert.equal(refusals(image(37, next), image(37, 18), "").length === 0, allowed, `18 to ${next}`);
  }
});

test("an image without its labels is refused, not passed", () => {
  assert.throws(() => refusals(null, null, ""), /candidate image has no/);
  assert.throws(() => refusals(image(37, 18), {}, ""), /live image has no/);
});

test("the stored-match version counts one per upgrade step", () => {
  assert.equal(GAME_SCHEMA_VERSION, OLDEST_GAME_SCHEMA_VERSION + ENVELOPE_UPGRADES.length);
});
