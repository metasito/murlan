import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { activate } from './tapHelpers';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import { Opening } from '@/components/Opening';
import { setOpeningStage } from '@/components/openingStage';
import { FLOWN_MS } from '@/components/parts/camera';
import { useCamera } from '@/components/rooms/useCamera';
import { OnwardKey } from '@/components/table/actions';
import { TurnChip } from '@/components/table/notices/hud';
import { CLOCK_RUNNING_OUT_SECONDS } from '@/components/turnTimerUi';
import { cardSpokenName } from '@/lib/cardNames';
import { t } from '@/lib/i18n';
import { MOMENTS, type MomentKind } from '@/lib/device/moments';
import type { OwnLink } from '@/lib/ownLink';
import { choiceOpensAt } from '@/lib/timeline/exchangeTimeline';
import type { Card, GameState, Player } from '@/lib/game/gameEngine';
import { bootFeedback, ctxTime, effects, settle, soundOf, sounds } from './helpers/feedback';
import { renderApp } from './harness/renderApp';
import { botRound, playBotRound } from './helpers/botRound';
import { aThreePlayed } from '../support/game';

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const noop = () => {};
const SEVEN_H: Card = { id: '7_hearts', rank: '7', suit: 'hearts', isJoker: false };
const FIVE_H: Card = { id: '5_hearts', rank: '5', suit: 'hearts', isJoker: false };
const TWO_S: Card = { id: '2_spades', rank: '2', suit: 'spades', isJoker: false };
const seat = (id: string, hand: Card[]): Player => ({ id, name: id, hand, type: 'human' });
type Extra = { placementPoints?: Record<string, number>; matchOver?: boolean; matchWinners?: string[]; matchScore?: { scores: Record<string, number>; target: number }; onRoundLanded?: () => void; ownLink?: OwnLink };

const human = (turn: number, exchange = false): GameState => ({
  players: [seat('player_0', [SEVEN_H, FIVE_H]), seat('player_1', [TWO_S])],
  currentTurnIndex: turn,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  ...(exchange ? { exchangePhase: { kind: 'open', winnerIdx: 0, loserIdx: 1, cardFromLoser: TWO_S } } : {}),
});

const table = (s: GameState, x: Extra = {}) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable gameState={s} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} placementPoints={{}} {...x} />
  </SafeAreaProvider>
);

const heardIds = (from = 0) => sounds().slice(from).flatMap((s) => (s ? [s] : []));
const press = async (node: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(node); });
const pick = (node: Parameters<typeof fireEvent.press>[0]) => activate(node);
const seven = () => screen.getAllByLabelText(cardSpokenName(SEVEN_H, t))[0];

async function heard(mount: React.ReactElement, action: (r: Awaited<ReturnType<typeof render>>) => Promise<void>): Promise<string[]> {
  const r = await render(mount);
  await settle(2000);
  const before = sounds().length;
  await action(r);
  await settle(2000);
  const out = heardIds(before);
  await r.unmount();
  return out;
}

async function botRoundSounds(): Promise<string[]> {
  const fromBots = Object.values(PROBES).filter((p) => p.run === botSounds);
  const started = () => effects().filter((n) => n.startedAt! <= ctxTime(performance.now())).map(soundOf);
  const r = await playBotRound(table, () => fromBots.every((p) => started().some((s) => s !== undefined && p.sounds.includes(s))));
  const out = heardIds();
  await r.unmount();
  return out;
}

async function roundEnd(x: (last: GameState) => Extra): Promise<string[]> {
  const states = botRound();
  const last = states[states.length - 1];
  const scores = Object.fromEntries(last.finishingOrder.map((id, i) => [id, i]));
  return heard(table(states[states.length - 2]), async (r) => {
    await act(async () => r.rerender(table(last, { placementPoints: scores, ...x(last) })));
    await settle(600);
    await settle(100);
  });
}

const voteNote = (votes: number, voted: boolean) => <OnwardKey ready={{ votes, voted, total: 3 }} testID="next" a11yLabel="Next" size={50} width={100} scale={1} onPress={noop} />;

let round: string[] | undefined;
const botSounds = async () => (round ??= await botRoundSounds());

