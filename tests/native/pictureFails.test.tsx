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

it('a word that is fading keeps its own name when the next play is thrown over it', async () => {
  const landing = makeMutable(NO_LANDING);
  const at = { centreX: 400, y: 200, h: 66 };
  const view = await render(<PlayWord play={8} at={at} landing={landing} />);
  await act(async () => fireLanding(landing, { cards: 8, tier: 'straight', key: 'a', grade: { height: 2, run: 2, cards: 8, suit: null } }));
  await pass(320);
  await view.rerender(<PlayWord play="bomb" at={at} landing={landing} />);
  await pass(16);
  const seen = (id: string) => getAnimatedStyle(screen.getByTestId(id, all)).opacity;
  expect([seen('run-word'), seen('bomb-word')]).toEqual([1, 0]);
  await act(async () => fireLanding(landing, { cards: 4, tier: 'bomb', key: 'b' }));
  await pass(320);
  expect([seen('run-word'), seen('bomb-word')]).toEqual([0, 1]);
});

it.each([['bomb', 'bomb-word', 'Bomb'], ['royal_straight', 'royal-word', 'Royal straight'], [12, 'run-word', 'Straight 12'], [8, 'run-word', 'Straight 8']] as const)('a %s is named in plain letters without its moulded word', async (play, picture, name) => {
  const landing = makeMutable(NO_LANDING);
  await render(<PlayWord play={play} at={{ centreX: 400, y: 200, h: 66 }} landing={landing} />);
  await fail(picture);
  await act(async () => fireLanding(landing, typeof play === 'number' ? { cards: play, tier: 'straight', key: 'b', grade: { height: runGrade(play), run: runGrade(play), cards: play, suit: null } } : { cards: 4, tier: play, key: 'b' }));
  await pass(320);
  expect(screen.getByText(name, all)).toBeTruthy();
  expect(getAnimatedStyle(screen.getByTestId('bomb-word-plain', all)).opacity).toBe(1);
});
