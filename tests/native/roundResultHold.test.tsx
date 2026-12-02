// tests/native/roundResultHold.test.tsx — offline, the round's result stays open, headed by where the
// viewer finished, until a tap moves on; a tap while it still counts in only settles it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';
import { touch } from './harness/touch';
import { GameTable } from '@/components/GameTable';
import { setMotionPreference } from '@/lib/accessibility';
import { SettingsProvider } from '@/context/SettingsContext';
import { roundEndingOnsets } from '@/lib/timeline/roundEnding';
import type { GameState, Player } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};
const noop = () => {};
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const seat = (i: number): Player => ({ id: `player_${i}`, name: `P${i}`, hand: [], type: i === 0 ? 'human' : 'bot' });
const ended = (order: string[]): GameState => ({
  players: [0, 1, 2, 3].map(seat),
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: true,
  finishingOrder: order,
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
});
const FIRST = ['player_0', 'player_1', 'player_2', 'player_3'];
const LAST = ['player_1', 'player_2', 'player_3', 'player_0'];
const { gains, close } = roundEndingOnsets(4);
const LONG_AFTER = 20_000;
const HIDDEN = { includeHiddenElements: true };

function table(onContinue: (() => void) | null, order = FIRST, extra: Partial<React.ComponentProps<typeof GameTable>> = {}) {
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable
        gameState={ended(order)}
        viewerSeat={0}
        placementPoints={{ player_0: 3, player_1: 2, player_2: 1, player_3: 0 }}
        matchScore={{ scores: { player_0: 10, player_1: 4, player_2: 2, player_3: 1 }, target: 21 }}
        onPlay={noop}
        onPass={noop}
        onQuit={noop}
        onExchangeGive={noop}
        onRoundLanded={noop}
        roundResult={onContinue ? { onContinue } : undefined}
        {...extra}
      />
    </SafeAreaProvider>
  );
}
const panelOpen = () => Number(getAnimatedStyle(screen.getByTestId('score-pill-panel', HIDDEN)).opacity);
const tapTable = () => touch(screen.getByTestId('pile-area', HIDDEN));

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  setMotionPreference('system');
});

describe('the round result, held offline', () => {
  it('stays open on the standings, headed by where the viewer finished, with no tap', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(LONG_AFTER);
    expect(panelOpen()).toBe(1);
    expect(screen.getAllByText('You finished 1st', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Tap to continue', HIDDEN).length).toBeGreaterThan(0);
    expect(onContinue).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('counts the points won and the new total with the viewer\'s row of the standings', async () => {
    const view = await render(table(jest.fn()));
    const cell = (id: string) => screen.getByTestId(id, HIDDEN).props.children;
    await advance(gains[0] - 50);
    expect([cell('round-result-gain'), cell('round-result-total')]).toEqual(['+0', '7']);
    await advance(close);
    expect([cell('round-result-gain'), cell('round-result-total')]).toEqual(['+3', '10']);
    expect(screen.getByTestId('round-result-trophy', HIDDEN)).toBeTruthy();
    await view.unmount();
  });

  it('draws no play chip once the round is over', async () => {
    const view = await render(table(jest.fn()));
    await advance(close);
    expect(getAnimatedStyle(screen.getByTestId('notice-hudCombo', HIDDEN)).opacity).toBe(0);
    await view.unmount();
  });

  it('names a last place as such, with no medal', async () => {
    const view = await render(table(jest.fn(), LAST));
    await advance(close);
    expect(screen.queryByTestId('round-result-trophy', HIDDEN)).toBeNull();
    expect(screen.getAllByText('You finished 4th', HIDDEN).length).toBeGreaterThan(0);
    await view.unmount();
  });

  it('a tap while it counts in settles it, and the next tap moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(gains[0] - 100);
    await tapTable();
    await advance(16);
    expect(onContinue).not.toHaveBeenCalled();
    expect(panelOpen()).toBe(1);
    await tapTable();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('a touch a control takes is not a continue: the menu knob, the score pill, the open settings', async () => {
    const onContinue = jest.fn();
    const view = await render(<SettingsProvider>{table(onContinue)}</SettingsProvider>);
    await advance(close);
    await touch(screen.getByTestId('score-pill', HIDDEN));
    const knob = screen.getByRole('button', { name: 'Settings', ...HIDDEN });
    await touch(knob);
    await fireEvent.press(knob);
    await touch(screen.getByTestId('settings-rows', HIDDEN));
    expect(onContinue).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('a tap that closes the opened score panel is spent on that, and the next one moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(LONG_AFTER);
    await fireEvent.press(screen.getByTestId('score-pill', HIDDEN));
    await tapTable();
    expect(onContinue).not.toHaveBeenCalled();
    await tapTable();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it.each([2, 3, 4])('of %i seats, strikes the viewer a medal in every place but the last', async (seats) => {
    const all = FIRST.slice(0, seats);
    for (let place = 1; place <= seats; place++) {
      const rest = all.slice(1);
      const order = [...rest.slice(0, place - 1), 'player_0', ...rest.slice(place - 1)];
      const state = { ...ended(order), players: ended(order).players.slice(0, seats) };
      const view = await render(table(jest.fn(), order, { gameState: state }));
      await advance(close);
      expect(screen.queryAllByTestId('round-result-trophy', HIDDEN)).toHaveLength(place < seats ? 1 : 0);
      await view.unmount();
    }
  });

  it('a press on the strip while it counts in settles it, and the next press moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    const press = async () => {
      const strip = screen.getByTestId('round-result-continue', HIDDEN);
      await touch(strip);
      await fireEvent.press(strip);
    };
    await advance(gains[0] - 100);
    await press();
    await advance(16);
    expect(onContinue).not.toHaveBeenCalled();
    await press();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('a key or a screen reader, pressing the strip without a touch, moves on even after a spent one', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(gains[0] - 100);
    await tapTable();
    await fireEvent.press(screen.getByTestId('round-result-continue', HIDDEN));
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('the headline itself is a control that moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(close);
    expect(getAnimatedStyle(screen.getByTestId('round-result', HIDDEN)).display).toBe('flex');
    await fireEvent.press(screen.getByRole('button', { name: 'You finished 1st. 3 points this round, 10 in all. Tap to continue', ...HIDDEN }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('under reduced motion it still holds, and one tap moves on', async () => {
    setMotionPreference('on');
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(LONG_AFTER);
    expect(panelOpen()).toBe(1);
    expect(onContinue).not.toHaveBeenCalled();
    await tapTable();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('online, the vote holds it and the headline is there with no tap to continue', async () => {
    const view = await render(
      table(null, FIRST, { onRoundLanded: undefined, roundVote: { voted: false, votes: 0, total: 4, onPress: noop } })
    );
    await advance(LONG_AFTER);
    expect(panelOpen()).toBe(1);
    expect(screen.getAllByText('You finished 1st', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Tap to continue', HIDDEN)).toHaveLength(0);
    expect(screen.queryByTestId('round-result-continue')).toBeNull();
    await view.unmount();
  });
});
