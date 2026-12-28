import { describe, expect, it } from '@jest/globals';

const { faded, inPixels, lightInSteps, ownLayer, underway } = require('@/lib/motion') as typeof import('@/lib/motion');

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

describe('faded', () => {
  it('leaves nothing to paint on a page at 0, and hides under what hides it otherwise', () => {
    expect(faded(0, true)).toEqual({ opacity: 0, visibility: 'hidden' });
    expect(faded(0.4, true)).toEqual({ opacity: 0.4, visibility: 'inherit' });
  });

  it('is the opacity alone in the app', () => {
    expect(faded(0)).toEqual({ opacity: 0 });
    expect(faded(0.4)).toEqual({ opacity: 0.4 });
  });
});

describe('underway', () => {
  it('is false at both ends of the way', () => {
    expect([-0.1, 0, 0.5, 1, 1.1].map((share) => underway(share))).toEqual([false, false, true, false, false]);
  });
});

describe('inPixels', () => {
  it('holds both ends, never strays half a step, and changes no more often than there are thirds of a point to go', () => {
    const shares = Array.from({ length: 101 }, (_, i) => i / 100);
    for (const reach of [0, 0.1, 2, 7.4]) {
      const drawn = shares.map((share) => inPixels(share, reach));
      expect([drawn[0], drawn[100]]).toEqual([0, 1]);
      expect(new Set(drawn).size).toBeLessThanOrEqual(Math.max(1, Math.ceil(reach * 3)) + 1);
      drawn.forEach((share, i) => expect(Math.abs(share - shares[i]) * reach).toBeLessThanOrEqual(1 / 6 + 1e-9));
    }
  });
});

describe('lightInSteps', () => {
  it('is out and full exactly at its ends, and never a fortieth from where it was between them', () => {
    expect([lightInSteps(0), lightInSteps(1)]).toEqual([0, 1]);
    for (let level = 0; level <= 1; level += 0.003) expect(Math.abs(lightInSteps(level) - level)).toBeLessThanOrEqual(1 / 40 + 1e-9);
  });

  it('leaves a light standing at the level it was given', () => {
    for (const level of [0.35, 0.55, 0.6]) expect(lightInSteps(level)).toBeCloseTo(level, 10);
  });
});
