import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { View } from 'react-native';
import { render } from '@testing-library/react-native';
import { setMotion } from './harness/env';

const { ambient, ambientHold, thereAndBack, useAmbient } = require('@/lib/motion') as typeof import('@/lib/motion');

const BLINK = thereAndBack({ opacity: 0.4 }, { opacity: 1 });
function Looping({ on }: { on: boolean }) {
  const style = useAmbient(on ? { keyframes: BLINK, duration: 1000 } : null);
  return <View testID="looping" style={style} />;
}
const styleOf = (view: Awaited<ReturnType<typeof render>>) => view.getByTestId('looping').props.style;

describe('useAmbient', () => {
  it('returns nothing under reduced motion', async () => {
    await setMotion('on');
    const view = await render(<Looping on />);
    expect(styleOf(view)).toBeUndefined();
    await view.unmount();
  });

  it('returns an endless animation style at full motion, and nothing when not asked', async () => {
    await setMotion('off');
    const view = await render(<Looping on />);
    expect(styleOf(view)).toMatchObject({ animationName: BLINK, animationDuration: '1000ms', animationIterationCount: 'infinite' });
    await view.rerender(<Looping on={false} />);
    expect(styleOf(view)).toBeUndefined();
    await view.unmount();
  });
});

describe('ambientHold', () => {
  it('is undefined on native, where there is no compositor track to hold', () => {
    expect(ambientHold).toBeUndefined();
  });

  it('leaves a keyframe its own timing', () => {
    const keyframes = { '0%': { opacity: 0, animationTimingFunction: 'step-end' }, '100%': { opacity: 1 } } as never;
    expect(ambient({ keyframes, duration: 1000 })).toMatchObject({ animationName: keyframes });
  });
});
