// tests/native/scorePill.test.tsx — the score pill is one button naming your points and place,
// opens into the standings on a tap, and never costs a play (#1265).
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';

import { GameTable } from '@/components/GameTable';
import { cardSpokenName } from '@/lib/cardNames';
import { t, tn } from '@/lib/i18n';
import { positionLabel } from '@/lib/placement';
import { motionMs, Opacity } from '@/lib/tokens';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { playerLabel } from '@/lib/game/playerLabel';
import { activate } from './tapHelpers';
import { setMotion, setWindow } from './harness/env';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const NAMES = ['Ana', 'Besi', 'Cimi', 'Drin'];
const TEAMS = ['A', 'B', 'A', 'B'] as const;
const SEVEN: Card = { id: 'h7', rank: '7', suit: 'hearts', isJoker: false } as Card;
const handOf = (seat: number): Card[] =>
  seat === 0 ? [SEVEN] : [{ id: `s${seat}`, rank: '3', suit: 'spades', isJoker: false } as Card];

const state = (teams: boolean): GameState => ({
  players: NAMES.map(
    (name, i): Player => ({ id: `player_${i}`, name, hand: handOf(i), type: 'human', ...(teams && { team: TEAMS[i] }) })
  ),
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: 0,
  passCount: 0,
  gameMode: teams ? 'teams' : 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: "deal" },
});

const SCORES = { player_0: 7, player_1: 12, player_2: 9, player_3: 3 };

const noop = () => {};
const table = (opts: { teams?: boolean; match?: boolean; score?: { scores: Record<string, number>; target: number } } = {}) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      gameState={state(opts.teams ?? false)}
      matchScore={opts.match === false ? undefined : (opts.score ?? { scores: SCORES, target: 21 })}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
    />
  </SafeAreaProvider>
);

const FRAME_MS = 16;
const pill = () => screen.getByTestId('score-pill');
const press = async (node: ReturnType<typeof screen.getByTestId>) => {
  await fireEvent.press(node);
  await act(async () => {
    jest.advanceTimersByTime(motionMs('shift', true) + FRAME_MS);
  });
};
const row = (place: number, name: string, points: number) => tn('scorePill.a11yRow', points, { position: positionLabel(place, t), name });
const standingsSaying = (rows: string[]) => [t('scorePill.standings'), ...rows].join(' ');
// RNTL judges hiddenness by the mount-time style; the panel's `display` is animated, so read it live.
const shownStandings = (label: string) => {
  const panels = screen.getAllByLabelText(label, { includeHiddenElements: true });
  expect(panels).toHaveLength(1);
  expect(getAnimatedStyle(panels[0]).display).toBe('flex');
  return panels[0];
};

beforeEach(() => setMotion('on'));

describe('the score pill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('is one button naming your points and place, closed', async () => {
    const r = await render(table());
    expect(pill().props.accessibilityLabel).toBe(tn('scorePill.a11yLabel', 7, { target: 21, position: positionLabel(3, t) }));
    expect(pill().props.accessibilityRole).toBe('button');
    expect(pill().props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
    expect(screen.queryByLabelText(new RegExp(`^${t('scorePill.standings')} `))).toBeNull();
    await r.unmount();
  });

  it('makes room for the words it is told it draws, from its left edge rightward', async () => {
    const r = await render(table());
    const box = () => getAnimatedStyle(pill().parent!) as { left: number; width: number };
    const draws = async (width: number) => {
      await fireEvent(screen.getByTestId('score-pill-total', { includeHiddenElements: true }), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 16 } } });
      await act(async () => {
        jest.advanceTimersByTime(FRAME_MS);
      });
      return box();
    };
    const rest = box();
    const drawn = await draws(40);
    const grown = await draws(100);
    expect(grown.width - drawn.width).toBeCloseTo(60);
    for (const { left } of [drawn, grown]) expect(left).toBeCloseTo(rest.left);
    await r.unmount();
  });

  it('has room for its words before the first of them is measured', async () => {
    await setWindow({ width: 844, height: 390, fontScale: 1 });
    const widthOf = async (scores: Record<string, number>, target: number) => {
      const r = await render(table({ score: { scores, target } }));
      const { width } = getAnimatedStyle(pill().parent!) as { width: number };
      await r.unmount();
      return width;
    };
    expect(await widthOf({ ...SCORES, player_0: 100 }, 101)).toBeGreaterThan(10 + (await widthOf(SCORES, 21)));
  });

  it('dims its plate while a finger is down and gives it back on release', async () => {
    const r = await render(table());
    const plateOpacity = () => getAnimatedStyle(screen.getByTestId('score-pill-plate')).opacity;
    expect(plateOpacity()).toBeUndefined();
    await fireEvent(pill(), 'pressIn');
    expect(plateOpacity()).toBe(Opacity.pressed);
    await fireEvent(pill(), 'pressOut');
    expect(plateOpacity()).toBeUndefined();
    await r.unmount();
  });

  it('opens on a tap into the standings, best first, and closes on the next', async () => {
    const r = await render(table());
    await press(pill());
    expect(pill().props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
    const panel = shownStandings(
      standingsSaying([row(1, 'Besi', 12), row(2, 'Cimi', 9), row(3, playerLabel(true, 'Ana', t), 7), row(4, 'Drin', 3)])
    );
    await press(pill());
    expect(pill().props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
    expect(getAnimatedStyle(panel).display).toBe('none');
    await r.unmount();
  });

  it('names no place until somebody has scored, as it shows none', async () => {
    const r = await render(table({ score: { scores: {}, target: 21 } }));
    expect(pill().props.accessibilityLabel).toBe(tn('scorePill.a11yLabelUnplaced', 0, { target: 21 }));
    expect(screen.queryByText(t('scorePill.place', { position: positionLabel(1, t) }), { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it('reads one row per team in teams mode, partners summed', async () => {
    const r = await render(table({ teams: true }));
    expect(pill().props.accessibilityLabel).toBe(tn('scorePill.a11yLabel', 16, { target: 21, position: positionLabel(1, t) }));
    await press(pill());
    shownStandings(standingsSaying([row(1, t('scorePill.us'), 16), row(2, t('scorePill.them'), 15)]));
    await r.unmount();
  });

  it('leaves the hand pressable while open, and a touch elsewhere closes it', async () => {
    const r = await render(table());
    await press(pill());
    const card = () => screen.getByLabelText(cardSpokenName(SEVEN, t));
    await activate(card());
    expect(card().props.accessibilityState?.selected).toBe(true);
    let tableRoot = null;
    for (let n = card().parent; n; n = n.parent) if (n.props.onStartShouldSetResponderCapture) tableRoot = n;
    await act(async () => {
      tableRoot!.props.onStartShouldSetResponderCapture({ nativeEvent: { pageX: 400, pageY: 340 } });
    });
    expect(pill().props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
    await r.unmount();
  });

  it('is absent where there is no match', async () => {
    const r = await render(table({ match: false }));
    expect(screen.queryByTestId('score-pill')).toBeNull();
    await r.unmount();
  });
});
