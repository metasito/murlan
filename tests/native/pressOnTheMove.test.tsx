// tests/native/pressOnTheMove.test.tsx — a press on a view Reanimated has moved since React Native last laid it out, which
// measures it where it stood (Pressability.js, `_measureResponderRegion`).
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { Pressable } from '@/components/parts/Pressable';

type Touch = { pageX: number; pageY: number };
const STOOD = { x: 400, y: 300, w: 100, h: 50 };

async function presses(path: Touch[]) {
  const onPress = jest.fn();
  const onPressIn = jest.fn();
  const view = await render(<Pressable testID="key" onPress={onPress} onPressIn={onPressIn} />);
  const at = (nativeEvent: Touch) => ({
    nativeEvent,
    persist() {},
    currentTarget: { measure: (told: (...box: number[]) => void) => told(0, 0, STOOD.w, STOOD.h, STOOD.x, STOOD.y) },
  });
  const tell = (handler: string, touch: Touch) => act(async () => view.getByTestId('key').props[handler](at(touch)));
  await tell('onResponderGrant', path[0]);
  for (const touch of path.slice(1)) await tell('onResponderMove', touch);
  await tell('onResponderRelease', path[path.length - 1]);
  expect(onPressIn).toHaveBeenCalledTimes(1);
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

  it('is still called off by sliding away', async () => {
    expect(await presses([{ pageX: 700, pageY: 320 }, { pageX: 760, pageY: 320 }])).toBe(0);
  });

  it('strays as far as React Native lets it where the view has not moved', async () => {
    expect(await presses([{ pageX: 495, pageY: 320 }, { pageX: 515, pageY: 320 }])).toBe(1);
    expect(await presses([{ pageX: 495, pageY: 320 }, { pageX: 525, pageY: 320 }])).toBe(0);
  });
});
