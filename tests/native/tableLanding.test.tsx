// tests/native/tableLanding.test.tsx — what the cloth does under a landing, read off GameTable's own
// render: it dips and the carved suit breathes under any, and a bomb goes further and stamps its word.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@/components/table/burstScene', () => {
  const actual = jest.requireActual<typeof import('@/components/table/burstScene')>('@/components/table/burstScene');
  return { ...actual, landInto: jest.fn(actual.landInto) };
});

import { act, render, type RenderResult } from '@testing-library/react-native';
import { makeMutable, ReduceMotion, ReducedMotionConfig } from 'react-native-reanimated';
import { landInto } from '@/components/table/burstScene';
import { BombFlash } from '@/components/table/bombFlash';
import { NO_LANDING } from '@/components/table/useFlightClock';
import type { Combination } from '@/lib/game/gameEngine';
import { setScreenShakeEnabled } from '@/lib/screenShake';
import { setReduceFlashes } from '@/lib/accessibility';
import { BombFx } from '@/lib/theme';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setMotion } from './harness/env';
import { bootFeedback } from './helpers/feedback';
import { card, fireLanding, frameOfFirst, farthest, PAIR, tableAfter } from './helpers/landing';

const EIGHTS = (['hearts', 'clubs', 'spades', 'diamonds'] as const).map((suit) => card(`8_${suit}`, '8', suit));
const BOMB: Combination = { type: 'bomb', cards: EIGHTS, strength: 8 };

type Drawn = { opacity?: number; transform?: Record<string, number>[] };
const styleOf = (r: RenderResult, id: string) => getAnimatedStyle(r.getByTestId(id, { includeHiddenElements: true })) as Drawn;
const seen = (r: RenderResult, id: string) => styleOf(r, id).opacity ?? 1;
const turnOf = (r: RenderResult) => parseFloat(String((styleOf(r, 'table-content').transform ?? []).find((t) => 'rotate' in t)?.rotate ?? 0));
const dipOf = (r: RenderResult) => (styleOf(r, 'table-content').transform ?? []).find((t) => 'translateY' in t)?.translateY ?? 0;

/** The most each reaches from the contact frame on, over the second after it. */
async function reactionTo(combo: Combination, { catchUp = false, reduced = false } = {}) {
  const r = await render(
    <>
      <ReducedMotionConfig mode={reduced ? ReduceMotion.Always : ReduceMotion.Never} />
      {tableAfter({ by: 3, combo, catchUp })}
    </>
  );
  await frameOfFirst(r, () => farthest(r) <= 1);
  const most = { dip: 0, turn: 0, light: 0, word: 0 };
  for (let ms = 0; ms < 1000; ms += 16) {
    await act(async () => void jest.advanceTimersByTime(16));
    most.dip = Math.max(most.dip, Math.abs(dipOf(r)));
    most.turn = Math.max(most.turn, Math.abs(turnOf(r)));
    most.light = Math.max(most.light, seen(r, 'suit-light'));
    most.word = Math.max(most.word, seen(r, 'bomb-word'));
  }
  await act(async () => void jest.advanceTimersByTime(2000));
  const rest = { dip: Math.abs(dipOf(r)), turn: Math.abs(turnOf(r)), light: seen(r, 'suit-light'), word: seen(r, 'bomb-word') };
  await r.unmount();
  return { most, rest };
}

const STILL = { dip: 0, turn: 0, light: 0, word: 0 };

