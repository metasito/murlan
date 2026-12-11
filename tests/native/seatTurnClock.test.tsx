// tests/native/seatTurnClock.test.tsx — a seat's rim only sweeps a window that
// is really armed.
//
// The ring answers the viewer's own chip's gate (`turnTimerActive`), leads
// included even offline: asked about the seat the ring is drawn on, not the
// viewer, since a seat that is not the viewer's can still have a server
// deadline once the viewer is out.
//
// This is a tree question, not a layout one, so it belongs here rather than in
// tests/e2e/: whether the clock is rendered at all is visible to
// react-test-renderer, and the offline lead-a-trick state lasts about a second
// on a real table.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { makeMutable } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';

import { GameTable } from '@/components/GameTable';
import { useCountdown } from '@/components/table/countdown';
import { WindowTurnChip } from '@/components/table/notices/hud';
import { CountdownRing } from '@/components/table/seats';
import type { TurnTimerConfig } from '@/components/turnTimerUi';
import { urgentThresholdSeconds } from '@/components/turnTimerUi';
import { Handoff, Reading } from '@/lib/theme';
import type { Card, Combination, GameState, Player } from '@/lib/game/gameEngine';
import type { OwnLink } from '@/lib/ownLink';
import { setMotion } from './harness/env';
import { aThreePlayed } from '../support/game';
import { exchangeAnnouncementOf } from '@/lib/game/sharedGameFlow';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const card = (id: string, rank: Card['rank'], suit: Card['suit']): Card => ({
  id,
  rank,
  suit,
  isJoker: false,
});

const KING = card('K_hearts', 'K', 'hearts');
const single = (c: Card): Combination => ({ type: 'single', cards: [c], strength: 13 });

const NAMES = ['Ana', 'Besi', 'Cimi', 'Drin'];

const seat = (i: number): Player => ({
  id: `player_${i}`,
  name: NAMES[i],
  hand: [card(`3_${i}`, '3', 'spades'), card(`4_${i}`, '4', 'clubs')],
  type: 'human',
});

const state = (over: Partial<GameState>): GameState => ({
  players: Array.from({ length: 4 }, (_, i) => seat(i)),
  // A seat that is not the viewer's, so the ring under test is an opponent's.
  currentTurnIndex: 1,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  ...over,
});

const noop = () => {};

/** Offline: leading a trick has no deadline (TURN_POLICY). */
const OFFLINE_TIMER = { seconds: 30, table: 'offline' as const };
/** Online: the server arms its window on every turn, leads included. */
const ONLINE_TIMER = { seconds: 30, table: 'online' as const };

const table = (gameState: GameState, turnTimer: TurnTimerConfig, ownLink: OwnLink = 'up', catchUp = false) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      ownLink={ownLink}
      catchUp={catchUp}
      gameState={gameState}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
      turnTimer={turnTimer}
    />
  </SafeAreaProvider>
);

const clocks = () => screen.queryAllByTestId('seat-turn-clock', { includeHiddenElements: true }).length;
const gate = () => screen.queryByTestId('start-reason-gate', { includeHiddenElements: true });

/**
 * Mounting the table schedules the sweep rather than drawing it, so counting
 * the clocks straight after `render` counts whatever the machine happened to
 * have reached. Running what the mount queued settles it the same way on any
 * machine.
 */
async function renderSettled(ui: React.ReactElement) {
  await render(ui);
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
}

beforeEach(() => setMotion('on'));

