// tests/tooling/soundAssets.test.ts — the sound files themselves.
//
// lib/device/soundAssets.ts require()s these names. If one is missing, silent, empty, or
// not actually the format its extension claims, nothing throws: the effect just
// never plays, on one platform or on all of them. That is the failure this
// guards, and it is why every file is decoded and measured rather than merely
// checked for existence.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { MPEGDecoder } from "mpg123-decoder";
import { PLAYING_OUT_THINK_MS } from "../../lib/game/turnSchedule.ts";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { MAX_HIT_LEAD_S, effectOf, rawLead } from "../../lib/device/audioShared.ts";
import { LANDING_PULSES } from "../../lib/device/moments.ts";
import { TAKES } from "../../lib/device/soundAssets.ts";
import { SWEEP_MS } from "../../components/table/trick.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const soundsDir = path.join(repoRoot, "assets", "sounds");

/** Every asset path the sound owners require(), read through the compiler. */
function requiredFiles(): string[] {
  const owners = ["lib/device/soundAssets.ts"].filter((f) => existsSync(path.join(repoRoot, f)));
  const files = owners
    .flatMap((f) => moduleEdges(f, readFileSync(path.join(repoRoot, f), "utf8")))
    .filter((e) => e.via === "require" && e.to.startsWith("assets/sounds/"))
    .map((e) => e.to.slice("assets/sounds/".length));
  return [...new Set(files)];
}

interface Decoded {
  sampleRate: number;
  samples: number;
  seconds: number;
  peak: number;
  lufs: number;
  /** From the first audible sample to the hit, as the engine measures it. */
  hitLead: number;
  /** The same before the cutoff that sorts a hit from a swell. */
  rawHitLead: number;
  onset: number;
  hit: number;
  pcm: Float32Array;
  /** Last moment the signal is still above SILENCE_FLOOR_DB of its own peak. */
  soundEndsAt: number;
}

const decoded = new Map<string, Promise<Decoded>>();
function readMp3(file: string): Promise<Decoded> {
  let once = decoded.get(file);
  if (!once) decoded.set(file, (once = decodeMp3(file)));
  return once;
}

async function decodeMp3(file: string): Promise<Decoded> {
  const buf = readFileSync(path.join(soundsDir, file));

  const decoder = new MPEGDecoder();
  await decoder.ready;
  const result = decoder.decode(buf);
  decoder.free();

  assert.equal(result.errors.length, 0, `${file}: decode errors ${JSON.stringify(result.errors)}`);
  assert.ok(result.channelData.length > 0, `${file} decoded to no channels`);

  // scripts/sounds/effects.py encodes mono; the decoder always reports two channels,
  // duplicating the single decoded one into both (confirmed against the
  // MPEG frame header's channel-mode bits, which do say mono). Assert the
  // duplicate rather than silently trusting it, so a future encoder that
  // actually produces stereo content is caught here.
  assert.deepEqual(
    result.channelData[0],
    result.channelData[1],
    `${file} decoded to two different channels — is it still mono?`
  );
  const pcm = result.channelData[0];
  const n = pcm.length;

  let peak = 0;
  const square = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = pcm[i];
    peak = Math.max(peak, Math.abs(v));
    square[i] = v * v;
  }
  // Same criterion scripts/sounds/effects.py trims by, so this is stable on a file that
  // has already been trimmed. A proportional measure would not be: removing the
  // quiet tail shrinks the total it is a proportion of.
  const floor = peak * Math.pow(10, SILENCE_FLOOR_DB / 20);
  const win = Math.max(1, Math.round(WINDOW_SECONDS * result.sampleRate));
  let soundEnd = 0;
  for (let start = 0; start < n; start += win) {
    const stop = Math.min(n, start + win);
    let sum = 0;
    for (let i = start; i < stop; i++) sum += square[i];
    if (Math.sqrt(sum / (stop - start)) > floor) soundEnd = stop;
  }
  const buffer = { duration: n / result.sampleRate, sampleRate: result.sampleRate, getChannelData: () => pcm };
  const { onset, hit } = effectOf(buffer);
  const raw = rawLead(buffer);
  return {
    hitLead: hit - onset,
    rawHitLead: raw.hit - raw.onset,
    onset,
    hit,
    pcm,
    soundEndsAt: soundEnd / result.sampleRate,
    sampleRate: result.sampleRate,
    samples: n,
    seconds: n / result.sampleRate,
    peak,
    lufs: integratedLoudness(pcm, result.sampleRate),
  };
}

type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number];

function biquad(x: Float64Array, [b0, b1, b2, a1, a2]: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    y[i] = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y[i];
  }
  return y;
}

/**
 * ITU-R BS.1770-4 integrated loudness, gated; it reads the same as ffmpeg's
 * `ebur128` filter. A file shorter than one 400 ms block is measured as one block.
 */
