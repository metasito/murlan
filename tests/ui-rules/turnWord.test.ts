// tests/ui-rules/turnWord.test.ts — "your turn" on the cloth: when it shows, and when it is said again.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { reminderMs, TURN_WORD_MS, turnWordPose } from "../../components/table/turnWord.ts";

describe("your turn, said on the cloth", () => {
  test("is gone within a second and a half, and draws nothing before and after", () => {
    assert.ok(TURN_WORD_MS <= 1500);
    for (const ms of [-1, 0, TURN_WORD_MS, TURN_WORD_MS + 1]) assert.equal(turnWordPose(ms, false).opacity, 0, `${ms} ms`);
  });

  test("rises into place once, stands whole for most of its time and never leaves the range of an opacity", () => {
    let below = Infinity;
    let whole = 0;
    for (let ms = 1; ms < TURN_WORD_MS; ms++) {
      const pose = turnWordPose(ms, false);
      assert.ok(pose.below <= below && pose.below >= 0, `it sinks back at ${ms} ms`);
      assert.ok(pose.opacity >= 0 && pose.opacity <= 1, `${ms} ms: ${pose.opacity}`);
      below = pose.below;
      if (pose.opacity === 1 && pose.below === 0) whole++;
    }
    assert.ok(whole > TURN_WORD_MS / 2, `whole for only ${whole} ms`);
  });

  test("fades where it stands under reduced motion", () => {
    for (let ms = 0; ms <= TURN_WORD_MS; ms += 10) {
      assert.equal(turnWordPose(ms, true).below, 0);
      assert.equal(turnWordPose(ms, true).opacity, turnWordPose(ms, false).opacity);
    }
  });

  test("is said again at half the clock, counted from when the clock began, and not past it", () => {
    assert.equal(reminderMs({ seconds: 30, ranMs: 0 }), 15_000);
    assert.equal(reminderMs({ seconds: 30, ranMs: 4_000 }), 11_000);
    assert.equal(reminderMs({ seconds: 30, ranMs: 15_000 }), null);
  });
});
