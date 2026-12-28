import { test } from "node:test";
import assert from "node:assert/strict";
import { takeOf, type Effect } from "../../lib/device/audioShared.ts";
import { SOUND_FILES, TAKES, type SoundFile } from "../../lib/device/soundAssets.ts";

type Buffer = Effect<{ duration: number; sampleRate: number; getChannelData(): Float32Array }>;
const decoded = (files: readonly SoundFile[]) => new Map(files.map((f) => [f, { onset: 0, hit: 0, buffer: { duration: 1, sampleRate: 1, getChannelData: () => new Float32Array(1) } } satisfies Buffer]));
const heard = (effects: ReturnType<typeof decoded>, file: SoundFile, times: number) =>
  Array.from({ length: times }, () => {
    const effect = takeOf(effects, file);
    return [...effects].find(([, e]) => e === effect)?.[0];
  });

const ALL = decoded(Object.keys(SOUND_FILES) as SoundFile[]);

test("a sound with takes never plays the same one twice running, and plays them all", () => {
  for (const [file, takes] of Object.entries(TAKES) as [SoundFile, readonly SoundFile[]][]) {
    const played = heard(ALL, file, takes.length * 3);
    played.slice(1).forEach((f, i) => assert.notEqual(f, played[i], `${file}: ${played.join(" ")}`));
    assert.deepEqual([...new Set(played)].sort(), [...takes].sort());
  }
});

test("a take that did not load is passed over, and a sound with none is not played", () => {
  assert.deepEqual(new Set(heard(decoded(["play", "play_3"]), "play", 6)), new Set(["play", "play_3"]));
  assert.deepEqual(heard(decoded(["play_2"]), "play", 2), ["play_2", "play_2"]);
  assert.equal(takeOf(decoded([]), "play"), undefined);
});

test("a sound of one recording is always that one", () => {
  assert.deepEqual(heard(ALL, "bomb", 3), ["bomb", "bomb", "bomb"]);
});

test("choosing a take draws nothing from Math.random, which seeds a table's deal", (t) => {
  const random = t.mock.method(Math, "random");
  heard(ALL, "play", 4);
  assert.equal(random.mock.callCount(), 0);
});
