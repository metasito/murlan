// tests/native/ambientHandle.test.tsx — an ambient CSS animation is found on the page once and held: `getAnimations()` flushes
// style, so asking for it on every drift check keeps a table at rest recalculating (rule 51).
import { describe, it, expect, jest } from '@jest/globals';

import { ambientPlace, steerAmbient } from '@/lib/motion';

const animation = (progress: number, duration: number, currentTime: number | null = 500, delay = 0) => ({
  currentTime,
  effect: { getComputedTiming: () => ({ progress, duration }), getTiming: () => ({ delay }) },
  pause: jest.fn(),
  play: jest.fn(),
});

const elementOf = (...found: ReturnType<typeof animation>[][]) => {
  const getAnimations = jest.fn<() => unknown[]>();
  found.forEach((animations) => getAnimations.mockReturnValueOnce(animations));
  getAnimations.mockReturnValue(found.at(-1) ?? []);
  return { element: { getAnimations } as unknown as Element, getAnimations };
};

describe('an ambient animation handle', () => {
  it("reads a running animation's place without asking the element again", () => {
    const { element, getAnimations } = elementOf([animation(0.25, 4000)]);
    expect(ambientPlace(element)).toBe(1);
    expect(ambientPlace(element)).toBe(1);
    expect(getAnimations).toHaveBeenCalledTimes(1);
  });

  it('steers a held handle without asking again', () => {
    const held = animation(0.25, 4000);
    const { element, getAnimations } = elementOf([held]);
    ambientPlace(element);
    steerAmbient(element, { place: 2 });
    steerAmbient(element, { paused: true });
    steerAmbient(element, { paused: false });
    expect(held.currentTime).toBe(2000);
    expect(held.pause).toHaveBeenCalledTimes(1);
    expect(held.play).toHaveBeenCalledTimes(1);
    expect(getAnimations).toHaveBeenCalledTimes(1);
  });

  it('steers a delayed animation to its place counting the delay in', () => {
    const delayed = animation(0.25, 4000, 500, -500);
    const { element } = elementOf([delayed]);
    steerAmbient(element, { place: 2 });
    expect(delayed.currentTime).toBe(1500);
  });

  it('asks again once the held animation is cancelled', () => {
    const first = animation(0.25, 4000);
    const second = animation(0.5, 2000);
    const { element, getAnimations } = elementOf([first], [second]);
    expect(ambientPlace(element)).toBe(1);
    first.currentTime = null;
    expect(ambientPlace(element)).toBe(1);
    expect(getAnimations).toHaveBeenCalledTimes(2);
    expect(ambientPlace(element)).toBe(1);
    expect(getAnimations).toHaveBeenCalledTimes(2);
  });

  it('holds nothing for an element with no animation', () => {
    const { element, getAnimations } = elementOf([]);
    expect(ambientPlace(element)).toBeNull();
    expect(ambientPlace(element)).toBeNull();
    expect(getAnimations).toHaveBeenCalledTimes(2);
  });
});
