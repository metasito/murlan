import { describe, it, expect } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { useReceivedMark } from '@/components/table/receivedMark';

type In = { receivedId?: string; round: number; moveSeq: number; ownPlay: boolean };
const mark = (initial: In) => renderHook((p: In) => useReceivedMark(p), { initialProps: initial });

describe('the received-card mark', () => {
  it('marks the card the exchange handed over, until the first own play', async () => {
    const h = await mark({ receivedId: '2_spades', round: 1, moveSeq: 0, ownPlay: false });
    expect(h.result.current).toBe('2_spades');
    await h.rerender({ round: 1, moveSeq: 1, ownPlay: false });
    expect(h.result.current).toBe('2_spades');
    await h.rerender({ round: 1, moveSeq: 2, ownPlay: true });
    expect(h.result.current).toBeNull();
    await h.rerender({ round: 1, moveSeq: 3, ownPlay: false });
    expect(h.result.current).toBeNull();
  });

  it('stays cleared while the exchange still names the same card', async () => {
    const h = await mark({ receivedId: '2_spades', round: 1, moveSeq: 0, ownPlay: false });
    await h.rerender({ receivedId: '2_spades', round: 1, moveSeq: 1, ownPlay: true });
    expect(h.result.current).toBeNull();
  });

  it('is absent after a new deal', async () => {
    const h = await mark({ receivedId: '2_spades', round: 1, moveSeq: 0, ownPlay: false });
    await h.rerender({ round: 2, moveSeq: 0, ownPlay: false });
    expect(h.result.current).toBeNull();
  });

  it('re-arms when the same id is received in a later round', async () => {
    const h = await mark({ receivedId: '2_spades', round: 1, moveSeq: 0, ownPlay: false });
    await h.rerender({ round: 1, moveSeq: 1, ownPlay: true });
    await h.rerender({ round: 2, moveSeq: 0, ownPlay: false });
    await h.rerender({ receivedId: '2_spades', round: 2, moveSeq: 0, ownPlay: false });
    expect(h.result.current).toBe('2_spades');
  });
});
