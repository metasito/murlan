// tests/native/slider.test.tsx — that a finger reaches the drag needs a real gesture
// recognizer to prove, which only tests/e2e (Playwright) can drive. What this
// suite can see is what the drag does once it is one, and the a11y contract #342 is built around: VoiceOver/TalkBack
// reach the control as "adjustable" with a live value, and the same
// increment/decrement path a screen reader uses is exercised directly.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { Slider } from '@/components/Slider';
import { getAnimatedStyle } from './harness/animatedStyle';
import { bootFeedback, haptics } from './helpers/feedback';

function Probe({
  initial,
  disabled,
}: {
  initial: number;
  disabled?: boolean;
}) {
  const [value, setValue] = React.useState(initial);
  return (
    <Slider
      value={value}
      onValueChange={setValue}
      a11yLabel="Sound effect volume"
      valueText={`${Math.round(value * 100)}%`}
      disabled={disabled}
    />
  );
}

async function increment() {
  await act(async () => {
    fireEvent(screen.getByLabelText('Sound effect volume'), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
  });
}

async function decrement() {
  await act(async () => {
    fireEvent(screen.getByLabelText('Sound effect volume'), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
  });
}

const TRAVEL = 200;
const THUMB = 24;
const laidOut = () => fireEvent(screen.getByLabelText('Sound effect volume'), 'layout', { nativeEvent: { layout: { width: TRAVEL + THUMB } } });

describe('Slider', () => {
  it('draws neither its thumb nor its fill before it knows where they stand', async () => {
    await render(<Probe initial={0.5} />);
    const moving = () => {
      const [track, thumb] = screen.getByLabelText('Sound effect volume').children as ReturnType<typeof screen.getByLabelText>[];
      return [thumb, (track.children[0] as typeof track).children[0] as typeof track].map((part) => getAnimatedStyle(part as never) as { opacity: number; transform: object[] });
    };
    expect(moving().map(({ opacity }) => opacity)).toEqual([0, 0]);
    await act(async () => void laidOut());
    await act(async () => void (await new Promise((done) => setTimeout(done, 50))));
    expect(moving().map(({ opacity }) => opacity)).toEqual([1, 1]);
    expect(moving()[0]!.transform).toEqual([{ translateX: TRAVEL / 2 }]);
  });

  it('ticks once as a drag reaches silence and once as it reaches full, and nowhere between', async () => {
    await bootFeedback();
    await render(<Probe initial={0.5} />);
    await act(async () => void laidOut());
    const drag = createGestureController(getByGestureTestId('Sound effect volume'));
    const to = (translationX: number) => act(async () => drag.update({ translationX }));
    await act(async () => {
      drag.begin();
      drag.activate({ translationX: 0 });
    });
    await to(-50);
    expect(haptics()).toEqual([]);
    for (const past of [-110, -130, -150]) await to(past);
    expect(haptics()).toEqual(['impactLight']);
    await to(0);
    for (const past of [110, 130]) await to(past);
    expect(haptics()).toEqual(['impactLight', 'impactLight']);
    await act(async () => drag.end());
  });

  it('is reachable as an adjustable control with a live value', async () => {
    await render(<Slider value={0.65} onValueChange={() => {}} a11yLabel="Music volume" valueText="65%" />);
    const control = screen.getByLabelText('Music volume');
    // Without `accessible` a View is no element at all on iOS, and the
    // children carrying the label are hidden.
    expect(control.props.accessible).toBe(true);
    expect(control.props.accessibilityRole).toBe('adjustable');
    expect(control.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 65, text: '65%' });
  });

  // The spoken value is the label, not the number, so the range it is reported
  // over must not change a word of what a screen reader says.
  it('still speaks the percentage it always did', async () => {
    await render(
      <Slider value={0.42} onValueChange={() => {}} a11yLabel="Music volume" valueText="42%" />
    );
    expect(screen.getByLabelText('Music volume').props.accessibilityValue.text).toBe('42%');
  });

  it('declares the increment/decrement actions VoiceOver drives an adjustable control with', async () => {
    await render(<Slider value={0.5} onValueChange={() => {}} a11yLabel="Music volume" valueText="50%" />);
    const names = screen.getByLabelText('Music volume').props.accessibilityActions.map(
      (a: { name: string }) => a.name
    );
    expect(names).toEqual(expect.arrayContaining(['increment', 'decrement']));
  });

  it('increment/decrement step the value and clamp at the ends', async () => {
    await render(<Probe initial={0.98} />);
    await increment();
    expect(screen.getByLabelText('Sound effect volume').props.accessibilityValue.now).toBe(100);
    await increment();
    expect(screen.getByLabelText('Sound effect volume').props.accessibilityValue.now).toBe(100);
  });

  it('on the web, Home and End go to the ends without scrolling the page, and Tab is left alone', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    await render(<Probe initial={0.42} />);
    const control = () => screen.getByLabelText('Sound effect volume');
    const preventDefault = jest.fn();
    const key = (name: string) => act(async () => void fireEvent(control(), 'keyDown', { nativeEvent: { key: name }, preventDefault }));
    await key('End');
    expect(control().props.accessibilityValue.now).toBe(100);
    await key('Home');
    expect(control().props.accessibilityValue.now).toBe(0);
    expect(preventDefault).toHaveBeenCalledTimes(2);
    await key('Tab');
    expect(preventDefault).toHaveBeenCalledTimes(2);
    os.restore();
  });

  it('decrement never drops below zero', async () => {
    await render(<Probe initial={0.02} />);
    await decrement();
    expect(screen.getByLabelText('Sound effect volume').props.accessibilityValue.now).toBe(0);
    await decrement();
    expect(screen.getByLabelText('Sound effect volume').props.accessibilityValue.now).toBe(0);
  });

  it('a stored value from an old build renders at its true position, not snapped to a preset', async () => {
    await render(<Slider value={0.42} onValueChange={() => {}} a11yLabel="Music volume" valueText="42%" />);
    expect(screen.getByLabelText('Music volume').props.accessibilityValue.now).toBe(42);
  });

  it('reports itself disabled and ignores the accessibility action', async () => {
    const onValueChange = jest.fn();
    await render(
      <Slider value={0.5} onValueChange={onValueChange} a11yLabel="Sound effect volume" valueText="50%" disabled />
    );
    const control = screen.getByLabelText('Sound effect volume');
    expect(control.props.accessibilityState?.disabled).toBe(true);
    await act(async () => {
      fireEvent(control, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    });
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
