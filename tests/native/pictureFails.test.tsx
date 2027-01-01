// tests/native/pictureFails.test.tsx — a picture that does not come is asked for again, and what it said is said without it.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { makeMutable } from 'react-native-reanimated';
import { TableLook } from '@/lib/theme';
import { Figure } from '@/components/parts/Figure';
import { runGrade } from '@/lib/playGrade';
import { PlayWord } from '@/components/table/playWord';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { getAnimatedStyle } from './harness/animatedStyle';
import { fireLanding } from './helpers/landing';

const all = { includeHiddenElements: true };
const fail = (id: string) => act(async () => void fireEvent(screen.getByTestId(id, all), 'error'));
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it("a player's initial stands on their medal until the figure is there", async () => {
  await render(<Figure name="besnik" size={64} />);
  expect(screen.queryByTestId('figure-initial', all)).toBeNull();
  const first = screen.getByTestId('figure-bust', all);
  await fail('figure-bust');
  expect(screen.getByTestId('figure-initial', all)).toHaveTextContent('B');
  await pass(1500);
  const again = screen.getByTestId('figure-bust', all);
  expect(again).not.toBe(first);
  await act(async () => void fireEvent(again, 'load'));
  expect(screen.queryByTestId('figure-initial', all)).toBeNull();
});

it("a figure on move is not left in the dark while its lit picture has not come, and asks for it again", async () => {
  const lit = makeMutable(1);
  await render(<Figure name="besnik" size={64} waits lit={lit} litFrom="left" />);
  const dark = () => screen.root!.queryAll((n) => StyleSheet.flatten(n.props.style)?.tintColor !== undefined || n.props.tintColor !== undefined).map((n) => StyleSheet.flatten(n.props.style).opacity);
  expect(dark()).toEqual([TableLook.out.waits]);
  const first = screen.getByTestId('figure-lit', all);
  await fail('figure-lit');
  await pass(20);
  expect(dark()).toEqual([0]);
  expect(getAnimatedStyle(screen.getByTestId('figure-lit', all)).opacity).toBe(0);
  await pass(1500);
  const again = screen.getByTestId('figure-lit', all);
  expect(again).not.toBe(first);
  await act(async () => void fireEvent(again, 'load'));
  expect(dark()).toEqual([TableLook.out.waits]);
});

it("a figure somebody else is on move beside stays in the dark, its lit picture come or not", async () => {
  await render(<Figure name="besnik" size={64} waits lit={makeMutable(0)} litFrom="left" />);
  await fail('figure-lit');
  await pass(20);
  const tints = screen.root!.queryAll((n) => n.props.tintColor !== undefined).map((n) => StyleSheet.flatten(n.props.style).opacity);
  expect(tints).toEqual([TableLook.out.waits]);
});

it('a picture that never comes is asked for three times and no more', async () => {
  await render(<Figure name="besnik" size={64} />);
  const seen = new Set<unknown>();
  for (let i = 0; i < 5; i++) {
    seen.add(screen.getByTestId('figure-bust', all));
    await fail('figure-bust');
    await pass(60_000);
  }
  expect(seen.size).toBe(3);
  expect(screen.getByTestId('figure-initial', all)).toHaveTextContent('B');
});

it('every word is mounted from the start, so none has to come during the flight of its own play', async () => {
  const landing = makeMutable(NO_LANDING);
  await render(<PlayWord at={{ centreX: 400, y: 200, h: 66 }} landing={landing} />);
  const ids = ['bomb-word', 'royal-word', ...[7, 8, 9, 10, 11, 12, 13].map((n) => `run-word-${n}`)];
  const pictures = ids.map((id) => screen.getByTestId(id, all));
  const shown = () => ids.filter((id) => getAnimatedStyle(screen.getByTestId(id, all)).opacity === 1);
  const straight = (cards: number, key: string) => ({ cards, tier: 'straight' as const, key, grade: { height: runGrade(cards), run: runGrade(cards), cards, suit: null } });
  const bomb = (key: string) => ({ cards: 4, tier: 'bomb' as const, key });
  for (const [play, word] of [[bomb('a'), 'bomb-word'], [straight(7, 'b'), 'run-word-7'], [straight(8, 'c'), 'run-word-8'], [bomb('d'), 'bomb-word']] as const) {
    await act(async () => fireLanding(landing, play));
    await pass(320);
    expect(shown()).toEqual([word]);
  }
  expect(ids.map((id) => screen.getByTestId(id, all))).toEqual(pictures);
});

it.each([['bomb', 'bomb-word', 'Bomb'], ['royal_straight', 'royal-word', 'Royal straight'], [12, 'run-word-12', 'Straight 12'], [8, 'run-word-8', 'Straight 8']] as const)('a %s is named in plain letters without its moulded word', async (play, picture, name) => {
  const landing = makeMutable(NO_LANDING);
  await render(<PlayWord at={{ centreX: 400, y: 200, h: 66 }} landing={landing} />);
  await fail(picture);
  await act(async () => fireLanding(landing, typeof play === 'number' ? { cards: play, tier: 'straight', key: 'b', grade: { height: runGrade(play), run: runGrade(play), cards: play, suit: null } } : { cards: 4, tier: play, key: 'b' }));
  await pass(320);
  expect(screen.getByText(name, all)).toBeTruthy();
  expect(getAnimatedStyle(screen.getByTestId('bomb-word-plain', all)).opacity).toBe(1);
});
