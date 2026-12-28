// tests/native/roundResultHold.test.tsx — offline, the round's result stays open, headed by where the
// viewer finished, until a tap moves on; a tap while it still counts in only settles it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';
import { touch } from './harness/touch';
import { GameTable } from '@/components/GameTable';
import { setMotionPreference } from '@/lib/accessibility';
import { SettingsProvider } from '@/context/SettingsContext';
import { podiumGone, PODIUM_FROM } from '@/components/table/roundPodiumModel';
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
/** How many players have come to stand on the podium. */
const standing = () => screen.queryAllByTestId('podium-portrait', HIDDEN).filter((one) => Number(getAnimatedStyle(one).opacity) === 1).length;
const tapTable = () => touch(screen.getByTestId('pile-area', HIDDEN));

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  setMotionPreference('system');
});

describe('the round result, held offline', () => {
  it('stays up with everybody on the podium, the standings closed, with where the viewer finished said, with no tap', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(LONG_AFTER);
    expect(standing()).toBe(4);
    expect(panelOpen()).toBe(0);
    expect(screen.getAllByLabelText(/^You finished 1st/, HIDDEN).length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('round-result-continue', HIDDEN)).getByText('Next', HIDDEN)).toBeTruthy();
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

  it('stands them in finishing order, each with the points before and after, the winner the tallest', async () => {
    const view = await render(table(jest.fn(), LAST));
    await advance(16);
    await advance(close);
    const widths = screen.getAllByTestId('podium-portrait', HIDDEN).map((one) => Number(StyleSheet.flatten(one.props.style).width));
    expect(widths[0] / widths[1]).toBeCloseTo(1.3);
    expect(new Set(widths.slice(1)).size).toBe(1);
    expect(screen.getAllByTestId('podium-total', HIDDEN).map((one) => one.props.children)).toEqual(['4', '2', '1']);
    expect(screen.getAllByTestId('podium-gain', HIDDEN).map((one) => one.props.children)).toEqual(['+2', '+1', '+0']);
    expect(screen.getByTestId('podium-mine', HIDDEN)).toBeTruthy();
    await view.unmount();
  });

  it("leaves the loser's last cards lying while the last play is read, then slides them away as the first portrait comes", async () => {
    const caught = ended(LAST);
    caught.players[0] = { ...caught.players[0], hand: [{ id: '4_clubs', rank: '4', suit: 'clubs', isJoker: false }] };
    const lies = () => {
      const { opacity, transform } = getAnimatedStyle(screen.getByTestId('hand-slot', HIDDEN)) as { opacity?: number; transform?: { translateY: number }[] };
      return [Number(opacity ?? 1), transform?.[0].translateY ?? 0];
    };
    const view = await render(table(jest.fn(), LAST, { gameState: caught }));
    await advance(PODIUM_FROM - 40);
    expect(screen.getByTestId('hand-card-4_clubs', HIDDEN)).toBeTruthy();
    expect(lies()).toEqual([1, 0]);
    await advance(close);
    expect(lies()[1]).toBeGreaterThan(90);
    await view.unmount();
  });

  it('gives the seats back to their players once the next round is dealt', async () => {
    const view = await render(table(jest.fn()));
    await advance(16);
    await advance(close);
    const seated = () => ['top-seat', 'side-seat-left', 'side-seat-right'].map((id) => Number(getAnimatedStyle(screen.getByTestId(id, HIDDEN)).opacity));
    expect(seated()).toEqual([0, 0, 0]);
    const dealt = { ...ended([]), roundOver: false };
    await act(async () => view.rerender(table(jest.fn(), FIRST, { gameState: dealt, roundResult: undefined })));
    await advance(podiumGone(4, false) - close + 50);
    expect(screen.queryByTestId('round-podium', HIDDEN)).toBeNull();
    expect(['top-seat', 'side-seat-left', 'side-seat-right'].map((id) => getAnimatedStyle(screen.getByTestId(id, HIDDEN)).opacity ?? 1)).toEqual([1, 1, 1]);
    await view.unmount();
  });

  it('reads each player out with their place, what the round gave and the total, in place of their seat, and nobody behind the settings', async () => {
    const view = await render(<SettingsProvider>{table(jest.fn(), LAST)}</SettingsProvider>);
    await advance(16);
    await advance(close);
    const read = () => screen.queryAllByLabelText(/^P1\. Finished 1st\. 2 points this round, 4 in all$/);
    expect(read()).toHaveLength(1);
    expect(screen.queryAllByLabelText(/^P[23]\. Finished/)).toHaveLength(2);
    expect(screen.queryByTestId('side-seat-left')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Settings', ...HIDDEN }));
    expect(read()).toHaveLength(0);
    await view.unmount();
  });

  it('says who lost the connection and who left, as their seats do', async () => {
    const gone = ended(FIRST);
    gone.players[2] = { ...gone.players[2], vacated: true } as Player;
    const view = await render(table(jest.fn(), FIRST, { gameState: gone, disconnectedSeats: { 1: { seconds: 30, resetKey: 'a' } } }));
    await advance(16);
    await advance(close);
    const podium = within(screen.getByTestId('round-podium', HIDDEN));
    expect(podium.getAllByTestId('seat-reconnect-chip', HIDDEN)).toHaveLength(1);
    expect(podium.getAllByTestId('seat-vacated-chip', HIDDEN)).toHaveLength(1);
    await view.unmount();
  });

  it('shows everybody once on their way to the podium and back, the one a spectator watches from too', async () => {
    const watching = (gameState: GameState) => table(null, LAST, { spectating: true, gameState });
    const drawn = (one: Parameters<typeof getAnimatedStyle>[0]) => Number(getAnimatedStyle(one).opacity ?? 1) > 0;
    const seats = () => ['watched-seat', 'side-seat-left', 'top-seat', 'side-seat-right'].filter((id) => drawn(screen.getByTestId(id, HIDDEN))).length;
    const portraits = () => screen.queryAllByTestId('podium-portrait', HIDDEN).filter(drawn).length;
    const counts = async (ms: number) => {
      const seen = new Set<number>();
      for (let at = 0; at < ms; at += 32) {
        await advance(32);
        expect(seats() + portraits()).toBe(4);
        seen.add(portraits());
      }
      return [...seen];
    };
    const view = await render(watching(ended(LAST)));
    await advance(16);
    expect(await counts(close)).toEqual([0, 1, 2, 3, 4]);
    await act(async () => view.rerender(watching({ ...ended([]), roundOver: false })));
    expect((await counts(1500)).at(-1)).toBe(0);
    await view.unmount();
  });

  it('gives way to the way back when the viewer loses the seat, with everybody in their own', async () => {
    const view = await render(table(jest.fn()));
    await advance(16);
    await advance(close);
    const leftTable = { reclaiming: false, onReclaim: noop, onLeave: noop };
    await act(async () => view.rerender(table(null, FIRST, { leftTable })));
    await advance(16);
    expect(screen.queryByTestId('round-podium', HIDDEN)).toBeNull();
    expect(screen.getByTestId('side-seat-left')).toBeTruthy();
    expect(screen.getByTestId('left-table')).toBeTruthy();
    expect(panelOpen()).toBe(0);
    await view.unmount();
  });

  it('names a last place as such, with no medal', async () => {
    const view = await render(table(jest.fn(), LAST));
    await advance(close);
    expect(screen.queryByTestId('round-result-trophy', HIDDEN)).toBeNull();
    expect(screen.getAllByLabelText(/^You finished 4th/, HIDDEN).length).toBeGreaterThan(0);
    await view.unmount();
  });

  it('a tap while it counts in settles it, and the next tap moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(gains[0] - 100);
    await tapTable();
    await advance(16);
    expect(onContinue).not.toHaveBeenCalled();
    expect(standing()).toBe(4);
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

  it('a press on the key while it counts in settles it, and the next press moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    const press = async () => {
      const key = screen.getByTestId('round-result-continue', HIDDEN);
      await touch(key);
      await fireEvent.press(key);
    };
    await advance(gains[0] - 100);
    await press();
    await advance(16);
    expect(onContinue).not.toHaveBeenCalled();
    await press();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('a key or a screen reader, pressing the key without a touch, moves on even after a spent one', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(gains[0] - 100);
    await tapTable();
    await fireEvent.press(screen.getByTestId('round-result-continue', HIDDEN));
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('the key stands once the points are counted, says what the round gave, and moves on', async () => {
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(close);
    expect(getAnimatedStyle(screen.getByTestId('round-onward', HIDDEN)).display).toBe('flex');
    await fireEvent.press(screen.getByRole('button', { name: 'You finished 1st. 3 points this round, 10 in all. Next', ...HIDDEN }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('under reduced motion it still holds, and one tap moves on', async () => {
    setMotionPreference('on');
    const onContinue = jest.fn();
    const view = await render(table(onContinue));
    await advance(LONG_AFTER);
    expect(standing()).toBe(4);
    expect(onContinue).not.toHaveBeenCalled();
    await tapTable();
    expect(onContinue).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('online, the vote holds it, where the viewer finished is said, and the key is the vote', async () => {
    const view = await render(
      table(null, FIRST, { onRoundLanded: undefined, roundVote: { voted: false, votes: 0, total: 4, onPress: noop } })
    );
    await advance(LONG_AFTER);
    expect(standing()).toBe(4);
    expect(screen.getAllByLabelText(/^You finished 1st/, HIDDEN).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('ready-mark-open', HIDDEN)).toHaveLength(4);
    expect(screen.queryByTestId('round-result-continue')).toBeNull();
    await view.unmount();
  });
});