describe("a seat's turn clock", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  // The two states that must still sweep. Without them every assertion below
  // would also pass on a ring that is never drawn at all.
  it('sweeps for the seat on move once a combination is down', async () => {
    await renderSettled(table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER));
    expect(clocks()).toBe(1);
  });

  it('sweeps by turning its two halves, three quarters through the window', async () => {
    await setMotion('off');
    await renderSettled(table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER));
    await act(async () => {
      jest.advanceTimersByTime((OFFLINE_TIMER.seconds * 1000 * 3) / 4);
    });
    const turn = (testID: string) => {
      const style = getAnimatedStyle(screen.getByTestId(testID)) as { transform: { rotate: string }[] };
      return parseFloat(style.transform[0].rotate);
    };
    expect(turn('seat-turn-clock-right')).toBeCloseTo(180, 0);
    // Settling the mount runs its pending timers, which moves the clock a little further.
    expect(turn('seat-turn-clock-left')).toBeGreaterThan(80);
    expect(turn('seat-turn-clock-left')).toBeLessThan(120);
  });

  it("holds its sweep while the viewer's own link is down, and runs on from where it stood", async () => {
    await setMotion('off');
    const ui = (ownLink: OwnLink) => table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER, ownLink);
    const view = await render(ui('up'));
    const right = () => parseFloat((getAnimatedStyle(screen.getByTestId('seat-turn-clock-right')) as { transform: { rotate: string }[] }).transform[0].rotate);
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };
    await advance(OFFLINE_TIMER.seconds * 250);
    const atDrop = right();
    await view.rerender(ui('reconnecting'));
    await advance(OFFLINE_TIMER.seconds * 500);
    expect(right()).toBeCloseTo(atDrop, 0);
    await view.rerender(ui('up'));
    await advance(OFFLINE_TIMER.seconds * 250);
    expect(right()).toBeCloseTo(180, 0);
    expect(red()).toEqual([0, 0]);
    await view.unmount();
  });

  it("holds the viewer's own count while the link is down, and runs on from where it stood", async () => {
    const ui = (ownLink: OwnLink) => table(state({ currentTurnIndex: 0, lastPlayedCombination: single(KING), lastPlayedBy: 3 }), OFFLINE_TIMER, ownLink);
    const count = () => screen.getByTestId('turn-chip-count', { includeHiddenElements: true }).props.children;
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };
    const view = await render(ui('up'));
    await advance(5000);
    expect(count()).toBe(25);
    await view.rerender(ui('reconnecting'));
    await advance(10000);
    expect(count()).toBe(25);
    await view.rerender(ui('up'));
    await advance(1000);
    expect(count()).toBe(24);
    await view.unmount();
  });

  it("hands the viewer's last seconds from the chip to the keys' clock: one count on screen at a time", async () => {
    await setMotion('off');
    await render(table(state({ currentTurnIndex: 0, lastPlayedCombination: single(KING), lastPlayedBy: 3 }), OFFLINE_TIMER));
    const opacity = (el: Parameters<typeof getAnimatedStyle>[0]) => (getAnimatedStyle(el) as { opacity: number }).opacity;
    const chip = () => {
      const clock = screen.queryByTestId('turn-chip-clock', { includeHiddenElements: true });
      return clock ? { count: screen.getByTestId('turn-chip-count', { includeHiddenElements: true }).props.children, opacity: opacity(clock) } : null;
    };
    const keys = () => screen.getAllByTestId('key-clock', { includeHiddenElements: true }).map(opacity);
    const urgent = urgentThresholdSeconds(OFFLINE_TIMER.seconds);
    await act(async () => {
      jest.advanceTimersByTime((OFFLINE_TIMER.seconds - urgent - 1) * 1000);
    });
    expect([chip(), Math.max(...keys())]).toEqual([{ count: urgent + 1, opacity: 1 }, 0]);
    await act(async () => {
      jest.advanceTimersByTime(1100 + Handoff.clockOutMs);
    });
    // The fade reports its end a hop later, from the UI thread.
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect([chip(), Math.min(...keys())]).toEqual([null, 1]);
    await screen.unmount();
  });

  it("counts on from a hold to the millisecond the ring holds, not from a whole second", async () => {
    const ui = (ownLink: OwnLink) => table(state({ currentTurnIndex: 0, lastPlayedCombination: single(KING), lastPlayedBy: 3 }), OFFLINE_TIMER, ownLink);
    const count = () => screen.getByTestId('turn-chip-count', { includeHiddenElements: true }).props.children;
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };
    const view = await render(ui('up'));
    await advance(5500);
    await view.rerender(ui('reconnecting'));
    await advance(10000);
    await view.rerender(ui('up'));
    await advance(600);
    const ringRemaining = OFFLINE_TIMER.seconds * 1000 - 5500 - 600;
    expect(count()).toBe(Math.ceil(ringRemaining / 1000));
    await view.unmount();
  });

  it('holds its sweep while a caught-up throw is in the air, and never for an ordinary one', async () => {
    await setMotion('off');
    const right = () => parseFloat((getAnimatedStyle(screen.getByTestId('seat-turn-clock-right')) as { transform: { rotate: string }[] }).transform[0].rotate);
    const sweptBy = async (catchUp: boolean, ...steps: number[]) => {
      const view = await render(table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER, 'up', catchUp));
      const seen: number[] = [];
      for (const ms of steps) {
        for (let f = 0; f < ms / 16; f++) {
          await act(async () => {
            jest.advanceTimersByTime(16);
          });
        }
        seen.push(right());
      }
      await view.unmount();
      return seen;
    };
    const [inAir, landed] = await sweptBy(true, 150, 3000);
    expect(inAir).toBeCloseTo(0, 0);
    expect(landed).toBeGreaterThan(10);
    const [ordinary] = await sweptBy(false, 150);
    expect(ordinary).toBeGreaterThan(1);
  });

  const opacity = (testID: string) =>
    (getAnimatedStyle(screen.getByTestId(testID)) as { opacity: number }).opacity;
  const red = () => [opacity('seat-turn-clock-urgent-right'), opacity('seat-turn-clock-urgent-left')];
  const urgentAt = (OFFLINE_TIMER.seconds - urgentThresholdSeconds(OFFLINE_TIMER.seconds)) * 1000;

  it('turns red and pulses from the urgent threshold, not before', async () => {
    await setMotion('off');
    await renderSettled(table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER));
    await act(async () => {
      jest.advanceTimersByTime(urgentAt - 1000);
    });
    expect(red()).toEqual([0, 0]);
    expect(opacity('seat-turn-clock')).toBe(1);
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) {
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      seen.push(opacity('seat-turn-clock'));
    }
    expect(red()).toEqual([1, 1]);
    expect(Math.min(...seen)).toBeLessThan(0.7);
  });

  it('turns red without pulsing under reduced motion', async () => {
    await renderSettled(table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER));
    await act(async () => {
      jest.advanceTimersByTime(urgentAt - 1000);
    });
    expect(red()).toEqual([0, 0]);
    for (let i = 0; i < 20; i++) {
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(opacity('seat-turn-clock')).toBe(1);
    }
    expect(red()).toEqual([1, 1]);
  });

  it('sweeps for another seat online after the viewer has gone out', async () => {
    const players = Array.from({ length: 4 }, (_, i) => seat(i));
    players[0] = { ...players[0], hand: [], finishPosition: 1 };
    await renderSettled(table(state({ players }), ONLINE_TIMER));
    expect(clocks()).toBe(1);
  });

  it.each([1, 2, 3])('sweeps offline for seat %i leading a new round', async (leader) => {
    await renderSettled(table(state({ currentTurnIndex: leader }), OFFLINE_TIMER));
    expect(clocks()).toBe(1);
  });

  it('is dark offline while the start announcement holds the table, and sweeps once it lets go', async () => {
    const opening = state({
      openingCard: null,
      startReason: { type: 'start_card', card: card('3_1', '3', 'spades'), playerIdx: 1 },
      playedRanks: Array.from({ length: 15 }, () => 0),
    });
    await render(table(opening, OFFLINE_TIMER));
    expect(gate()).not.toBeNull();
    expect(clocks()).toBe(0);
    await act(async () => {
      jest.advanceTimersByTime(Reading.notice);
    });
    expect(gate()).toBeNull();
    expect(clocks()).toBe(1);
  });

  const EXCHANGE = (winnerIdx: number): Partial<GameState> => ({
    lastPlayedCombination: single(KING),
    lastPlayedBy: 0,
    currentTurnIndex: winnerIdx,
    exchangePhase: { kind: 'open', winnerIdx, loserIdx: 3 - winnerIdx, cardFromLoser: KING },
  });

  it('is dark through the exchange offline', async () => {
    await renderSettled(table(state(EXCHANGE(1)), OFFLINE_TIMER));
    expect(clocks()).toBe(0);
  });

  it("sweeps the winner's seat for everyone else online, and not offline", async () => {
    await renderSettled(table(state(EXCHANGE(1)), ONLINE_TIMER));
    expect(clocks()).toBe(1);
    await screen.unmount();
    await renderSettled(table(state(EXCHANGE(1)), OFFLINE_TIMER));
    expect(clocks()).toBe(0);
  });

  it('draws no ring for a bot or vacated winner online, and a ring for a human one', async () => {
    const bot = (i: number): Player => ({ ...seat(i), type: 'bot' });
    const players = [0, 1, 2, 3].map((i) => (i === 1 ? bot(i) : seat(i)));
    await renderSettled(table(state({ ...EXCHANGE(1), players }), ONLINE_TIMER));
    expect(clocks()).toBe(0);
    await screen.unmount();
    await renderSettled(table(state({ ...EXCHANGE(1), players: players.map((p, i) => (i === 1 ? seat(i) : p)) }), ONLINE_TIMER));
    expect(clocks()).toBe(1);
  });

  it('draws no ring for a bot on an ordinary turn, whatever the table', async () => {
    const players = [0, 1, 2, 3].map((i) => (i === 1 ? { ...seat(i), type: 'bot' as const } : seat(i)));
    const play = { lastPlayedCombination: single(KING), lastPlayedBy: 0, players };
    await renderSettled(table(state(play), ONLINE_TIMER));
    expect(clocks()).toBe(0);
    await screen.unmount();
    await renderSettled(table(state(play), OFFLINE_TIMER));
    expect(clocks()).toBe(0);
  });

  // `seats.tsx` takes the ring from the one seat that is handed a countdown, so this pins the single call site.
  it.each<[string, () => GameState, TurnTimerConfig, OwnLink, number]>([
    ['a trick under way', () => state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), OFFLINE_TIMER, 'up', 1],
    ['the link held', () => state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), ONLINE_TIMER, 'lost', 1],
    ['the round over', () => state({ roundOver: true, lastPlayedCombination: single(KING), lastPlayedBy: 0 }), ONLINE_TIMER, 'up', 0],
    ['the offline exchange', () => state(EXCHANGE(1)), OFFLINE_TIMER, 'up', 0],
    ['the online exchange', () => state(EXCHANGE(1)), ONLINE_TIMER, 'up', 1],
  ])('has exactly one ring, or none, in %s', async (_name, make, timer, link, expected) => {
    await renderSettled(table(make(), timer, link));
    expect(clocks()).toBe(expected);
  });

  // The one-way deal settles the exchange: the loser leads, but the table is still telling why.
  describe('through the one-way ceremony', () => {
    const ONE_WAY = (loser: Player): GameState =>
      state({
        players: [0, 1, 2, 3].map((i) => (i === 1 ? loser : seat(i))),
        currentTurnIndex: 1,
        startReason: { type: 'lost_round', playerIdx: 1 },
        exchangePhase: { kind: 'settled', winnerIdx: 0, loserIdx: 1, cardFromLoser: KING },
      });
    const told = (s: GameState, timer: TurnTimerConfig) =>
      render(
        <SafeAreaProvider initialMetrics={METRICS}>
          <GameTable
            gameState={s}
            viewerSeat={0}
            onPlay={noop}
            onPass={noop}
            onQuit={noop}
            onExchangeGive={noop}
            turnTimer={timer}
            exchangeAnnouncement={{ visible: true, data: exchangeAnnouncementOf(null, s), onDismiss: noop }}
          />
        </SafeAreaProvider>
      );
    const settled = async (s: GameState, timer: TurnTimerConfig) => {
      await told(s, timer);
      await act(async () => {
        jest.runOnlyPendingTimers();
      });
    };

    it.each<[string, TurnTimerConfig]>([
      ['online', ONLINE_TIMER],
      ['offline', OFFLINE_TIMER],
    ])('draws no ring for a bot loser, %s: the server arms no deadline for it', async (_table, timer) => {
      await settled(ONE_WAY({ ...seat(1), type: 'bot' }), timer);
      expect(clocks()).toBe(0);
    });

    it('draws no ring for a human loser offline, where a lead has no deadline', async () => {
      await settled(ONE_WAY(seat(1)), OFFLINE_TIMER);
      expect(clocks()).toBe(0);
    });
  });

  it("counts the viewer's own give down online, and not offline", async () => {
    await renderSettled(table(state(EXCHANGE(0)), ONLINE_TIMER));
    const spoken = () => screen.queryAllByLabelText(/seconds? left/, { includeHiddenElements: true }).map((n) => Number(/(\d+) seconds? left/.exec(n.props.accessibilityLabel)![1]));
    const left = spoken()[0];
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(ONLINE_TIMER.seconds);
    await screen.unmount();
    await renderSettled(table(state(EXCHANGE(0)), OFFLINE_TIMER));
    expect(screen.queryByTestId('turn-chip-clock', { includeHiddenElements: true })).toBeNull();
    expect(spoken()).toEqual([]);
  });
});

