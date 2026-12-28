// tests/native/menuPictureFails.test.tsx — a menu picture that does not come is asked for again, and what it
// stands for can be used without it.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { Bound } from '@/components/parts/camera';
import { makeMutable } from 'react-native-reanimated';
import { HomeBackdrop } from '@/components/HomeBackdrop';
import { HomeCards } from '@/components/HomeCards';
import { homeLayout } from '@/components/homeCardField';
import { Room } from '@/components/parts/Room';
import { Wordmark } from '@/components/Wordmark';
import { t } from '@/lib/i18n';

const all = { includeHiddenElements: true };
const fail = (node: Parameters<typeof fireEvent>[0]) => act(async () => void fireEvent(node, 'error'));
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it.each([
  ['the logo', () => <Wordmark width={200} />, () => screen.getByLabelText(t('brand.logoLabel'), all)],
  ["a room's picture", () => <Room mode="friends" />, () => screen.getByTestId('room-friends', all)],
  ["home's room", () => <HomeBackdrop mode="friends" />, () => screen.getByTestId('home-room-friends', all)],
])('%s is asked for again', async (_, picture, find) => {
  await render(picture());
  const first = find();
  await fail(first);
  await pass(1500);
  expect(find()).not.toBe(first);
});

it("a way to play stands on its own colour while its card's picture is away", async () => {
  const at = { clock: makeMutable(0), heading: makeMutable<1 | -1>(1), to: makeMutable<Bound>('room') };
  const { cards } = homeLayout({ width: 844, height: 390 }, { top: 0, bottom: 0, left: 0, right: 0 });
  await render(
    <HomeCards
      cards={[{ mode: 'friends', name: ['Friends'], label: 'Friends' }]}
      front={0}
      chosen
      turn={makeMutable(0)}
      deal={makeMutable(1)}
      flight={at}
      flies={null}
      field={cards}
      taken={false}
      onTake={() => {}}
      onRefuse={() => {}}
      onChoose={() => {}}
      onPlay={() => {}}
    />
  );
  expect(screen.queryByTestId('home-card-plain-friends', all)).toBeNull();
  await fail(screen.getByTestId('home-card-face-friends', all));
  expect(screen.getByTestId('home-card-plain-friends', all)).toBeTruthy();
});
