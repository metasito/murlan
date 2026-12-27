import { jest } from '@jest/globals';
import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from '../harness/animatedStyle';
import { GameTable } from '@/components/GameTable';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { emptyRankTally } from '@/lib/game/gameEngine';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const NAMES = ['Ana', 'Besi', 'Cimi', 'Drin'];
const handOf = (seatIdx: number, n: number): Card[] =>
  Array.from({ length: n }, (_, i) => ({ id: `s${seatIdx}_${i}`, rank: '3', suit: 'spades', isJoker: false }) as Card);
const players: Player[] = NAMES.map((name, i) => ({ id: `player_${i}`, name, hand: handOf(i, 13), type: 'human' }));

export const freshDeal: GameState = {
  players,
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: 0,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: emptyRankTally(),
  lastMove: { seq: 0, kind: 'deal' },
};

const noop = () => {};
export const table = (gameState: GameState = freshDeal) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      gameState={gameState}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
    />
  </SafeAreaProvider>
);

export type Pose = { opacity?: number; transform?: Record<string, number | string | number[]>[] };
/** Where a tilted view's one matrix (`lib/onePlane.ts`) keeps what its own transforms name. */
const IN_MATRIX: Record<string, number> = { scale: 0, translateX: 12, translateY: 13 };
export const along = (p: Pose, key: string) => {
  const matrix = p.transform?.find((t) => 'matrix' in t)?.matrix as number[] | undefined;
  return Number(matrix ? matrix[IN_MATRIX[key]] : (p.transform?.find((t) => key in t)?.[key] ?? 1));
};
export const handPoses = () =>
  screen.getAllByTestId('card-box').map((box) => {
    let n = box.parent;
    while (n && !(n.props.jestAnimatedStyle && typeof StyleSheet.flatten(n.props.style)?.left === 'number')) n = n.parent;
    return getAnimatedStyle(n!) as Pose;
  });

export const frame = () => act(async () => void jest.advanceTimersByTime(16));