describe('the chip and the ring on one window', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await setMotion('off');
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function Both({ held }: { held: boolean }) {
    const clock = useCountdown({ seconds: OFFLINE_TIMER.seconds, resetKey: 'turn', running: true, held });
    return (
      <>
        <WindowTurnChip countdown={clock} active scale={1} lit chipText="" spokenSeat="" />
        <CountdownRing size={40} clock={clock} leaving={false} scale={1} fade={makeMutable(1)} />
      </>
    );
  }

  function Resynced({ seconds }: { seconds: number }) {
    const clock = useCountdown({ seconds, resetKey: 'turn', running: true });
    return <CountdownRing size={40} clock={clock} leaving={false} scale={1} fade={makeMutable(1)} />;
  }

  it('keeps its sweep when the server re-syncs the same window, and ends with what the server says is left', async () => {
    const swept = () =>
      (['seat-turn-clock-right', 'seat-turn-clock-left'] as const).reduce(
        (sum, testID) => sum + parseFloat((getAnimatedStyle(screen.getByTestId(testID)) as { transform: { rotate: string }[] }).transform[0].rotate),
        0
      ) / 360;
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };
    const view = await render(<Resynced seconds={30} />);
    await advance(15_000);
    expect(swept()).toBeCloseTo(0.5, 1);
    await view.rerender(<Resynced seconds={14.95} />);
    await advance(0);
    expect(swept()).toBeGreaterThan(0.45);
    await advance(14_950);
    expect(swept()).toBeCloseTo(1, 2);
    await view.unmount();
  });

  it("keeps the table's seat ring sweeping when an online re-sync of the same deadline brings a new length", async () => {
    const swept = () =>
      (['seat-turn-clock-right', 'seat-turn-clock-left'] as const).reduce(
        (sum, testID) => sum + parseFloat((getAnimatedStyle(screen.getByTestId(testID)) as { transform: { rotate: string }[] }).transform[0].rotate),
        0
      ) / 360;
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };
    const ui = (seconds: number) => table(state({ lastPlayedCombination: single(KING), lastPlayedBy: 0 }), { seconds, resetKey: '1000', table: 'online' });
    const view = await render(ui(30));
    await advance(15_000);
    expect(swept()).toBeCloseTo(0.5, 1);
    await view.rerender(ui(14.95));
    await advance(0);
    expect(swept()).toBeGreaterThan(0.45);
    await advance(14_950);
    expect(swept()).toBeCloseTo(1, 2);
    await view.unmount();
  });

  it("shows the ring's own remainder as the chip's count, across a hold and a resume", async () => {
    const count = () => screen.getByTestId('turn-chip-count', { includeHiddenElements: true }).props.children;
    const ringLeftMs = () => {
      const turned = (testID: string) =>
        parseFloat((getAnimatedStyle(screen.getByTestId(testID)) as { transform: { rotate: string }[] }).transform[0].rotate);
      const swept = (turned('seat-turn-clock-right') + turned('seat-turn-clock-left')) / 360;
      return OFFLINE_TIMER.seconds * 1000 * (1 - swept);
    };
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };
    const view = await render(<Both held={false} />);
    await advance(5500);
    await view.rerender(<Both held />);
    await advance(10000);
    await view.rerender(<Both held={false} />);
    await advance(600);
    expect(count()).toBe(Math.ceil(ringLeftMs() / 1000));
    await advance(17700);
    expect(count()).toBe(Math.ceil(ringLeftMs() / 1000));
    await view.unmount();
  });
});
