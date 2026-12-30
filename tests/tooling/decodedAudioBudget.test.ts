// tests/tooling/decodedAudioBudget.test.ts — what the audio actually holds
// decoded, measured from the files, held to a budget.
//
// The estimate this replaces put decoded audio at 20–43 MB with nothing
// measuring it. Measured: the 37 effects are 27.53 frame-seconds of mono
// (5.04 MiB as float32 at the native engine's 48 kHz, 10.08 MiB if a decoder
// upmixes), and the music loops decode to 14.65 and 21.97 MiB stereo — which
// the web engine holds and the native one streams (lib/device/audioEngine.ts). This file inventories the real files so the numbers cannot
// drift, and holds the effects cache to its cap and its eviction order.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  EFFECT_CACHE_CAP_BYTES,
  EffectCache,
  PINNED_EFFECTS,
  decodedBytes,
} from "../../lib/device/audioShared.ts";
import type { SoundFile } from "../../lib/device/soundAssets.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MiB = 1024 * 1024;

/** MPEG audio frame headers: enough to inventory duration, rate and channels without a decoder. */
function mp3Inventory(buf: Buffer): { seconds: number; sampleRate: number; channels: number } {
  const bitrates: Record<number, number[]> = {
    1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  };
  const rates: Record<number, number[]> = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000] };
  let i = 0;
  if (buf.toString("ascii", 0, 3) === "ID3") {
    i = 10 + (((buf[6] & 127) << 21) | ((buf[7] & 127) << 14) | ((buf[8] & 127) << 7) | (buf[9] & 127));
  }
  let samples = 0;
  let sampleRate = 0;
  let channels = 0;
  while (i + 4 <= buf.length) {
    const h = buf.readUInt32BE(i);
    const version = (h >> 19) & 3;
    const layer = (h >> 17) & 3;
    if ((h >>> 21) !== 0x7ff || version === 1 || layer !== 1) {
      i++;
      continue;
    }
    const v = version === 3 ? 1 : 2;
    const bitrate = bitrates[v][(h >> 12) & 15] * 1000;
    const rate = rates[v][(h >> 10) & 3];
    if (!bitrate || !rate) {
      i++;
      continue;
    }
    sampleRate = rate;
    channels = ((h >> 6) & 3) === 3 ? 1 : 2;
    samples += v === 1 ? 1152 : 576;
    i += Math.floor(((v === 1 ? 144 : 72) * bitrate) / rate) + ((h >> 9) & 1);
  }
  assert.ok(samples > 0, "no MPEG frames found");
  return { seconds: samples / sampleRate, sampleRate, channels };
}

