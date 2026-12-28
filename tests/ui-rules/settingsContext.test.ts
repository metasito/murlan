// tests/ui-rules/settingsContext.test.ts — volume is the only audio switch.
//
// `soundsEnabled` and `musicEnabled` are derived from their volumes rather than
// stored, so the settings menu can drop two toggles without losing a way to
// mute (#414). The rules that makes possible are here rather than in the
// provider, because every one of them is a pure function of the stored object
// and a provider would need a renderer to ask.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MUSIC_VOLUME, migrateAudio, migrateLevel, sliderGain } from "../../lib/audioLevel.ts";

const SOUND = 1;
const MUSIC = DEFAULT_MUSIC_VOLUME;

describe("the slider taper", () => {
  // Ears hear ratios: a linear gain would put half travel at -6 dB, audibly
  // near full, and crowd every quiet setting into the first few percent.
  test("half travel is a quarter gain, and the ends are mute and unity", () => {
    assert.equal(sliderGain(0), 0);
    assert.equal(sliderGain(0.5), 0.25);
    assert.equal(sliderGain(1), 1);
    assert.equal(sliderGain(4), 1);
    assert.equal(sliderGain(-2), 0);
  });

  test("the music default is half gain, where the old linear half sat", () => {
    assert.ok(Math.abs(sliderGain(DEFAULT_MUSIC_VOLUME) - 0.5) < 1e-12);
  });
});

describe("settings written before volume became the switch", () => {
  // The failure mode this guards: silently re-enabling audio for every account
  // that had it off.
  test("a stored `enabled: false` stays silent, whatever volume stands beside it", () => {
    assert.equal(migrateLevel({ enabled: false, volume: 0.8 }, SOUND), 0);
    assert.equal(migrateLevel({ enabled: false, volume: 0 }, MUSIC), 0);
  });

  test("a stored `enabled: true` keeps its volume", () => {
    assert.equal(migrateLevel({ enabled: true, volume: 0.3 }, SOUND), 0.3);
  });

  test("nothing stored at all is the default, unmuted", () => {
    assert.equal(migrateLevel({}, MUSIC), MUSIC);
  });

  // Silent on the old build too — `play()` already bailed at a master volume of
  // 0 — so this changes what the toggle reads, never what the player hears.
  test("a volume dragged to zero with the switch left on reads as muted", () => {
    assert.equal(migrateLevel({ enabled: true, volume: 0 }, SOUND), 0);
  });

  // The second launch is the one that can go wrong: the first write has already
  // dropped `enabled`, so a volume of 0 is the only thing still saying "muted".
  // Coalescing it with `||` rather than `??` would un-mute every account here.
  test("still muted on the launch after `enabled` stopped being written", () => {
    assert.equal(migrateLevel({ volume: migrateLevel({ enabled: false, volume: 0.8 }, SOUND) }, SOUND), 0);
  });

  test("a junk stored value does not mute the game, and one out of range is clamped", () => {
    assert.equal(migrateLevel({ volume: "loud" }, SOUND), SOUND);
    assert.equal(migrateLevel({ volume: Number.NaN }, MUSIC), MUSIC);
    assert.equal(migrateLevel({ volume: 4 }, MUSIC), 1);
    assert.equal(migrateLevel({ volume: -2 }, MUSIC), 0);
  });
});

// The mapping itself, not just the rule it applies. Every one of these would
// type-check if the two subsystems' keys were swapped, and would mis-migrate
// every account in silence.
describe("which stored key feeds which level", () => {
  test("sound and music are read from their own keys, not each other's", () => {
    assert.deepEqual(migrateAudio({ soundVolume: 0.7, musicVolume: 0.2 }, SOUND, MUSIC), { soundVolume: 0.7, musicVolume: 0.2 });
  });

  test("each subsystem falls back to its own default, not the other's", () => {
    assert.deepEqual(migrateAudio({}, SOUND, MUSIC), { soundVolume: SOUND, musicVolume: MUSIC });
  });

  test("muting one subsystem on the old build leaves the other audible", () => {
    const out = migrateAudio({ soundsEnabled: false, soundVolume: 0.8, musicVolume: 0.4 }, SOUND, MUSIC);
    assert.equal(out.soundVolume, 0);
    assert.equal(out.musicVolume, 0.4, "music must not be muted by the sound switch");
  });
});