describe('a landing on the cloth', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await setMotion('off');
    await bootFeedback();
  });
  afterEach(async () => {
    await act(async () => setScreenShakeEnabled(true));
    jest.useRealTimers();
  });

  it('dips the table and lets the suit breathe under a pair, with no word, and comes back to rest', async () => {
    const { most, rest } = await reactionTo(PAIR);
    expect(most.dip).toBeGreaterThan(0);
    expect(most.light).toBeGreaterThan(0);
    expect(most.word).toBe(0);
    expect(rest).toEqual(STILL);
  });

  it('goes further under a bomb and stamps its word', async () => {
    const pair = await reactionTo(PAIR);
    const bomb = await reactionTo(BOMB);
    expect(bomb.most.dip).toBeGreaterThan(2 * pair.most.dip);
    expect(pair.most.turn).toBe(0);
    expect(bomb.most.turn).toBeGreaterThan(0);
    expect(bomb.most.light).toBeGreaterThan(pair.most.light);
    expect(bomb.most.word).toBe(1);
    expect(bomb.rest).toEqual(STILL);
  });

  it('stamps a royal straight with its own word', async () => {
    const royal: Combination = { type: 'royal_straight', cards: (['5', '6', '7', '8', '9'] as const).map((rank) => card(`${rank}_spades`, rank, 'spades')), strength: 9 };
    const r = await render(tableAfter({ by: 3, combo: royal }));
    await frameOfFirst(r, () => farthest(r) <= 1);
    await act(async () => void jest.advanceTimersByTime(600));
    expect(seen(r, 'royal-word')).toBe(1);
    expect(r.queryByTestId('bomb-word', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it('keeps only the word under reduced motion', async () => {
    await setMotion('on');
    const { most } = await reactionTo(BOMB, { reduced: true });
    expect(most).toEqual({ dip: 0, turn: 0, light: 0, word: 1 });
  });

  it('holds the table still with screen shake off, and still lights a bomb', async () => {
    await act(async () => setScreenShakeEnabled(false));
    const { most } = await reactionTo(BOMB);
    expect(most.dip).toBe(0);
    expect(most.light).toBeGreaterThan(0);
  });

  it('sets off nothing for a play caught up on after a reconnect', async () => {
    const { most } = await reactionTo(BOMB, { catchUp: true });
    expect(most.light).toBe(0);
    expect(most.word).toBe(0);
  });

  it('throws its dust once, round the cards, as they touch', async () => {
    const thrown = jest.mocked(landInto);
    thrown.mockClear();
    const r = await render(tableAfter({ by: 3, combo: PAIR }));
    const { frame, drawn } = await frameOfFirst(r, () => thrown.mock.calls.length > 0);
    expect(drawn[frame]).toBeLessThanOrEqual(1);
    expect(drawn[frame - 1]).toBeGreaterThan(1);
    await act(async () => void jest.advanceTimersByTime(1000));
    expect(thrown).toHaveBeenCalledTimes(1);
    const { x, cards } = thrown.mock.calls[0][1];
    expect(cards).toBe(2);
    expect(x).toBeGreaterThan(300);
    expect(x).toBeLessThan(560);
    await r.unmount();
  });

  it.each<[string, 'on' | 'off', boolean]>([
    ['a play caught up on', 'off', true],
    ['reduced motion', 'on', false],
  ])('throws none for %s', async (_, motion, catchUp) => {
    const thrown = jest.mocked(landInto);
    thrown.mockClear();
    await setMotion(motion);
    await reactionTo(BOMB, { catchUp, reduced: motion === 'on' });
    expect(thrown).not.toHaveBeenCalled();
  });

  it('flashes once for bombs that land within a second of each other, and never under reduced motion', async () => {
    const landing = makeMutable(NO_LANDING);
    const flash = <BombFlash at={{ x: 100, y: 100 }} tint="#FFFFFF" landing={landing} />;
    const r = await render(flash);
    const lands = async (after: number) => {
      await act(async () => void jest.advanceTimersByTime(after));
      await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb' }));
      await act(async () => void jest.advanceTimersByTime(32));
      return seen(r, 'bomb-flash');
    };
    expect(await lands(0)).toBeGreaterThan(0.5);
    expect(await lands(BombFx.flashMs + 100)).toBe(0);
    expect(await lands(BombFx.flashGapMs)).toBeGreaterThan(0.5);
    await setMotion('on');
    await r.rerender(flash);
    expect(await lands(2 * BombFx.flashGapMs)).toBe(0);
    // Apart from motion: full animation with flashes reduced still never flashes.
    await setMotion('off');
    await act(async () => setReduceFlashes(true));
    await r.rerender(flash);
    expect(await lands(2 * BombFx.flashGapMs)).toBe(0);
    await act(async () => setReduceFlashes(false));
    await r.rerender(flash);
    expect(await lands(2 * BombFx.flashGapMs)).toBeGreaterThan(0.5);
    await r.unmount();
  });
});
