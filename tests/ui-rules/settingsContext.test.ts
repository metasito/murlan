// tests/ui-rules/settingsContext.test.ts — volume is the only audio switch.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MUSIC_VOLUME, sliderGain, storedLevel } from "../../lib/audioLevel.ts";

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

describe("a stored level", () => {
  test("a stored 0 stays muted, junk is the default, and one out of range is clamped", () => {
    assert.equal(storedLevel(0, SOUND), 0);
    assert.equal(storedLevel("loud", SOUND), SOUND);
    assert.equal(storedLevel(Number.NaN, MUSIC), MUSIC);
    assert.equal(storedLevel(4, MUSIC), 1);
    assert.equal(storedLevel(-2, MUSIC), 0);
  });
});
