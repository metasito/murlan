import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { render } from '@testing-library/react-native';

jest.mock('@/components/table/dealPose', () => {
  const actual = jest.requireActual<typeof import('@/components/table/dealPose')>('@/components/table/dealPose');
  return { ...actual, __esModule: true, handDealArc: jest.fn(actual.handDealArc) };
});

import { handDealArc } from '@/components/table/dealPose';
import { HAND_SCALE, HAND_SCALE_ON_TURN } from '@/components/cardFaceModel';
import { along, frame, handPoses, table } from './helpers/dealTable';
import { bootFeedback } from './helpers/feedback';
import { setMotion } from './harness/env';

describe("how the viewer's hand is dealt", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("lifts and turns each of the viewer's dealt cards by its arc", async () => {
    const actual = jest.requireActual<typeof import('@/components/table/dealPose')>('@/components/table/dealPose');
    const firstShown = async (lift: number) => {
      jest.mocked(handDealArc).mockImplementation(() => ({ lift, rot: 33, scale: 0.5 }));
      const r = await render(table());
      for (let i = 0; i < 80; i++) {
        await frame();
        const k = handPoses().findIndex((p) => p.opacity === 1);
        if (k < 0) continue;
        const p = handPoses()[k];
        await r.unmount();
        return { i, k, ty: along(p, 'translateY'), rot: p.transform?.find((t) => 'rotate' in t)?.rotate, scale: along(p, 'scaleX') };
      }
      throw new Error('no dealt card shown');
    };
    try {
      const flat = await firstShown(0);
      const lifted = await firstShown(100);
      expect([lifted.i, lifted.k]).toEqual([flat.i, flat.k]);
      expect(lifted.ty - flat.ty).toBeCloseTo(-100);
      expect(flat.rot).toBe('33deg');
      expect(flat.scale).toBeCloseTo((0.5 * HAND_SCALE) / HAND_SCALE_ON_TURN);
    } finally {
      jest.mocked(handDealArc).mockImplementation(actual.handDealArc);
    }
  });

  it('lays the hand in place when reduced motion comes on mid-deal', async () => {
    const r = await render(table());
    for (let t = 0; t < 400; t += 16) await frame();
    expect(handPoses().some((p) => p.opacity !== 1)).toBe(true);
    await setMotion('on');
    await r.rerender(table());
    for (let t = 0; t < 400; t += 16) await frame();
    expect(handPoses().map((p) => [p.opacity, along(p, 'scaleX')])).toEqual(Array(13).fill([1, 1]));
    await r.unmount();
  });

  it('lays the hand in place under reduced motion, from the first frame', async () => {
    await setMotion('on');
    const r = await render(table());
    for (let t = 0; t < 1200; t += 16) {
      await frame();
      expect(handPoses().map((p) => [p.opacity, along(p, 'scaleX')])).toEqual(Array(13).fill([1, 1]));
    }
    await r.unmount();
  });
});
