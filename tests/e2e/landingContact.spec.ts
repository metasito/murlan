import { test, expect } from "./fixtures";
import { installVirtualClock, step, takeOver } from "./helpers/virtualClock";
import { botMove, pairsTable, pass, playLowest, recorded } from "./helpers/seededTables";

test.use({ launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } });

const OUTPUT_LATENCY_S = 0.04;

const SOUND_SPY = `(() => {
  window.__scheduled = [];
  window.__badStamps = [];
  let used = null;
  const stamp = AudioContext.prototype.getOutputTimestamp;
  AudioContext.prototype.getOutputTimestamp = function () {
    const c0 = this.currentTime, p0 = performance.now();
    const raw = stamp.call(this);
    // The stamp here is the virtual clock's stub (helpers/virtualClock.ts), and mapping through it reads back whatever it holds: this keeps that stub paired with the clocks it fakes.
    const q = 128 / this.sampleRate;
    const ok = raw.contextTime >= c0 - q && raw.contextTime <= this.currentTime + q && raw.performanceTime >= p0 && raw.performanceTime <= performance.now();
    if (!ok) window.__badStamps.push({ contextTime: raw.contextTime, performanceTime: raw.performanceTime, c0, p0 });
    // The stub has no output latency and a device has: the sample leaving the speaker is one rendered this long ago.
    used = { contextTime: raw.contextTime - ${OUTPUT_LATENCY_S}, performanceTime: raw.performanceTime };
    queueMicrotask(() => (used = null));
    return used;
  };
  // Where a listener hears the slap: the first sample at half the peak of the file's opening, as a fan of cards lands louder again later.
  const slapS = (buffer) => {
    const pcm = buffer.getChannelData(0).subarray(0, 0.15 * buffer.sampleRate);
    const peak = pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return pcm.findIndex((v) => Math.abs(v) >= peak / 2) / buffer.sampleRate;
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, ...rest) {
    const ctx = this.context;
    // The engine's own stamp: the audio clock runs on under the paused page clock, and a fresh currentTime can be a render burst past it.
    const s = used ?? { contextTime: ctx.currentTime - ${OUTPUT_LATENCY_S}, performanceTime: performance.now() };
    const toSlap = (slapS(this.buffer) - offset) / this.playbackRate.value;
    window.__scheduled.push({ at: s.performanceTime + (when - s.contextTime + toSlap) * 1000, state: ctx.state });
    return start.call(this, when, offset, ...rest);
  };
})()`;

test("each landing's slap is heard on the frame the cards touch the pile", async ({ page, baseURL }) => {
  await installVirtualClock(page, 1259);
  await page.addInitScript(SOUND_SPY);
  await pairsTable(page, baseURL!);
  await takeOver(page);
  await page.evaluate(() => (globalThis as unknown as { murlanTrace: { start(): void } }).murlanTrace.start());
  for (const move of [playLowest(2), botMove, pass, botMove]) {
    await move(page);
    for (let i = 0; i < 60; i++) await step(page);
  }
  const frames = await recorded(page);
  const contacts: number[] = [];
  let flying = false;
  // The recorder's rAF callback runs before Reanimated's in every tick, so a frame's `flight` is the previous frame's paint.
  frames.forEach((f, i) => {
    if (!flying && f.flight > 1) flying = true;
    else if (flying && f.flight <= 1) {
      contacts.push(frames[i - 1].t);
      flying = false;
    }
  });
  expect(contacts.length, "three flights traced").toBe(3);
  const sounds = (await page.evaluate(() => (window as unknown as { __scheduled: { at: number; state: string }[] }).__scheduled));
  expect(sounds.every((s) => s.state === "running"), "the audio context is running").toBe(true);
  const badStamps = await page.evaluate(() => (window as unknown as { __badStamps: unknown[] }).__badStamps);
  expect(badStamps, "every audio stamp lies between the clock reads around it").toEqual([]);
  for (const c of contacts) {
    const nearest = Math.min(...sounds.map((s) => Math.abs(s.at - c)));
    expect(nearest, `a landing sound within 16 ms of the contact frame at ${c} ms`).toBeLessThanOrEqual(16);
  }
  const onsets = frames.filter((f) => f.onsets.includes("moment:landing")).map((f) => f.t);
  expect(onsets.length).toBe(3);
  onsets.forEach((t, i) => expect(Math.abs(t - contacts[i]), `moment:landing ${i}`).toBeLessThanOrEqual(16));
});
