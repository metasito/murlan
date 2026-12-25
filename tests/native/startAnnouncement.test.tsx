// tests/native/startAnnouncement.test.tsx — the announcement of who opens the
// round lives exactly as long as the moment it describes, and holds the table
// while it does (#817).
//
// The owner watched "rotonmeta starts — lost the round" arrive late and still
// be on screen during his *second* turn: it was mounted behind the exchange
// ceremony and then ran its own fixed five seconds, with the game live
// underneath it. So the property to pin is not a duration — it is that the
// table having moved on is enough, on its own, to take the announcement away.
import { describe, it, expect, beforeEach } from '@jest/globals';
import React, { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

const WINDOW = { width: 844, height: 390, scale: 2, fontScale: 1 };
// Reduced motion on throughout: a cue whose only channel is an animation goes
// silent under this preference, and the announcement must still say its piece.
import { GameTable } from '@/components/GameTable';
import type { TurnTimerConfig } from '@/components/turnTimerUi';
import { t, tn } from '@/lib/i18n';
import { NotificationProvider, useNotification, type NotificationCommands } from '@/context/NotificationContext';
import { RANK_SLOTS, type Card, type GameState, type Player } from '@/lib/game/gameEngine';
import { cardSpokenName } from '@/lib/cardNames';
import { activate } from './tapHelpers';
import { setMotion, setWindow } from './harness/env';

const INSETS = { top: 0, left: 47, right: 0, bottom: 21 };
const METRICS = { frame: { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height }, insets: INSETS };

const card = (id: string): Card => ({ id, rank: '3', suit: 'spades', isJoker: false });
const seat = (i: number): Player => ({
  id: `player_${i}`,
  name: `P${i}`,
  hand: [card(`3_${i}`), card(`4_${i}`)],
  type: 'human',
});

/** The round opens with seat 1 to play, because seat 1 lost the last round. */
const OPENER = 1;

/**
 * A round dealt after a lost round has no `openingCard` — only a start-card
 * deal names one — so what says the opening is still to come is the rank
 * tally, which every deal empties and every play writes.
 */
function state(currentTurnIndex: number, cardsPlayed = 0): GameState {
  const playedRanks = Array.from({ length: RANK_SLOTS }, () => 0);
  playedRanks[0] = cardsPlayed;
  return {
    players: [0, 1, 2, 3].map(seat),
    currentTurnIndex,
    lastPlayedCombination: null,
    lastPlayedBy: -1,
    passCount: 0,
    gameMode: 'free_for_all',
    roundOver: false,
    finishingOrder: [],
    openingCard: null,
    lastMove: { seq: 0, kind: 'deal' },
    startReason: { type: 'lost_round', playerIdx: OPENER },
    playedRanks,
  };
}

/** The same round, one play further in. */
const midRound = (currentTurnIndex: number) => state(currentTurnIndex, 1);

const noop = () => {};

function table(gameState: GameState, opts: { viewerSeat?: number; turnTimer?: TurnTimerConfig; exchangeTold?: boolean } = {}) {
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable
        gameState={gameState}
        viewerSeat={opts.viewerSeat ?? 0}
        turnTimer={opts.turnTimer}
        exchangeAnnouncement={opts.exchangeTold === undefined ? undefined : { visible: opts.exchangeTold, data: null, onDismiss: noop }}
        onPlay={noop}
        onPass={noop}
        onQuit={noop}
        onExchangeGive={noop}
      />
    </SafeAreaProvider>
  );
}

/** True when this node is withdrawn from the accessibility tree on either platform. */
const withdrawn = (props: Record<string, unknown>) =>
  props.accessibilityElementsHidden === true ||
  props.importantForAccessibility === 'no-hide-descendants' ||
  props['aria-hidden'] === true;

beforeEach(() => setMotion('on'));

beforeEach(() => setWindow(WINDOW));