function integratedLoudness(pcm: Float32Array, fs: number): number {
  const shelf = (() => {
    const K = Math.tan((Math.PI * 1681.974450955533) / fs), Q = 0.7071752369554196;
    const Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    return [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] as Biquad;
  })();
  const highPass = (() => {
    const K = Math.tan((Math.PI * 38.13547087602444) / fs), Q = 0.5003270373238773;
    const a0 = 1 + K / Q + K * K;
    return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] as Biquad;
  })();
  const y = biquad(biquad(Float64Array.from(pcm), shelf), highPass);
  const block = Math.min(y.length, Math.round(0.4 * fs));
  const hop = Math.round(0.1 * fs);
  const powers: number[] = [];
  for (let start = 0; start + block <= y.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + block; i++) sum += y[i] * y[i];
    powers.push(sum / block);
  }
  const lk = (p: number) => -0.691 + 10 * Math.log10(p);
  const mean = (ps: number[]) => ps.reduce((a, b) => a + b, 0) / ps.length;
  const audible = powers.filter((p) => lk(p) > -70);
  const relative = lk(mean(audible)) - 10;
  return lk(mean(audible.filter((p) => lk(p) > relative)));
}

/**
 * Decoded length and integrated loudness of each shipped effect. Decoding alone
 * does not catch a truncated file — mpg123 reports no error on a short stream —
 * so the length is pinned per file. The loudness is pinned because each file
 * carries its own level: the engine plays most of them at unity.
 */
const EXPECTED: Record<string, { seconds: number; lufs: number }> = {
  "bomb.mp3": { seconds: 1.240, lufs: -19.6 },
  "clock_running_out.mp3": { seconds: 2.640, lufs: -24.9 },
  "climb.mp3": { seconds: 0.300, lufs: -22.9 },
  "run.mp3": { seconds: 0.579, lufs: -22.0 },
  "run_long.mp3": { seconds: 0.802, lufs: -21.1 },
  "royal.mp3": { seconds: 1.468, lufs: -17.9 },
  "combo.mp3": { seconds: 0.315, lufs: -23.6 },
  "combo_2.mp3": { seconds: 0.294, lufs: -23.7 },
  "deal.mp3": { seconds: 0.569, lufs: -28.5 },
  "dealt.mp3": { seconds: 0.172, lufs: -29.9 },
  "dealt_2.mp3": { seconds: 0.178, lufs: -29.9 },
  "dealt_3.mp3": { seconds: 0.175, lufs: -29.9 },
  "dealt_4.mp3": { seconds: 0.177, lufs: -29.9 },
  "fanned.mp3": { seconds: 0.496, lufs: -26.9 },
  "exchange.mp3": { seconds: 0.531, lufs: -23.4 },
  "match_lost.mp3": { seconds: 1.250, lufs: -18.7 },
  "match_won.mp3": { seconds: 7.143, lufs: -18.1 },
  "pass.mp3": { seconds: 0.189, lufs: -26.4 },
  "pass_2.mp3": { seconds: 0.211, lufs: -26.5 },
  "play.mp3": { seconds: 0.132, lufs: -25.3 },
  "play_2.mp3": { seconds: 0.125, lufs: -25.0 },
  "play_3.mp3": { seconds: 0.129, lufs: -24.7 },
  "play_4.mp3": { seconds: 0.130, lufs: -24.3 },
  "reconnected.mp3": { seconds: 0.679, lufs: -22.9 },
  "reject.mp3": { seconds: 0.240, lufs: -19.6 },
  "room_full.mp3": { seconds: 0.290, lufs: -21.0 },
  "round_lost.mp3": { seconds: 0.870, lufs: -21.8 },
  "round_neutral.mp3": { seconds: 0.360, lufs: -25.9 },
  "round_won.mp3": { seconds: 1.227, lufs: -18.9 },
  "seat_fill.mp3": { seconds: 0.304, lufs: -23.4 },
  "select.mp3": { seconds: 0.101, lufs: -27.9 },
  "select_2.mp3": { seconds: 0.099, lufs: -27.5 },
  "select_3.mp3": { seconds: 0.094, lufs: -27.5 },
  "select_4.mp3": { seconds: 0.091, lufs: -27.4 },
  "trick_start.mp3": { seconds: 0.558, lufs: -24.5 },
  "trick_win.mp3": { seconds: 0.400, lufs: -22.4 },
  "turn.mp3": { seconds: 0.680, lufs: -21.0 },
};
const LUFS_TOLERANCE = 1;
/** -1 dBFS; scripts/sounds/effects.py holds the sounds below it before they are encoded. */
const PEAK_CEILING = 0.891;
// MP3 frames are 1152 samples (~26ms at 44.1kHz), so a rebuild can only land on
// multiples of that; the floor keeps the shortest effects clear of the framing.
const DURATION_TOLERANCE_FRACTION = 0.1;
const DURATION_TOLERANCE_FLOOR = 0.03;

