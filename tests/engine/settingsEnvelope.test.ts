// tests/engine/settingsEnvelope.test.ts — the versioned settings envelope:
// what is trusted, what is refused and kept, and what falls back to defaults.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SETTINGS_VERSION,
  decodeStoredSettings as decode,
  encodeStoredSettings,
  usableSettings,
} from "../../lib/settingsEnvelope.ts";

test("settings round-trip through the envelope, unknown fields included", () => {
  const settings = { motion: "on", playOnLeft: true, futureField: { nested: [1, 2] } };
  const raw = encodeStoredSettings(settings);
  assert.equal(JSON.parse(raw).version, SETTINGS_VERSION);
  assert.deepEqual(decode(raw), { kind: "ok", settings });
});

test("a bare record from before the envelope reads as the record", () => {
  assert.deepEqual(decode(JSON.stringify({ motion: "off" })), {
    kind: "ok",
    settings: { motion: "off" },
  });
  assert.deepEqual(decode("{}"), { kind: "ok", settings: {} });
});

test("a newer envelope is refused distinctly, so the caller keeps it", () => {
  const raw = JSON.stringify({ version: SETTINGS_VERSION + 1, settings: { motion: "on" } });
  assert.deepEqual(decode(raw), { kind: "newer" });
});

test("corrupt storage is corrupt, never a crash and never settings", () => {
  for (const raw of [
    "not json",
    "[]",
    '"a string"',
    "42",
    JSON.stringify({ version: 0, settings: {} }),
    JSON.stringify({ version: SETTINGS_VERSION, settings: [] }),
    JSON.stringify({ version: "1", settings: {} }),
    JSON.stringify({ settings: { motion: "on" } }),
  ]) {
    assert.deepEqual(decode(raw), { kind: "corrupt" }, raw);
  }
});

test("nothing stored is nothing", () => {
  assert.deepEqual(decode(null), { kind: "none" });
  assert.deepEqual(decode(""), { kind: "none" });
});

test("the backup speaks only for a first copy that is missing or corrupt, never for a newer build's", () => {
  const [first, backup] = [encodeStoredSettings({ motion: "on" }), encodeStoredSettings({ motion: "off" })];
  const newer = JSON.stringify({ version: SETTINGS_VERSION + 1, settings: { motion: "on" } });
  assert.deepEqual(usableSettings(first, backup), { motion: "on" });
  for (const bad of [null, "{"]) assert.deepEqual(usableSettings(bad, backup), { motion: "off" });
  for (const [primary, second] of [[newer, backup], ["{", "{"], [null, null], [null, newer]] as const) assert.equal(usableSettings(primary, second), null);
});