const PROBES: Record<MomentKind, { sounds: string[]; run: () => Promise<string[]> }> = {
  landing: { sounds: ['play', 'combo', 'goingOut', 'bomb'], run: botSounds },
  pass: { sounds: ['pass'], run: botSounds },
  trickWon: { sounds: ['trick_win', 'trick_win_theirs'], run: botSounds },
  trickStart: { sounds: ['trick_start'], run: botSounds },
  deal: { sounds: ['deal'], run: botSounds },
  turn: { sounds: ['turn'], run: () => heard(table(human(1)), async (r) => { await act(async () => r.rerender(table(human(0)))); }) },
  select: { sounds: ['select'], run: () => heard(table(human(0)), () => pick(seven())) },
  deselect: { sounds: ['deselect'], run: () => heard(table(human(0)), async () => { await pick(seven()); await pick(seven()); }) },
  reject: { sounds: ['reject'], run: () => heard(table(human(0)), () => press(screen.getByTestId('btn-gioca', { includeHiddenElements: true }))) },
  give: { sounds: ['play'], run: () => heard(table(human(0, true)), async () => { await settle(choiceOpensAt(false)); await settle(200); await pick(seven()); await press(screen.getByTestId('btn-gioca', { includeHiddenElements: true })); }) },
  exchange: { sounds: ['exchange'], run: () => heard(table(human(0)), async (r) => { await act(async () => r.rerender(table(human(0, true)))); }) },
  roundOver: { sounds: ['roundWon', 'roundLost', 'roundNeutral'], run: () => roundEnd(() => ({})) },
  matchOver: { sounds: ['matchWon', 'matchLost'], run: () => roundEnd((last) => ({ matchOver: true, matchWinners: [last.finishingOrder[0]] })) },
  reconnected: {
    sounds: ['reconnected'],
    run: () => heard(table(human(1), { ownLink: 'reconnecting' }), async (r) => { await act(async () => r.rerender(table(human(1), { ownLink: 'back' }))); }),
  },
  seatFill: { sounds: ['seat_fill'], run: () => heard(voteNote(1, false), async (r) => { await r.rerender(voteNote(2, false)); }) },
  roomFull: { sounds: ['room_full'], run: () => heard(voteNote(2, false), async (r) => { await r.rerender(voteNote(3, true)); }) },
  camera: {
    sounds: ['camera'],
    run: async () => {
      const before = sounds().length;
      const camera = await renderHook(() => useCamera(true, true, noop));
      await act(async () => camera.result.current.dive('offline', noop));
      await settle(FLOWN_MS.table + 200);
      await camera.unmount();
      return heardIds(before);
    },
  },
  opening: {
    sounds: ['opening'],
    run: async () => {
      setOpeningStage('covered');
      const before = sounds().length;
      const r = await render(<SafeAreaProvider initialMetrics={METRICS}><Opening /></SafeAreaProvider>);
      await settle(8000);
      await r.unmount();
      return heardIds(before);
    },
  },
  invited: {
    sounds: ['invited'],
    run: async () => {
      const view = await renderApp(<></>, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
      await settle(200);
      const before = sounds().length;
      await view.socket().deliver('friend:invite', { from: 'Besi', roomCode: 'ABCDEF' });
      await settle(200);
      await view.unmount();
      return heardIds(before);
    },
  },
  count: { sounds: ['count'], run: () => roundEnd((last) => ({ onRoundLanded: noop, matchScore: { target: 21, scores: Object.fromEntries(last.finishingOrder.map((id, i) => [id, i])) } })) },
  clockRunningOut: {
    sounds: ['clockRunningOut'],
    run: () => heard(<TurnChip seconds={CLOCK_RUNNING_OUT_SECONDS + 3} active resetKey="t" scale={1} spokenSeat="" />, () => settle(2000)),
  },
};

describe('every moment the policy knows is raised by a real caller', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('has one probe per moment kind, and no other', () => {
    expect(Object.keys(PROBES).sort()).toEqual(Object.keys(MOMENTS).sort());
  });

  it.each(Object.keys(PROBES) as MomentKind[])('%s', async (kind) => {
    const { sounds: expected, run } = PROBES[kind];
    const got = await run();
    expect(got.some((s) => expected.includes(s))).toBe(true);
  });
});
