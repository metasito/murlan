import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from './harness/animatedStyle';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { setMotionPreference } from '@/lib/accessibility';
import { Hold, Motion } from '@/lib/theme';
import { en } from '@/locales/en';
import { FloatSlot, type Float } from '@/components/table/notices/floats';
import { NoticeText, TableNotice } from '@/components/table/TableNotice';
import { noticeRise, noticeTiming } from '@/components/table/noticeModel';
import { createSelectionStore } from '@/components/table/selection';
import { refusalMs } from '@/components/table/floatModel';
import { useTableFloat } from '@/components/table/useTableFloat';
import type { NotificationData } from '@/context/NotificationContext';
import { GameTable } from '@/components/GameTable';
import { buildCombination, type Card, type GameState, type Player } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../support/game';

const PLATE = 'notice-passFloat';
const hidden = { includeHiddenElements: true };
const AT = { x: 200, y: 100 };
const { enter, exit } = Motion.mark;
const hold = Hold.mark;

const REFUSAL = { x: 460, y: 48, w: 236, h: 90 };
const CHOICE = createSelectionStore();
const BETWEEN = { x: 60, y: 240, w: 700, h: 400 };
const slot = (float: Float | null) => <FloatSlot float={float} at={AT} refusal={REFUSAL} choice={CHOICE} between={[BETWEEN]} scale={1} veiled={false} />;
const drawn = () => {
  const style = getAnimatedStyle(screen.getByTestId(PLATE, hidden)) as { opacity?: number; transform?: Record<string, number>[] };
  return { opacity: style.opacity, rise: style.transform?.find((t) => 'translateY' in t)?.translateY };
};
const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const liveRegion = () => {
  const regions = screen.getAllByRole('text', hidden).filter((n) => n.props.accessibilityLiveRegion === 'polite');
  expect(regions).toHaveLength(1);
  return regions[0];
};

beforeEach(async () => {
  jest.useFakeTimers();
  await act(async () => setMotionPreference('off'));
});
afterEach(async () => {
  await act(async () => setMotionPreference('system'));
  jest.useRealTimers();
});

