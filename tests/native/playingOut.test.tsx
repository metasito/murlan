// tests/native/playingOut.test.tsx — offline, once no human holds a card the bots play the round out
// quicker (docs/product/GAME-RULES.md § Decisions, "The turn clock"), each once the throw before it has landed.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { AppState } from 'react-native';
import { moveApp } from './helpers/appState';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

import GameScreen from '@/app/game';
import { useGameTable } from '@/context/GameContext';
import { BOT_THINK_MS, PLAYING_OUT_THINK_MS } from '@/lib/game/turnSchedule';
import { buildCombination, type Card, type GameState, type Player } from '@/lib/game/gameEngine';
import { GATE_WATCHDOG_MS } from '@/lib/timeline/gateWatchdog';
import { t } from '@/lib/i18n';
import { Motion } from '@/lib/theme';
import { aThreePlayed, state } from '../support/game';
import { setStoredMotion } from './harness/env';
import { offlineSave, renderAppHook } from './harness/renderApp';

const FRAME = 16;
const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const hidden = { includeHiddenElements: true };

const c = (rank: Card['rank']): Card => ({ id: `${rank}_spades`, rank, suit: 'spades', isJoker: false });
const seat = (i: number, hand: Card[], type: Player['type'] = 'bot', team?: 'A' | 'B'): Player => ({ id: `player_${i}`, name: ['Ana', 'Luan', 'Besnik', 'Gent'][i], hand, type, team }) as Player;

/** Ana leads her last card; every bot after her holds two that beat it, so each of them answers. */
const LAST_CARD: GameState = state({
  players: [seat(0, [c('4')]), seat(1, [c('J'), c('Q')]), seat(2, [c('9'), c('10')]), seat(3, [c('7'), c('8')])].map((p, i) => (i === 0 ? { ...p, type: 'human' as const } : p)),
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 1, kind: 'pass', seat: 1, closedTrick: true },
});

/** Ana out, Gent to answer Luan's queen with nothing that beats it: his pass closes the trick. */
const TRICK_CLOSES: GameState = {
  ...LAST_CARD,
  players: [{ ...seat(0, [], 'human'), finishPosition: 1 }, seat(1, [c('5'), c('6'), c('K')]), { ...seat(2, []), finishPosition: 2 }, seat(3, [c('7'), c('8'), c('9')])],
  finishingOrder: ['player_0', 'player_2'],
  currentTurnIndex: 3,
  lastPlayedCombination: buildCombination([c('Q')]),
  lastPlayedBy: 1,
  lastMove: { seq: 1, kind: 'play', seat: 1 },
};

type View = Awaited<ReturnType<typeof mount>>;
const mount = (table: GameState) =>
  renderAppHook(useGameTable, {
    offline: offlineSave(table, { length: 'match' }),
    wrap: (probe) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        {probe}
        <GameScreen />
      </SafeAreaProvider>
    ),
  });