function durationTolerance(file: string): number {
  return Math.max(EXPECTED[file].seconds * DURATION_TOLERANCE_FRACTION, DURATION_TOLERANCE_FLOOR);
}

// Trailing audio quieter than this, relative to the file's own peak, is
// inaudible under anything else the game is doing. scripts/sounds/effects.py trims to
// the same floor and fades over 60ms, so a correctly built file has almost none
// of it left.
const SILENCE_FLOOR_DB = -55;
const WINDOW_SECONDS = 0.01;
// Decoded silence runs a frame or so past where effects.py trimmed,
// because of MP3's fixed frames and the encoder's priming delay: measured
// 0.060-0.088s across the effect files.
const MAX_TRAILING_SILENCE = 0.11;

/** The level under 150 Hz, one value a window. */
function lowEnd(pcm: Float32Array, sampleRate: number): number[] {
  const k = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate);
  const win = Math.round(WINDOW_SECONDS * sampleRate);
  const rms: number[] = [];
  let low = 0;
  for (let start = 0; start + win <= pcm.length; start += win) {
    let sum = 0;
    for (let i = start; i < start + win; i++) {
      low += k * (pcm[i] - low);
      sum += low * low;
    }
    rms.push(Math.sqrt(sum / win));
  }
  return rms;
}

/** Where the low end comes in to stay: cards alone have none that lasts 50 ms. */
function boomStart(pcm: Float32Array, sampleRate: number): number {
  const rms = lowEnd(pcm, sampleRate);
  const floor = Math.max(...rms) / 5;
  return rms.findIndex((_, i) => i + 5 <= rms.length && rms.slice(i, i + 5).every((v) => v > floor)) * WINDOW_SECONDS;
}

function loudestLow(pcm: Float32Array, sampleRate: number): number {
  const rms = lowEnd(pcm, sampleRate);
  return rms.indexOf(Math.max(...rms)) * WINDOW_SECONDS;
}