describe('the float slot', () => {
  it('rises and fades in over 100 ms, holds 1000 ms, fades out over 100 ms, and stays out', async () => {
    const r = await render(slot({ id: 1, kind: 'pass' as const, text: 'Passo', live: true }));
    expect(drawn()).toEqual({ opacity: 0, rise: noticeRise(1, false) });
    await advance(enter + 16);
    expect(drawn()).toEqual({ opacity: 1, rise: 0 });
    await advance(hold - 32);
    expect(drawn().opacity).toBe(1);
    await advance(exit + 48);
    expect(drawn().opacity).toBe(0);
    await advance(5000);
    expect(drawn().opacity).toBe(0);
    await r.unmount();
  });

  it('holds a note for as long as it says, speaks its title before its words, and says when it has gone', async () => {
    const note = { type: 'game_info' as const, title: 'While you were away', hold: 4000 };
    const gone = jest.fn();
    const r = await render(
      <FloatSlot float={{ id: 1, kind: 'note', text: '+3 pts', live: true, note }} at={AT} refusal={REFUSAL} choice={CHOICE} between={[BETWEEN]} onNoteGone={gone} scale={1} veiled={false} />
    );
    // `getAnimatedStyle` walks every style value and trips on the undefined `height` of a plate sized by `minHeight`.
    const opacity = () => (screen.getByTestId('notice-tableNote', hidden).props.jestAnimatedStyle as { value: { opacity?: number } }).value.opacity;
    expect(liveRegion().props.accessibilityLabel).toBe('While you were away. +3 pts');
    await advance(enter + note.hold - 16);
    expect(opacity()).toBe(1);
    expect(gone).not.toHaveBeenCalled();
    await advance(exit + 48);
    expect(opacity()).toBe(0);
    expect(gone).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('leaves the standings their place while they are open, and is read once they close', async () => {
    const float: Float = { id: 1, kind: 'note', text: '+3 pts', live: true, note: { type: 'game_info', title: 'While you were away', hold: 4000 } };
    const gone = jest.fn();
    const at = (hushed: boolean) => <FloatSlot float={float} at={AT} refusal={REFUSAL} choice={CHOICE} between={[BETWEEN]} hushed={hushed} onNoteGone={gone} scale={1} veiled={false} />;
    const r = await render(at(true));
    await advance(5000);
    expect(screen.queryByTestId('notice-tableNote', hidden)).toBeNull();
    expect(gone).not.toHaveBeenCalled();
    await r.rerender(at(false));
    expect(screen.getByTestId('notice-tableNote', hidden)).toBeTruthy();
    await advance(enter + 4000 + exit + 48);
    expect(gone).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('a second float replaces the first and restarts its life, under the same live region', async () => {
    const r = await render(slot({ id: 1, kind: 'pass' as const, text: 'Passo', live: true }));
    await advance(enter + hold / 2);
    const region = liveRegion();

    await r.rerender(slot({ id: 2, kind: 'pass' as const, text: 'Passo', live: true }));
    expect(screen.getAllByTestId(PLATE, hidden)).toHaveLength(1);
    expect(drawn().opacity).toBe(0);
    await advance(enter + hold - 16);
    expect(drawn().opacity).toBe(1);
    expect(liveRegion()).toBe(region);
    await r.unmount();
  });

  it('keeps its live region mounted with no float up, and the plate is never a stop of its own', async () => {
    const r = await render(slot(null));
    const region = liveRegion();
    expect(screen.queryByTestId(PLATE, hidden)).toBeNull();

    await r.rerender(slot({ id: 1, kind: 'pass' as const, text: 'Passo', live: true }));
    await advance(enter);
    expect(liveRegion()).toBe(region);
    expect(region.props.accessibilityLabel).toBe('Passo');
    expect(screen.queryByTestId(PLATE)).toBeNull();
    expect(screen.getByTestId(PLATE, hidden)).toBeTruthy();
    await r.unmount();
  });

  it('a float gone quiet keeps its life but empties the region, and lifting a veil reads nothing back', async () => {
    const quiet = { id: 1, kind: 'pass' as const, text: 'Passo', live: false };
    const r = await render(slot({ ...quiet, live: true }));
    await advance(enter + hold / 2);
    await r.rerender(slot(quiet));
    expect(drawn().opacity).toBe(1);
    expect(liveRegion().props.accessibilityLabel).toBe('');

    await r.rerender(<FloatSlot float={quiet} at={AT} refusal={REFUSAL} choice={CHOICE} between={[BETWEEN]} scale={1} veiled />);
    await r.rerender(slot(quiet));
    await advance(16);
    expect(liveRegion().props.accessibilityLabel).toBe('');
    await r.unmount();
  });

  it('the same words under a new float are said again: the region empties for a tick first', async () => {
    const r = await render(slot({ id: 1, kind: 'reject', text: 'carta troppo bassa', live: true }));
    await advance(16);
    expect(liveRegion().props.accessibilityLabel).toBe('carta troppo bassa');
    await r.rerender(slot({ id: 2, kind: 'reject', text: 'carta troppo bassa', live: true }));
    expect(liveRegion().props.accessibilityLabel).toBe('');
    await advance(16);
    expect(liveRegion().props.accessibilityLabel).toBe('carta troppo bassa');
    await r.unmount();
  });

  it('a refusal is read for as long as its words take, and goes the moment the choice is another', async () => {
    const said = jest.fn();
    const choice = createSelectionStore({ mode: 'play', ids: ['a'], held: ['a', 'b'] });
    const text = 'Play the same type of combination, or pass';
    const refused = <FloatSlot float={{ id: 1, kind: 'reject', text, live: true }} at={AT} refusal={REFUSAL} choice={choice} between={[BETWEEN]} onSaid={said} scale={1} veiled={false} />;
    const r = await render(refused);
    await advance(enter + refusalMs(text) - 32);
    await act(async () => choice.set({ ...choice.get() }));
    expect(said).not.toHaveBeenCalled();
    await advance(exit + 64);
    expect(said).toHaveBeenCalledTimes(1);
    await r.unmount();

    said.mockClear();
    const again = await render(refused);
    await advance(enter + 16);
    await act(async () => choice.set({ ...choice.get(), ids: ['a', 'b'] }));
    expect(said).toHaveBeenCalledTimes(1);
    await again.rerender(<FloatSlot float={{ id: 1, kind: 'reject', text, live: true, over: true }} at={AT} refusal={REFUSAL} choice={choice} between={[BETWEEN]} onSaid={said} scale={1} veiled={false} />);
    expect(screen.queryByTestId('notice-rejectFloat', hidden)).toBeNull();
    await again.unmount();
  });

  it('a refusal with no place on the cloth is heard and not drawn: the key says it', async () => {
    const r = await render(<FloatSlot float={{ id: 1, kind: 'reject', text: 'Too low', live: true }} at={AT} refusal={null} choice={CHOICE} between={[BETWEEN]} scale={1} veiled={false} />);
    await advance(16);
    expect(liveRegion().props.accessibilityLabel).toBe('Too low');
    expect(screen.queryByTestId('notice-rejectFloat', hidden)).toBeNull();
    await r.unmount();
  });

  it('a float that is not shown never comes in', async () => {
    const r = await render(
      <TableNotice kind="passFloat" tone="neutral" scale={1} shown={false}>
        <NoticeText>Passo</NoticeText>
      </TableNotice>,
    );
    await advance(enter);
    expect(drawn().opacity).toBe(0);
    await r.unmount();
  });
});

const card = (id: string, rank: Card['rank']): Card => ({ id, rank, suit: 'spades', isJoker: false });
const seat = (i: number, name: string): Player => ({
  id: `player_${i}`,
  name,
  hand: [card(`3_${i}`, '3'), card(`4_${i}`, '4')],
  type: 'human',
});
/** Besi played; the turn runs down from seat 1, so Ana (0) answers first. */
const LED: GameState = {
  players: ['Ana', 'Besi', 'Cimi', 'Drin'].map((n, i) => seat(i, n)),
  currentTurnIndex: 0,
  lastPlayedCombination: buildCombination([card('5_hearts', '5')]),
  lastPlayedBy: 1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 1, kind: 'play', seat: 1 },
};
const METRICS = { frame: { x: 0, y: 0, width: 874, height: 402 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const noop = () => {};
const table = (state: GameState, viewerSeat: number, spectating = false) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable gameState={state} viewerSeat={viewerSeat} spectating={spectating} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
  </SafeAreaProvider>
);
const floats = () => screen.queryAllByTestId(PLATE, hidden).length;

describe('the table puts up the viewer’s own pass', () => {
  const passed: GameState = { ...LED, currentTurnIndex: 3, passCount: 1, lastMove: { seq: 2, kind: 'pass', seat: 0, closedTrick: false } };

  it('when the viewer passes, and not when another seat does', async () => {
    const r = await render(table(LED, 0));
    expect(floats()).toBe(0);
    await r.rerender(table(passed, 0));
    expect(floats()).toBe(1);
    await r.unmount();

    const other = await render(table(LED, 2));
    await other.rerender(table(passed, 2));
    expect(floats()).toBe(0);
    await other.unmount();
  });

  it('not for a spectator, and not for a table that opens with the pass already made', async () => {
    const r = await render(table(LED, 0, true));
    await r.rerender(table(passed, 0, true));
    expect(floats()).toBe(0);
    await r.unmount();

    const resumed = await render(table(passed, 0));
    expect(floats()).toBe(0);
    await resumed.unmount();
  });

  it('announces every pass: the region empties when play moves on, and the next pass fills it again', async () => {
    const said = async () => {
      await advance(16);
      return screen
        .getAllByRole('text', hidden)
        .filter((n) => n.props.accessibilityLiveRegion === 'polite' && n.props.accessibilityLabel === en['gameShared.passedLabel']).length;
    };
    const drinPlayedTwoPassed = {
      ...LED,
      lastPlayedCombination: buildCombination([card('6_hearts', '6')]),
      lastPlayedBy: 3,
      currentTurnIndex: 0,
      passCount: 2,
      lastMove: { seq: 9, kind: 'pass', seat: 1, closedTrick: false },
    } satisfies GameState;
    const closedByAna: GameState = { ...drinPlayedTwoPassed, lastPlayedCombination: null, currentTurnIndex: 3, passCount: 0, lastMove: { seq: 10, kind: 'pass', seat: 0, closedTrick: true } };
    const r = await render(table(LED, 0));
    await r.rerender(table(passed, 0));
    expect(await said()).toBe(1);
    const watched = { ...passed, watchers: 1 };
    await r.rerender(table(watched, 0));
    expect(await said()).toBe(1);
    await r.rerender(table(drinPlayedTwoPassed, 0));
    expect(await said()).toBe(0);
    await r.rerender(table(closedByAna, 0));
    expect(await said()).toBe(1);
    await r.unmount();
  });

  it('when the viewer’s pass is the one that closes the trick', async () => {
    const lastToAnswer: GameState = { ...LED, currentTurnIndex: 2, passCount: 2, lastMove: { seq: 3, kind: 'pass', seat: 3, closedTrick: false } };
    const closed: GameState = { ...LED, currentTurnIndex: 1, passCount: 0, lastPlayedCombination: null, lastMove: { seq: 4, kind: 'pass', seat: 2, closedTrick: true } };
    const r = await render(table(lastToAnswer, 2));
    await r.rerender(table(closed, 2));
    expect(floats()).toBe(1);
    await r.unmount();
  });
});

describe("a notification's note", () => {
  const AWAY: NotificationData = { type: 'game_info', title: 'While you were away', message: '+3 pts', duration: 4000 };
  const life = (n: NotificationData) => {
    const { enter, exit } = noticeTiming('float', false);
    return enter + n.duration! + exit;
  };
  const hook = (withdrawn: boolean, takeNotice: (n: NotificationData) => void) =>
    renderHook(
      ({ withdrawn }: { withdrawn: boolean }) =>
        useTableFloat({ gameState: LED as never, error: null, autoPassed: 0, withdrawn, viewerSeat: 0, spectating: false, notice: AWAY, takeNotice }),
      { initialProps: { withdrawn } }
    );

  it('stays the queue’s until the note has gone, so the next waits behind it', async () => {
    const take = jest.fn();
    const r = await hook(false, take);
    expect(r.result.current.float).toMatchObject({ kind: 'note', live: true, note: { title: AWAY.title } });
    await advance(2 * life(AWAY));
    expect(r.result.current.float).toMatchObject({ live: false });
    expect(take).not.toHaveBeenCalled();
    await act(async () => r.result.current.noteGone());
    expect(take).toHaveBeenCalledWith(AWAY);
    await r.unmount();
  });

  it('is done with once a later float replaces its note', async () => {
    const take = jest.fn();
    const r = await hook(false, take);
    await act(async () => r.result.current.raise('reject', 'Not that'));
    expect(r.result.current.float).toMatchObject({ kind: 'reject' });
    expect(take).toHaveBeenCalledWith(AWAY);
    await r.unmount();
  });

  it('waits out the opening gate, then is shown and spoken', async () => {
    const take = jest.fn();
    const r = await hook(true, take);
    await advance(2 * life(AWAY));
    expect(r.result.current.float).toBeNull();
    expect(take).not.toHaveBeenCalled();
    await r.rerender({ withdrawn: false });
    expect(r.result.current.float).toMatchObject({ kind: 'note', live: true });
    await r.unmount();
  });
});
