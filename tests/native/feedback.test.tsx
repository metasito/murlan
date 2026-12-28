import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import {
  backgroundMusic, clockRunningOut, event, setHapticsEnabled, setMusicVolume, setSoundVolume, silence, startLandingPulses, uiFeedback, withdraw,
} from '@/lib/device/feedback';
import {
  appStateHandler, bootFeedback, ctxAt, ctxTime, effects, fileOf, gainAt, hapticCalls, haptics, loops, musicBus, settle, soundOf, sounds, startsOf,
} from './helpers/feedback';

const NINE_DB_DOWN = 10 ** (-9 / 20);
const STING_S = 1;

/** A deck started in this test: the engine outlives one, and asked for the track it already plays it starts nothing. */
const freshMusic = async () => {
  backgroundMusic('hand');
  await settle(1000);
  backgroundMusic('menu');
  await settle(1000);
};

describe('feedback', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('moments raised in one commit are one event, and it sounds its highest moment', async () => {
    event([{ kind: 'turn' }]);
    event([{ kind: 'pass' }, { kind: 'trickWon', mine: true }]);
    await settle();
    expect(sounds()).toEqual(['trick_win']);
    expect(haptics()).toEqual(['impactMedium']);
  });

  it('a sting ducks the music 9 dB over 60 ms at its start, and returns over 400 ms at its end', async () => {
    await freshMusic();
    const at = performance.now() + 500;
    event([{ kind: 'roundOver', outcome: 'won' }], at);
    await settle();
    const music = (s: number) => gainAt(musicBus(), ctxAt(at) + s);
    expect(music(-0.01)).toBe(1);
    expect(music(0.06)).toBeCloseTo(NINE_DB_DOWN, 1);
    for (const s of [0.2, STING_S / 2, STING_S - 0.01]) expect(music(s)).toBeCloseTo(NINE_DB_DOWN, 2);
    expect(music(STING_S + 0.1)).toBeLessThan(0.75);
    expect(music(STING_S + 0.4)).toBeCloseTo(1, 1);
  });

  it('a sting inside a longer one leaves the music down until the longer one ends', async () => {
    await freshMusic();
    const at = performance.now() + 500;
    event([{ kind: 'roundOver', outcome: 'won' }], at);
    event([{ kind: 'landing', cards: 4, bomb: true, mine: true }], at - 400);
    await settle();
    expect(startsOf('bomb')).toHaveLength(1);
    for (const s of [-0.2, 0.3, 0.7, 0.95]) expect(gainAt(musicBus(), ctxAt(at) + s)).toBeCloseTo(NINE_DB_DOWN, 2);
    expect(gainAt(musicBus(), ctxAt(at) + STING_S + 0.4)).toBeCloseTo(1, 1);
  });

  it('both trims are the slider squared, each loop carries its own trim, and the buses sum through a -3 dB master', async () => {
    await freshMusic();
    const at = () => ctxTime(performance.now()) + 2;
    const trim = () => gainAt(musicBus().outputs[0], at());
    setMusicVolume(1);
    expect(trim()).toBeCloseTo(1, 2);
    setMusicVolume(0.5);
    expect(trim()).toBeCloseTo(0.25, 2);
    // The loops are mastered 4.5 LU apart; the deck trims differ by that much,
    // so entering the table changes the arrangement, not the level.
    expect(gainAt(loops().at(-1)!.outputs[0], at())).toBeCloseTo(0.7, 2);
    backgroundMusic('hand');
    await settle(1000);
    expect(gainAt(loops().at(-1)!.outputs[0], at())).toBeCloseTo(1.175, 2);
    const master = musicBus().outputs[0].outputs[0];
    expect(master.gain.value).toBeCloseTo(0.708, 3);
    expect(master.outputs[0].kind).toBe('destination');
    setSoundVolume(0.5);
    event([{ kind: 'select' }]);
    await settle();
    const voice = effects().at(-1)!;
    expect(gainAt(voice.outputs[0].outputs[0].outputs[0], at())).toBeCloseTo(0.25, 2);
  });

  it('leaving the table mid-sting fades the sting out over 600 ms, and the menu and its sounds wait for nothing', async () => {
    await freshMusic();
    backgroundMusic('hand');
    await settle(1000);
    event([{ kind: 'matchOver', outcome: 'won' }], performance.now() + 500);
    await settle(800);
    const sting = effects().find((n) => soundOf(n) === 'matchWon')!;
    const left = ctxTime(performance.now());
    backgroundMusic('menu');
    event([{ kind: 'seatFill' }]);
    await settle();
    const menu = loops().at(-1)!;
    expect(fileOf(menu)).toBe('menu');
    expect(menu.startedAt).toBeCloseTo(left, 2);
    expect(startsOf('seat_fill')).toEqual([expect.closeTo(left, 2)]);
    expect(gainAt(musicBus(), left + 0.5)).toBeCloseTo(1, 1);
    const heard = (t: number) => gainAt(sting.outputs[0], left + t);
    expect([heard(0), heard(0.6)]).toEqual([expect.closeTo(1, 2), expect.closeTo(0, 1)]);
    expect(heard(0.15)).toBeGreaterThan(0.2);
    expect(sting.stoppedAt).toBeCloseTo(left + 0.6, 2);
  });

  it('a win left for the menu, with the app put away mid-sting, comes back to one loop', async () => {
    await freshMusic();
    backgroundMusic('hand');
    await settle(1000);
    event([{ kind: 'matchOver', outcome: 'won' }]);
    await settle(300);
    backgroundMusic('menu');
    await settle(100);
    appStateHandler()('background');
    await settle(5000);
    appStateHandler()('active');
    await settle(2000);
    const now = ctxTime(performance.now());
    expect(loops().filter((n) => (n.stoppedAt ?? Infinity) > now && gainAt(n.outputs[0], now) > 0.01).map(fileOf)).toEqual(['menu']);
  });

  it('a vote cue arriving over a sting starts when the sting ends, and over none starts at once', async () => {
    const at = performance.now() + 500;
    event([{ kind: 'roundOver', outcome: 'lost' }], at);
    await settle();
    event([{ kind: 'seatFill' }]);
    await settle();
    expect(startsOf('seat_fill')).toEqual([expect.closeTo(ctxAt(at) + STING_S, 3)]);
    await settle(3000);
    event([{ kind: 'roomFull' }]);
    await settle();
    expect(startsOf('room_full')).toEqual([expect.closeTo(ctxAt(performance.now()), 1)]);
  });

  it('an event given a time already past starts nothing, and never plays late', async () => {
    event([{ kind: 'landing', cards: 1, bomb: false, mine: true }], performance.now() - 100);
    await settle();
    expect(effects()).toEqual([]);
  });

  it('the match haptic leads its sting by 300 ms, and the sting is in the engine at once', async () => {
    const at = performance.now() + 1000;
    event([{ kind: 'matchOver', outcome: 'won' }], at);
    await settle();
    expect(startsOf('matchWon')).toEqual([expect.closeTo(ctxAt(at), 3)]);
    await settle(1000);
    expect(hapticCalls()).toEqual([
      { type: 'impactMedium', at: expect.closeTo(at - 300, 0) },
      { type: 'notificationSuccess', at: expect.closeTo(at, 0) },
    ]);
    // An async act() leaves a faked queueMicrotask of its own, which getTimerCount() counts.
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('sound volume 0 and haptics off leave nothing behind an event', async () => {
    setSoundVolume(0);
    setHapticsEnabled(false);
    event([{ kind: 'landing', cards: 4, bomb: true, mine: true }]);
    startLandingPulses({ cards: 4, bomb: true, mine: true });
    uiFeedback('selection');
    uiFeedback('seatFill');
    await settle(1000);
    expect(effects()).toEqual([]);
    expect(haptics()).toEqual([]);
  });

  it('haptics off silences the haptic, not the sound', async () => {
    setHapticsEnabled(false);
    event([{ kind: 'select' }]);
    await settle();
    expect(sounds()).toEqual(['select']);
    expect(haptics()).toEqual([]);
  });

  it('a landing sounds through event and pulses only through startLandingPulses', async () => {
    event([{ kind: 'landing', cards: 1, bomb: false, mine: true }]);
    await settle();
    expect([sounds(), haptics()]).toEqual([['play'], []]);
    startLandingPulses({ cards: 1, bomb: false, mine: true });
    await settle();
    expect(haptics()).toEqual(['impactLight']);
  });

  it('the clock is felt now and its ticks end on the deadline', async () => {
    const now = performance.now();
    clockRunningOut(now + 5000);
    await settle(5);
    expect(startsOf('clockRunningOut')).toEqual([expect.closeTo(ctxAt(now + 5000) - STING_S, 2)]);
    expect(hapticCalls()).toEqual([{ type: 'impactMedium', at: expect.closeTo(now, 0) }]);
  });

  it('silencing the clock stops its voice now, and says whether it had yet to start', async () => {
    clockRunningOut(performance.now() + 5000);
    await settle(4500);
    expect(silence('clockRunningOut')).toBe(false);
    expect(effects()[0].stoppedAt).toBeCloseTo(ctxTime(performance.now()), 3);
  });

  it('a clock silenced before its ticks leaves nothing to mask what sounds when they were due', async () => {
    clockRunningOut(performance.now() + 5000);
    await settle(1000);
    expect(silence('clockRunningOut')).toBe(true);
    await settle(3010);
    event([{ kind: 'pass' }]);
    await settle();
    expect(sounds()).toEqual(['pass']);
  });

  it('a cue sent ahead is taken back, whether still queued or already in the engine; one sounding plays out', async () => {
    event([{ kind: 'exchange' }], performance.now() + 1000);
    await settle();
    withdraw('exchange');
    event([{ kind: 'deal' }], performance.now() + 1000);
    withdraw('deal');
    event([{ kind: 'exchange' }]);
    await settle();
    withdraw('exchange');
    await settle(1500);
    expect(sounds()).toEqual(['exchange']);
    expect(effects()[0].stoppedAt).toBeUndefined();
  });

  it('a count taken back stops every tick that has yet to start, and no other', async () => {
    event([{ kind: 'count', ms: 500, points: 6 }], performance.now() + 700);
    await settle(400);
    const now = ctxTime(performance.now());
    const ticks = effects();
    const [sounded, ahead] = [ticks.filter((n) => n.startedAt! <= now), ticks.filter((n) => n.startedAt! > now)];
    expect([sounded.length, ahead.length].every((n) => n > 0)).toBe(true);
    withdraw('count');
    expect(ahead.every((n) => n.stoppedAt !== undefined)).toBe(true);
    expect(sounded.every((n) => n.stoppedAt === undefined)).toBe(true);
  });

  it('a straight whose landing yields takes the climb to it back as well', async () => {
    const at = performance.now() + 700;
    event([{ kind: 'landing', cards: 5, bomb: false, mine: false, stepMs: 60 }], at);
    await settle();
    expect(effects().length).toBeGreaterThan(2);
    const climb = effects();
    event([{ kind: 'roundOver', outcome: 'won' }], at);
    await settle();
    expect(climb.every((n) => n.stoppedAt !== undefined)).toBe(true);
  });

  it('music plays the track the route asks for, once', async () => {
    await freshMusic();
    backgroundMusic('menu');
    await settle();
    expect(loops().map(fileOf).filter((f) => f === 'menu')).toHaveLength(1);
    expect(fileOf(loops().at(-1)!)).toBe('menu');
  });
});