describe("sound assets", () => {
  test("lib/device/soundAssets.ts requires exactly the files that exist on disk", () => {
    const required = requiredFiles().sort();
    const onDisk = readdirSync(soundsDir).filter((f) => f.endsWith(".mp3")).sort();
    assert.ok(required.length > 0, "no require() calls found — the scan is broken");
    assert.deepEqual(onDisk, required, "assets/sounds and lib/device/soundAssets.ts disagree");
    assert.deepEqual(Object.keys(EXPECTED).sort(), required, "EXPECTED does not cover exactly the shipped effects");
  });

  for (const file of requiredFiles()) {
    test(`${file} is playable audio, not an empty or silent file`, async () => {
      const mp3 = await readMp3(file);
      assert.equal(mp3.sampleRate, 44100, `${file} must be 44.1 kHz`);
      const { seconds, lufs } = EXPECTED[file];
      const tolerance = durationTolerance(file);
      assert.ok(
        Math.abs(mp3.seconds - seconds) <= tolerance,
        `${file} runs ${mp3.seconds.toFixed(3)}s, expected ${seconds}s ±${tolerance.toFixed(3)}s — truncated, padded or rebuilt from a different source`
      );
      // A file of the right size full of zeroes is the failure mode a plain
      // existence check misses entirely; the gate leaves it no loudness at all.
      assert.ok(
        Number.isFinite(mp3.lufs) && Math.abs(mp3.lufs - lufs) <= LUFS_TOLERANCE,
        `${file} measures ${mp3.lufs.toFixed(1)} LUFS, expected ${lufs} ±${LUFS_TOLERANCE} — silent, or re-levelled`
      );
    });

    test(`${file} carries no dead air at the end`, async () => {
      const mp3 = await readMp3(file);
      const silence = mp3.seconds - mp3.soundEndsAt;
      assert.ok(
        silence <= MAX_TRAILING_SILENCE,
        `${file} has ${silence.toFixed(3)}s of near-silence after the sound ends`
      );
    });
  }

  test("no effect peaks above -1 dBFS", async () => {
    for (const file of requiredFiles()) {
      const { peak } = await readMp3(file);
      assert.ok(peak <= PEAK_CEILING, `${file} peaks at ${peak.toFixed(3)}, above ${PEAK_CEILING}`);
    }
  });

  test("a landing is timed by its slap, past the slide, and a shuffle, a hand fanned open, an exchange or a sweep by its onset", async () => {
    const leads: Record<string, number> = {
      "play.mp3": 0.022, "play_2.mp3": 0.014, "play_3.mp3": 0.017, "play_4.mp3": 0.019, "combo.mp3": 0.033, "combo_2.mp3": 0.044,
      "bomb.mp3": 0.007, "climb.mp3": 0.002, "run.mp3": 0.006, "run_long.mp3": 0.006, "royal.mp3": 0.005, "deal.mp3": 0, "dealt.mp3": 0.037, "dealt_2.mp3": 0.041, "dealt_3.mp3": 0.039, "dealt_4.mp3": 0.042, "fanned.mp3": 0, "exchange.mp3": 0, "trick_start.mp3": 0,
    };
    for (const [file, lead] of Object.entries(leads)) {
      const { hitLead } = await readMp3(file);
      assert.ok(Math.abs(hitLead - lead) <= 0.005, `${file} hits ${(hitLead * 1000).toFixed(0)} ms after its onset, expected ${lead * 1000}`);
    }
  });

  // A lead on the cutoff would be a hit at one device's sample rate and a swell at another's.
  test("no file's lead is within 5 ms of the cutoff between a hit and a swell", async () => {
    for (const file of requiredFiles()) {
      const { rawHitLead } = await readMp3(file);
      assert.ok(Math.abs(rawHitLead - MAX_HIT_LEAD_S) > 0.005, `${file} takes ${(rawHitLead * 1000).toFixed(1)} ms to its hit, on the ${MAX_HIT_LEAD_S * 1000} ms cutoff`);
    }
  });

  test("the bomb's boom is in the slam itself, on its heavy pulse", async () => {
    const { pcm, sampleRate } = await readMp3("bomb.mp3");
    const boom = boomStart(pcm, sampleRate) * 1000;
    assert.equal(LANDING_PULSES.bomb.find((p) => p.strength === "heavy")!.offsetMs, 0);
    assert.ok(boom >= 0 && boom <= 10, `the boom comes in at ${boom.toFixed(0)} ms`);
  });

  test("every effect is heard at once: none opens on silence", async () => {
    for (const file of requiredFiles()) {
      const { onset } = await readMp3(file);
      assert.ok(onset <= 0.002, `${file} is silent for its first ${(onset * 1000).toFixed(1)} ms`);
    }
  });

  test("a trick reaches its winner on the sweep's own pat", async () => {
    const { pcm, sampleRate } = await readMp3("trick_start.mp3");
    const pat = loudestLow(pcm, sampleRate) * 1000;
    assert.ok(pat > SWEEP_MS - 60 && pat < SWEEP_MS + 20, `the pat falls ${pat.toFixed(0)} ms in, the cards arrive at ${SWEEP_MS}`);
  });

  test("the takes of one sound can stand in for each other", async () => {
    for (const [name, takes] of Object.entries(TAKES)) {
      assert.deepEqual([...takes].sort(), requiredFiles().map((f) => f.slice(0, -4)).filter((f) => f === name || f.startsWith(`${name}_`)).sort(), `${name} is missing a take`);
      const levels = await Promise.all(takes.map(async (f) => (await readMp3(`${f}.mp3`)).lufs));
      assert.ok(Math.max(...levels) - Math.min(...levels) <= 1, `${name}'s takes measure ${levels.map((l) => l.toFixed(1)).join(", ")} LUFS`);
    }
  });

  test("a play is louder the more it is worth: one card, a set, a straight, a long one, a bomb, a royal straight", async () => {
    const rungs = await Promise.all(["play", "combo", "run", "run_long", "bomb", "royal"].map(async (f) => (await readMp3(`${f}.mp3`)).lufs));
    rungs.slice(1).forEach((lufs, i) => assert.ok(lufs > rungs[i] + 0.5, `rung ${i + 1} at ${lufs.toFixed(1)} LUFS is not over ${rungs[i].toFixed(1)}`));
  });

  test("a trick won sits under the round won", async () => {
    const trick = await readMp3("trick_win.mp3");
    const round = await readMp3("round_won.mp3");
    assert.ok(
      trick.lufs < round.lufs,
      `trick_win at ${trick.lufs.toFixed(1)} LUFS is not under round_won at ${round.lufs.toFixed(1)}`
    );
  });

  test("a trick won is heard out before its winner leads, bots playing a round out at the quick pace", async () => {
    const { seconds } = await readMp3("trick_win.mp3");
    assert.ok(seconds * 1000 < PLAYING_OUT_THINK_MS.trickClosed, `trick_win runs ${seconds.toFixed(3)}s, past the lead ${PLAYING_OUT_THINK_MS.trickClosed} ms after it`);
  });

  test("a drawn round's sting sits well under both verdicts (D6)", async () => {
    const [neutral, won, lost] = await Promise.all(["round_neutral.mp3", "round_won.mp3", "round_lost.mp3"].map(readMp3));
    assert.ok(neutral.lufs < won.lufs - 3 && neutral.lufs < lost.lufs - 3, `round_neutral at ${neutral.lufs.toFixed(1)} LUFS is not under both verdicts`);
  });
});
