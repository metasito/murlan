// tests/native/opening.test.tsx — the opening never keeps home from a player: it steps aside for a
// tap, for a film that does not arrive, and for a player who asked for less motion.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { openingChunk } from '@/components/openingChunk';
import { renderApp } from './harness/renderApp';
import { setStoredMotion } from './harness/env';
import * as feedback from '@/lib/device/feedback';

let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useSegments: () => [], router: { push: jest.fn() } }));
jest.mock('@/components/openingChunk', () => ({ openingChunk: jest.fn() }));

type Chunk = Awaited<ReturnType<typeof openingChunk>>;
const load = jest.mocked(openingChunk);
let film: Parameters<Chunk['OpeningFilm']>[0] | undefined;
const chunk = {
  OpeningFilm: (props: Parameters<Chunk['OpeningFilm']>[0]) => {
    film = props;
    return <Text>film</Text>;
  },
} as Chunk;

function Stage() {
  const { useOpening } = jest.requireActual<typeof import('@/components/openingStage')>('@/components/openingStage');
  return <Text testID="stage">{useOpening().stage}</Text>;
}

function screens() {
  const { Opening } = jest.requireActual<typeof import('@/components/Opening')>('@/components/Opening');
  return (
    <>
      <Stage />
      <Opening />
    </>
  );
}

const { setOpeningStage } = jest.requireActual<typeof import('@/components/openingStage')>('@/components/openingStage');

async function open() {
  setOpeningStage('covered');
  return renderApp(screens());
}

const stage = () => screen.getByTestId('stage').props.children;
const film_ = () => screen.queryByText('film', { includeHiddenElements: true });
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  film = undefined;
  mockPath = '/';
  load.mockResolvedValue(chunk);
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the opening', () => {
  it('plays, hands home over, and is gone once the logo has landed', async () => {
    const r = await open();
    await wait(100);
    expect(film_()).toBeTruthy();
    await act(async () => film!.onStart());
    await wait(2000);
    expect(stage()).toBe('covered');
    await act(async () => film!.onReveal());
    expect(stage()).toBe('reveal');
    await act(async () => film!.onEnd());
    expect(stage()).toBe('done');
    await wait(150);
    expect(screen.queryByTestId('opening', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it.each([
    ['before home is dealt', false],
    ['while the logo flies to its place', true],
  ])('goes with a player who opens another screen %s', async (_when, revealed) => {
    const r = await open();
    await wait(100);
    await act(async () => film!.onStart());
    if (revealed) await act(async () => film!.onReveal());
    mockPath = '/rules';
    await r.rerender(screens());
    expect(stage()).toBe('done');
    await wait(600);
    expect(screen.queryByTestId('opening', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it('ends as home goes, before the next screen is there, and its logo never turns back from its way there', async () => {
    const event = jest.spyOn(feedback, 'event');
    const r = await open();
    await wait(100);
    await act(async () => film!.onStart());
    await act(async () => film!.onReveal());
    expect(film!.mark.get()).toBe(1);
    await act(async () => setOpeningStage('done'));
    await wait(150);
    expect(film!.mark.get()).toBe(0);
    mockPath = '/lobby';
    await r.rerender(screens());
    expect(film!.flies).toBe(true);
    await wait(400);
    expect(screen.queryByTestId('opening', { includeHiddenElements: true })).toBeNull();
    expect(event).not.toHaveBeenCalled();
    event.mockRestore();
    await r.unmount();
  });

  it('is gone at the end of its film on any screen', async () => {
    const r = await open();
    await wait(100);
    await act(async () => film!.onStart());
    mockPath = '/game';
    await act(async () => film!.onEnd());
    expect(stage()).toBe('done');
    await wait(150);
    expect(screen.queryByTestId('opening', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it('is ended by a tap', async () => {
    const r = await open();
    await wait(100);
    await act(async () => {
      fireEvent(screen.getByTestId('opening', { includeHiddenElements: true }), 'responderRelease');
    });
    expect(stage()).toBe('done');
    await r.unmount();
  });

  it('gives home up to the player when the film does not arrive', async () => {
    load.mockReturnValue(new Promise(() => {}));
    const r = await open();
    await wait(4900);
    expect(stage()).toBe('covered');
    await wait(200);
    expect(stage()).toBe('done');
    await r.unmount();
  });

  it('keeps no player who asked for less motion waiting for a film they will not see', async () => {
    await setStoredMotion('on');
    load.mockReturnValue(new Promise(() => {}));
    const r = await open();
    await wait(100);
    expect(stage()).toBe('done');
    await r.unmount();
  });

  it('gives home up when the film never has its pictures', async () => {
    const r = await open();
    await wait(5100);
    expect(stage()).toBe('done');
    await r.unmount();
  });

  it('sounds once, when the logo has landed', async () => {
    const event = jest.spyOn(feedback, 'event');
    const r = await open();
    await wait(100);
    await act(async () => film!.onStart());
    await act(async () => film!.onReveal());
    expect(event).not.toHaveBeenCalled();
    await act(async () => film!.onEnd());
    await wait(600);
    expect(event.mock.calls).toEqual([[[{ kind: 'opening' }]]]);
    event.mockRestore();
    await r.unmount();
  });

  it('only fades, in silence, for a player who asked for less motion', async () => {
    const event = jest.spyOn(feedback, 'event');
    await setStoredMotion('on');
    const r = await open();
    await wait(100);
    expect(stage()).toBe('done');
    await wait(400);
    expect(film_()).toBeNull();
    expect(event).not.toHaveBeenCalled();
    event.mockRestore();
    await r.unmount();
  });
});
