import { describe, expect, it } from '@jest/globals';

const { ownLayer } = require('@/lib/motion') as typeof import('@/lib/motion');

describe('ownLayer', () => {
  it('gives a browser the hint while the view moves, and takes it back once it does not', () => {
    expect(ownLayer(true, true)).toEqual({ willChange: 'transform, opacity' });
    expect(ownLayer(false, true)).toEqual({ willChange: 'auto' });
  });

  it('writes nothing in the app, where it would take the style off the quick path', () => {
    expect(ownLayer(true)).toEqual({});
    expect(ownLayer(false)).toEqual({});
  });
});
