// tests/native/pressOnTheMove.test.tsx — a press on a view Reanimated has moved since React Native last laid it out, which
// measures it where it stood (Pressability.js, `_measureResponderRegion`).
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';

// An iPad, set before the button loads: `pointerHover` is read as its module does.
if (Platform.OS === 'ios') Object.defineProperty(Platform, 'isPad', { get: () => true });
const { Pressable } = require('@/components/parts/Pressable') as typeof import('@/components/parts/Pressable');

type Touch = { pageX: number; pageY: number };
const STOOD = { x: 400, y: 300, w: 100, h: 50 };

async function presses(path: Touch[], hitSlop?: number) {
  const onPress = jest.fn();
  const view = await render(<Pressable testID="key" hitSlop={hitSlop} onPress={onPress} />);
  const at = (touch: Touch) => ({
    nativeEvent: { ...touch, timestamp: path.indexOf(touch) },
    persist() {},
    currentTarget: { measure: (told: (...box: number[]) => void) => told(0, 0, STOOD.w, STOOD.h, STOOD.x, STOOD.y) },
  });
  const tell = (handler: string, touch: Touch) => act(async () => view.getByTestId('key').props[handler](at(touch)));
  await tell('onResponderGrant', path[0]);
  for (const touch of path.slice(1)) await tell('onResponderMove', touch);
  await tell('onResponderRelease', path[path.length - 1]);
  await view.unmount();
  return onPress.mock.calls.length;
}

describe('a press on a view that has moved', () => {
  it.each([
    ['right of where it stood', { pageX: 700, pageY: 320 }],
    ['left of and over it', { pageX: 60, pageY: 40 }],
    ['under it', { pageX: 450, pageY: 480 }],
  ])('is kept while the finger stirs on it, %s', async (_, down) => {
    expect(await presses([down, { pageX: down.pageX + 6, pageY: down.pageY - 6 }])).toBe(1);
  });

  it.each([
    ['on, right of where it stood', { pageX: 700, pageY: 320 }, { pageX: 800, pageY: 320 }],
    ['back, right of where it stood', { pageX: 700, pageY: 320 }, { pageX: 560, pageY: 320 }],
    ['on, left of it', { pageX: 100, pageY: 320 }, { pageX: 10, pageY: 320 }],
    ['back, left of it', { pageX: 100, pageY: 320 }, { pageX: 300, pageY: 320 }],
    ['on, under it', { pageX: 450, pageY: 600 }, { pageX: 450, pageY: 680 }],
    ['back, under it', { pageX: 450, pageY: 600 }, { pageX: 450, pageY: 500 }],
    ['on, over it', { pageX: 450, pageY: 100 }, { pageX: 450, pageY: 30 }],
    ['back, over it', { pageX: 450, pageY: 100 }, { pageX: 450, pageY: 200 }],
  ])('is called off by sliding %s', async (_, down, off) => {
    expect(await presses([down, off])).toBe(0);
  });

  it('strays as far as React Native lets it where the view has not moved', async () => {
    expect(await presses([{ pageX: 495, pageY: 320 }, { pageX: 515, pageY: 320 }])).toBe(1);
    expect(await presses([{ pageX: 495, pageY: 320 }, { pageX: 525, pageY: 320 }])).toBe(0);
  });

  it('strays no further for having left and come back', async () => {
    const [on, away, edge] = [450, 900, 519].map((pageX) => ({ pageX, pageY: 320 }));
    expect(await presses([on, away, edge])).toBe(1);
    expect(await presses([on, away, edge, { pageX: 535, pageY: 320 }])).toBe(0);
  });

  it('is measured anew for a touch React Native tells in the last move\'s own event', async () => {
    const onPress = jest.fn();
    const view = await render(<Pressable testID="key" onPress={onPress} />);
    const pooled = {
      nativeEvent: { pageX: 450, pageY: 320, timestamp: 0 },
      persist() {},
      currentTarget: { measure: (told: (...box: number[]) => void) => told(0, 0, STOOD.w, STOOD.h, STOOD.x, STOOD.y) },
    };
    const tell = (handler: string, pageX: number) => {
      pooled.nativeEvent = { pageX, pageY: 320, timestamp: pooled.nativeEvent.timestamp + 1 };
      return act(async () => view.getByTestId('key').props[handler](pooled));
    };
    await tell('onResponderGrant', 450);
    await tell('onResponderMove', 452);
    await tell('onResponderTerminate', 452);
    await tell('onResponderGrant', 700);
    await tell('onResponderMove', 706);
    await tell('onResponderRelease', 706);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('strays from the hit slop where it lands in that', async () => {
    expect(await presses([{ pageX: 525, pageY: 320 }, { pageX: 545, pageY: 320 }], 30)).toBe(1);
    expect(await presses([{ pageX: 525, pageY: 320 }, { pageX: 555, pageY: 320 }], 30)).toBe(0);
  });
});

describe('under a pointer or the eyes', () => {
  it.each([
    ['a key', {}, true],
    ['a key styled by its press', { style: () => ({ opacity: 1 }) }, true],
    ['a dead key', { disabled: true }, false],
    ['the dark beside a sheet', { accessible: false }, false],
  ])('%s lights up only on an iPad and alive', async (_, props, alive) => {
    const view = await render(<Pressable testID="key" {...props} />);
    const style = StyleSheet.flatten(view.getByTestId('key').props.style);
    expect(style?.cursor).toBe(alive && Platform.OS === 'ios' ? 'pointer' : undefined);
    await view.unmount();
  });
});
