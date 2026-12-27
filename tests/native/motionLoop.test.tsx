import { describe, it, expect } from '@jest/globals';

const { withTiming } = require('react-native-reanimated') as typeof import('react-native-reanimated');
const { repeatTimes } = require('@/lib/motion') as typeof import('@/lib/motion');

describe('repeatTimes', () => {
  it('runs nothing for a count under one, where withRepeat would loop forever', () => {
    const cycle = withTiming(1, { duration: 10 });
    expect(repeatTimes(cycle, 0)).toBeNull();
    expect(repeatTimes(cycle, Number.NaN)).toBeNull();
    expect(repeatTimes(cycle, -1)).toBeNull();
    expect(repeatTimes(cycle, 2)).not.toBeNull();
  });
});