describe("the decoded audio inventory", () => {
  const files = readdirSync(path.join(repoRoot, "assets", "sounds")).filter((f) => f.endsWith(".mp3"));
  const inventory = files.map((f) => ({ file: f, ...mp3Inventory(readFileSync(path.join(repoRoot, "assets", "sounds", f))) }));

  test("every effect is mono 44.1 kHz and the set is the 37 files the engine loads", () => {
    assert.equal(files.length, 37);
    for (const { file, sampleRate, channels } of inventory) {
      assert.equal(sampleRate, 44100, file);
      assert.equal(channels, 1, file);
    }
  });

  test("decoded effects fit the cache cap, mono and upmixed alike", () => {
    const seconds = inventory.reduce((a, b) => a + b.seconds, 0);
    const mono48k = seconds * 48000 * 4;
    assert.ok(seconds > 27 && seconds < 28.5, `${seconds.toFixed(2)} frame-seconds`);
    assert.ok(mono48k < 5.5 * MiB, `${(mono48k / MiB).toFixed(2)} MiB mono at 48 kHz`);
    assert.ok(mono48k * 2 <= EFFECT_CACHE_CAP_BYTES, "even upmixed to stereo, nothing evicts");
    assert.ok(EFFECT_CACHE_CAP_BYTES <= 12 * MiB, "the cap itself does not creep");
  });

  test("the largest effect is match_won and it alone is under a sixth of the cap", () => {
    const largest = inventory.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    assert.equal(largest.file, "match_won.mp3");
    assert.ok(largest.seconds * 48000 * 2 * 4 < EFFECT_CACHE_CAP_BYTES / 4);
  });

  test("each music loop's decoded size is bounded, and its length loops without a gap", () => {
    // FLAC STREAMINFO, as tests/tooling/musicAssets.test.ts reads it.
    const expected: Record<string, number> = { menu: 40, hand: 60 };
    for (const [track, seconds] of Object.entries(expected)) {
      const buf = readFileSync(path.join(repoRoot, "assets", "music", "native", `${track}.flac`));
      const b = buf.subarray(8, 42);
      const sampleRate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
      const channels = ((b[12] >> 1) & 0x07) + 1;
      const samples = (b[13] & 0x0f) * 2 ** 32 + b.readUInt32BE(14);
      assert.equal(samples / sampleRate, seconds, track);
      // Native streams the loop in 128-frame blocks and seeks to 0 only between them: a remainder is a gap at the seam.
      assert.equal(samples % 128, 0, `${track} would loop with a gap`);
      const decoded = samples * channels * 4;
      assert.ok(decoded < 22 * MiB, `${track}: ${(decoded / MiB).toFixed(2)} MiB decoded`);
    }
  });
});

describe("the effects cache", () => {
  const buffer = (seconds: number, channels = 1) => ({
    duration: seconds,
    sampleRate: 48000,
    length: Math.round(seconds * 48000),
    numberOfChannels: channels,
    getChannelData: () => new Float32Array(0),
  });
  const effect = (seconds: number, channels = 1) => ({ buffer: buffer(seconds, channels), onset: 0, hit: 0 });
  const oneSecond = decodedBytes(buffer(1));

  test("decodedBytes is frames × channels × float32", () => {
    assert.equal(oneSecond, 48000 * 4);
    assert.equal(decodedBytes(buffer(1, 2)), 48000 * 2 * 4);
    assert.equal(decodedBytes({ duration: 0.5, sampleRate: 48000, getChannelData: () => new Float32Array(0) }), 24000 * 4);
  });

  test("over the cap, the least recently played idle effect evicts first", () => {
    const evicted: SoundFile[] = [];
    const cache = new EffectCache(oneSecond * 3, new Set(), (f) => evicted.push(f));
    cache.set("bomb", effect(1));
    cache.set("royal", effect(1));
    cache.set("run", effect(1));
    cache.get("bomb"); // played: no longer the least recent
    cache.set("climb", effect(1));
    assert.deepEqual(evicted, ["royal"]);
    assert.equal(cache.bytes, oneSecond * 3);
    assert.ok(cache.has("bomb") && cache.has("climb") && !cache.has("royal"));
  });

  test("pinned effects never evict, and the just-inserted one is held", () => {
    const cache = new EffectCache(oneSecond * 2, new Set<SoundFile>(["select"]));
    cache.set("select", effect(1));
    cache.set("bomb", effect(1));
    cache.set("royal", effect(1));
    assert.ok(cache.has("select"), "pinned");
    assert.ok(cache.has("royal"), "just inserted");
    assert.ok(!cache.has("bomb"), "the idle unpinned one went");
    const huge = new EffectCache(oneSecond, new Set());
    huge.set("match_won", effect(7));
    assert.ok(huge.has("match_won"), "one effect over the cap is held, not dropped");
  });

  test("the pinned set is the repeating takes plus deal and turn", () => {
    for (const file of ["select", "select_4", "play", "play_4", "combo_2", "pass_2", "dealt_4", "deal", "turn"] as const) {
      assert.ok(PINNED_EFFECTS.includes(file), file);
    }
    assert.ok(!PINNED_EFFECTS.includes("match_won"));
  });
});