describe('the round-opening announcement', () => {
  it('is on screen for the turn it names', async () => {
    const view = await render(table(state(OPENER)));

    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();
    // Under reduced motion, and with nothing animating: the sentence itself is
    // what carries the cue, on a live region of its own rather than on the
    // gate, which no reader may land on.
    const alert = screen.getByRole('alert');
    expect(String(alert.props.accessibilityLabel)).toContain('P1');
    expect(withdrawn(screen.getByTestId('start-reason-gate', { includeHiddenElements: true }).props)).toBe(true);

    await view.unmount();
  });

  it('is gone the moment the table moves past that turn', async () => {
    const view = await render(table(state(OPENER)));
    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();

    // One play later. Nothing about the clock has changed — this is the whole
    // claim: the announcement cannot outlive the turn it announces, however
    // much of its own reading budget is left.
    await view.rerender(table(midRound(OPENER + 1)));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    await view.unmount();
  });

  it('does not come back when the same seat leads again later in the round', async () => {
    const view = await render(table(state(OPENER)));
    await view.rerender(table(midRound(OPENER + 1)));
    // Everyone passes and the lead comes back round. The turn matching again
    // is not the round opening again, and the announcement is spent.
    await view.rerender(table(midRound(OPENER)));

    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();

    await view.unmount();
  });

  // Online the table is never unmounted between rounds — the result board is a
  // modal inside its own overlays slot — so anything the last round spent is
  // still spent when the next one is dealt, and two rounds running can carry
  // the same opener for the same reason.
  it('announces the next round, even when the same seat opens it for the same reason', async () => {
    const view = await render(table(state(OPENER)));
    await view.rerender(table(midRound(OPENER + 1)));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();

    // A fresh deal: nothing played, and the same seat opening for the same
    // reason as last time.
    await view.rerender(table(state(OPENER)));
    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();

    await view.unmount();
  });

  // `startReason` labels the whole round and is never cleared, and the opener
  // takes the lead again every round they win. A table mounted after the
  // opening — an online reload, a rejoin, a resumed offline game — would
  // otherwise cover the felt mid-round with the deal's own news.
  it('stays away on a table mounted after the opening was played', async () => {
    const view = await render(table(midRound(OPENER + 1)));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();

    await view.rerender(table(midRound(OPENER)));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();

    await view.unmount();
  });

  // The hand answers while the exchange is still being told. A gate that came up then took the
  // release of the finger already down on GIOCA, and the play was never sent.
  it('does not come up over a card the viewer has already chosen', async () => {
    const viewer = { viewerSeat: OPENER };
    const view = await render(table(state(OPENER), { ...viewer, exchangeTold: true }));
    const chosen = screen.getAllByLabelText(cardSpokenName(card('any'), t))[0]!;
    await act(async () => { await activate(chosen); });

    await view.rerender(table(state(OPENER), { ...viewer, exchangeTold: false }));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();

    await view.unmount();
  });

  it('comes up after the exchange over a hand nobody has touched', async () => {
    const viewer = { viewerSeat: OPENER };
    const view = await render(table(state(OPENER), { ...viewer, exchangeTold: true }));
    await view.rerender(table(state(OPENER), { ...viewer, exchangeTold: false }));
    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();

    await view.unmount();
  });

  // Withdrawing the table from the reader is half of it; the other half is
  // covering it, and only the gate's own box says whether it does. A layer that
  // paints under the table gates nothing — every card and both buttons stay
  // where a finger can reach them, with nothing else in the suite the wiser.
  it('covers the whole window, over the table rather than under it', async () => {
    const view = await render(table(state(OPENER)));

    const gate = StyleSheet.flatten(
      screen.getByTestId('start-reason-gate', { includeHiddenElements: true }).props.style
    ) as Record<string, number | string>;
    expect(gate.position).toBe('absolute');
    for (const edge of ['top', 'left', 'right', 'bottom'] as const) {
      expect(gate[edge]).toBe(0);
    }

    const tableStyle = StyleSheet.flatten(
      screen.getByTestId('game-table', { includeHiddenElements: true }).props.style
    ) as Record<string, number>;
    expect(Number(gate.zIndex)).toBeGreaterThan(tableStyle.zIndex);

    await view.unmount();
  });

  // A pause the seat cannot see is worse than no pause: the clock the player is
  // charged is the one the deadline's owner keeps, so the client stops its own
  // and leaves a server's alone.
  it('stops a clock this client owns while it holds, and starts it on the way out', async () => {
    const clock: TurnTimerConfig = { seconds: 20, table: 'offline' };
    const view = await render(table(state(OPENER), { turnTimer: clock }));
    // The opener's seat ring: an offline lead has no chip countdown, so the ring is the clock here.
    const rings = () => screen.queryAllByTestId('seat-turn-clock', { includeHiddenElements: true }).length;

    expect(rings()).toBe(0);

    await fireEvent.press(screen.getByTestId('start-reason-gate', { includeHiddenElements: true }));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();
    expect(rings()).toBe(1);

    await view.unmount();
  });

  it("never stops a ring on the server's clock while it holds", async () => {
    const view = await render(table(state(OPENER), { turnTimer: { seconds: 20, table: 'online' } }));
    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryAllByTestId('seat-turn-clock', { includeHiddenElements: true })).toHaveLength(1);
    await view.unmount();
  });

  // Online the deadline is the server's AFK window, which runs whatever this
  // client draws — so the countdown keeps going, and a clock that keeps going
  // is one the player has to be able to see. It is the one thing the hold
  // takes neither from the eye nor from the reader.
  it('leaves a clock it cannot pause running, and in plain sight', async () => {
    const serverClock: TurnTimerConfig = { seconds: 20, table: 'online' };
    const view = await render(table(state(OPENER), { viewerSeat: OPENER, turnTimer: serverClock }));

    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();
    const clock = screen.getByTestId('key-clock', { includeHiddenElements: true });
    // Reachable, not merely rendered: the default query excludes anything an
    // ancestor has withdrawn, which is what the hold does to the rest of the
    // table. The digit is withdrawn by design, so the reader's stop is the name.
    expect(
      screen.getByLabelText(
        `${t('gameTable.a11yYourTurn')} ${tn('gameTable.a11ySecondsLeft', serverClock.seconds)}`
      )
    ).toBeTruthy();

    const gate = screen.getByTestId('start-reason-gate', { includeHiddenElements: true });
    expect(clock).toBeTruthy();
    expect(StyleSheet.flatten(gate.props.style).backgroundColor).toBeUndefined();
    expect(gate.children).toHaveLength(0);

    await view.unmount();
  });

  it('is one sentence while the gate holds and the start card is due, and stays until the first play', async () => {
    const dealt: GameState = {
      ...state(OPENER),
      openingCard: card(`3_${OPENER}`),
      startReason: { type: 'start_card', card: card(`3_${OPENER}`), playerIdx: OPENER },
    };
    const said = () => screen.queryAllByTestId('who-starts', { includeHiddenElements: true });
    const view = await render(table(dealt));

    expect(screen.getByTestId('start-reason-gate', { includeHiddenElements: true })).toBeTruthy();
    expect(said()).toHaveLength(1);
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('start-reason-gate', { includeHiddenElements: true }));
    expect(screen.queryByTestId('start-reason-gate', { includeHiddenElements: true })).toBeNull();
    expect(said()).toHaveLength(1);
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    await view.rerender(table({ ...midRound(OPENER + 1), openingCard: null }));
    await waitFor(() => expect(said()).toHaveLength(0));

    await view.unmount();
  });

  it('holds the table while it is up, and hands it back afterwards', async () => {
    const view = await render(table(state(OPENER)));

    // A gate a finger cannot get past must not be one a reader can play
    // through, so the table itself is withdrawn for as long as it is up.
    expect(screen.queryByTestId('game-table')).toBeNull();
    expect(
      withdrawn(screen.getByTestId('game-table', { includeHiddenElements: true }).props)
    ).toBe(true);

    // The rail with it: a reader who can still reach the menu knob opens a
    // sheet that sits *above* the gate, with an exit in it.
    expect(
      withdrawn(screen.getByTestId('control-rail', { includeHiddenElements: true }).props)
    ).toBe(true);

    await view.rerender(table(midRound(OPENER + 1)));
    expect(screen.getByTestId('game-table')).toBeTruthy();
    expect(screen.getByTestId('control-rail')).toBeTruthy();

    await view.unmount();
  });

  it.each([
    ['the seat that lost the last round', { type: 'lost_round', playerIdx: OPENER } as const, 0, ['P1', ' starts', t('gameShared.opensAfterLoss')]],
    ['the viewer, who won it with no exchange', { type: 'won_no_exchange', playerIdx: OPENER } as const, OPENER, [t('gameShared.opensYou'), t('gameShared.opensAfterWin')]],
  ])('says on the cloth who opens and why: %s', async (_, startReason, viewerSeat, words) => {
    const view = await render(table({ ...state(OPENER), startReason }, { viewerSeat }));
    const said = within(screen.getByTestId('who-starts', { includeHiddenElements: true }));
    for (const word of words) expect(said.getByText(word, { includeHiddenElements: true, normalizer: (words) => words })).toBeTruthy();
    await view.unmount();
  });

  it('makes way at once for a note, which stands in its place', async () => {
    let show: NotificationCommands['showNotification'] = noop;
    function Shows() {
      const { showNotification } = useNotification();
      useEffect(() => {
        show = showNotification;
      }, [showNotification]);
      return null;
    }
    const view = await render(<NotificationProvider><Shows />{table({ ...state(OPENER), openingCard: card(`3_${OPENER}`) })}</NotificationProvider>);
    await fireEvent.press(screen.getByTestId('start-reason-gate', { includeHiddenElements: true }));
    const said = () => screen.queryAllByTestId('who-starts', { includeHiddenElements: true });
    expect(said()).toHaveLength(1);
    await act(async () => show({ type: 'game_info', title: '', message: 'P2 left' }));
    expect(screen.getAllByText('P2 left', { includeHiddenElements: true }).length).toBeGreaterThan(0);
    await waitFor(() => expect(said()).toHaveLength(0));
    await view.unmount();
  });

  it('leaves with a round that ends before its first card, as a match voted off does', async () => {
    const opening: GameState = { ...state(OPENER), openingCard: card('3_1'), startReason: undefined };
    const view = await render(table(opening));
    expect(screen.getByTestId('who-starts-status', { includeHiddenElements: true })).toBeTruthy();

    await view.rerender(table({ ...opening, roundOver: true }));

    expect(screen.queryByTestId('who-starts-status', { includeHiddenElements: true })).toBeNull();
  });
});