const seqOf = (view: View) => view.result.current.gameState!.lastMove.seq;
const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
/** Frame by frame, how long until the next move commits; a move that never comes fails. */
async function nextMove(view: View): Promise<number> {
  const from = seqOf(view);
  for (let ms = 0; ms < 2 * BOT_THINK_MS; ms += FRAME) {
    if (seqOf(view) > from) return ms;
    await wait(FRAME);
  }
  throw new Error(`no move within ${2 * BOT_THINK_MS} ms of move ${from}`);
}
const lead = async (view: View, id = '4_spades') => {
  await act(async () => void view.result.current.playCards([id]));
};
/** No frame is drawn, as in an app in the background; returns what draws them again. */
function holdFrames() {
  const held: FrameRequestCallback[] = [];
  const spy = jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => held.push(frame));
  return () => {
    spy.mockRestore();
    held.forEach((frame) => requestAnimationFrame(frame));
  };
}
const toggleMenu = () => act(async () => void fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'), hidden)));

/** Past the longest quick turn, a throw and its landing included, and well short of an ordinary one. */
const QUICK_MS = BOT_THINK_MS / 2;
/** A quick throw is this far from touching at the very least, its easing run most of the way. */
const QUICK_CONTACT_MS = Motion.throw.catchUpCard / 2;

describe('bots playing a round out', () => {
  let was: typeof AppState.currentState;
  beforeEach(async () => {
    was = AppState.currentState;
    jest.useFakeTimers();
    await setStoredMotion('off');
  });
  afterEach(() => {
    AppState.currentState = was;
    jest.useRealTimers();
  });

  it("answers each other quickly once the human's last card is down, waiting out each throw first", async () => {
    const view = await mount(LAST_CARD);
    await lead(view);
    expect(await nextMove(view)).toBeGreaterThan(QUICK_MS);
    const gaps = [await nextMove(view), await nextMove(view)];
    await view.unmount();

    await setStoredMotion('on');
    const still = await mount(LAST_CARD);
    await lead(still);
    await nextMove(still);
    const thinking = await nextMove(still);
    await still.unmount();

    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(thinking + QUICK_CONTACT_MS);
      expect(gap).toBeLessThan(QUICK_MS);
    }
  });

  it('keeps the ordinary pace while the human still holds a card', async () => {
    const still = { ...LAST_CARD, players: LAST_CARD.players.map((p, i) => (i === 0 ? { ...p, hand: [c('4'), c('3')] } : p)) };
    const view = await mount(still);
    await lead(view);
    expect(await nextMove(view)).toBeGreaterThanOrEqual(BOT_THINK_MS - FRAME);
    expect(await nextMove(view)).toBeGreaterThanOrEqual(BOT_THINK_MS - FRAME);
    await view.unmount();
  });

  it('keeps the ordinary pace at a shared device until its last human is out', async () => {
    const shared = { ...LAST_CARD, players: LAST_CARD.players.map((p, i) => (i === 1 ? { ...p, type: 'human' as const } : p)) };
    const view = await mount(shared);
    await act(async () => void fireEvent.press(screen.getByTestId('confirm-accept')));
    await lead(view);
    expect(await nextMove(view)).toBeGreaterThanOrEqual(BOT_THINK_MS - FRAME);
    await view.unmount();
  });

  it("plays out a team's round too, the human's partner still in", async () => {
    const teams: GameState = { ...LAST_CARD, gameMode: 'teams', players: LAST_CARD.players.map((p, i) => ({ ...p, team: i % 2 === 0 ? 'A' : 'B' }) as Player) };
    const view = await mount(teams);
    await lead(view);
    await nextMove(view);
    expect(await nextMove(view)).toBeLessThan(QUICK_MS);
    await view.unmount();
  });

  it('resumes a saved round quickly when the human was already out of it', async () => {
    const view = await mount(TRICK_CLOSES);
    expect(await nextMove(view)).toBeLessThan(QUICK_MS);
    await view.unmount();
  });

  it("gives a taken trick longer than a pass that closes nothing before the lead", async () => {
    const view = await mount(TRICK_CLOSES);
    const closing = await nextMove(view);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ kind: 'pass', closedTrick: true });
    const held = await nextMove(view);
    expect(held).toBeGreaterThan(closing);
    expect(held).toBeLessThan(BOT_THINK_MS);
    await view.unmount();
  });

  it("names the seat on move from the landing until it moves, not only as it does", async () => {
    const view = await mount(LAST_CARD);
    await lead(view);
    await nextMove(view);
    await nextMove(view);
    const from = seqOf(view);
    const named = () => screen.queryAllByLabelText(t('gameTable.a11yTurnOf', { name: 'Luan' }), hidden).length > 0;
    let shown = 0;
    while (seqOf(view) === from) {
      await wait(FRAME);
      if (seqOf(view) === from && named()) shown += FRAME;
    }
    expect(shown).toBeGreaterThanOrEqual(PLAYING_OUT_THINK_MS.play - 2 * FRAME);
    await view.unmount();
  });

  it('waits behind the open menu, and goes on at the quick pace once it closes', async () => {
    const view = await mount(TRICK_CLOSES);
    await toggleMenu();
    await wait(BOT_THINK_MS * 3);
    expect(seqOf(view)).toBe(1);
    await toggleMenu();
    expect(await nextMove(view)).toBeLessThan(QUICK_MS);
    await view.unmount();
  });

  it('holds while the app is in the background with a throw undrawn, and plays on from it on return', async () => {
    const view = await mount(LAST_CARD);
    await lead(view);
    await nextMove(view);
    await moveApp('background');
    const drawAgain = holdFrames();
    const left = seqOf(view);
    // In steps: React draws nothing until an `act` ends, so one long one would hold the bots by itself.
    for (let ms = 0; ms < GATE_WATCHDOG_MS * 2; ms += BOT_THINK_MS / 2) await wait(BOT_THINK_MS / 2);
    expect(seqOf(view) - left).toBeLessThanOrEqual(1);
    await moveApp('active');
    drawAgain();
    await nextMove(view);
    expect(await nextMove(view)).toBeLessThan(QUICK_MS);
    await view.unmount();
  });
});
