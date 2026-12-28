// The finished logo stands until home's small pictures are in, and no longer than its limit.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { homeLayout } from '@/components/homeCardField';
import { OpeningFilm } from '@/components/OpeningFilm';
import * as sharp from '@/lib/sharp';
import { renderApp } from './harness/renderApp';

const onReveal = jest.fn();
const onEnd = jest.fn();
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => void jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

async function play() {
  const size = { width: 874, height: 402 };
  const layout = homeLayout(size, { top: 0, bottom: 0, left: 0, right: 0 });
  await renderApp(
    <OpeningFilm whole={false} standing flies mark={makeMutable(1)} room="online" layout={layout} onStart={() => {}} onReveal={onReveal} onEnd={onEnd} />
  );
  const pictures = screen.getByTestId('opening-film', { includeHiddenElements: true }).queryAll((node) => node.type === 'Image' && !!node.props.onLoad);
  for (const picture of pictures) await fireEvent(picture, 'load');
}

it('hands home over as soon as its pictures are in', async () => {
  let come!: () => void;
  jest.spyOn(sharp, 'smallPicturesIn').mockReturnValue(new Promise<void>((resolve) => (come = resolve)));
  await play();
  await wait(2300);
  expect(onReveal).not.toHaveBeenCalled();
  come();
  await wait(100);
  expect(onReveal).toHaveBeenCalledTimes(1);
  await wait(1500);
  expect(onEnd).toHaveBeenCalledTimes(1);
});

it('hands it over without them after its limit', async () => {
  jest.spyOn(sharp, 'smallPicturesIn').mockReturnValue(new Promise(() => {}));
  await play();
  await wait(2700);
  expect(onReveal).not.toHaveBeenCalled();
  await wait(500);
  expect(onReveal).toHaveBeenCalledTimes(1);
});
