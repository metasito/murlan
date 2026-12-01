// tests/native/roundVoteTally.test.tsx — another seat's next-hand vote is heard as the room's seats are,
// and the tally filling as the room filling; the viewer's own vote is the screen's haptic, not this.
import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { render } from '@testing-library/react-native';
import { RoundVote } from '@/components/table/notices/netNotes';
import { bootFeedback, sounds } from './helpers/feedback';

const noop = () => {};
const vote = (votes: number, voted: boolean) => <RoundVote scale={1} votes={votes} voted={voted} total={3} onPress={noop} />;

describe("the next-hand vote's tally", () => {
  beforeEach(async () => {
    await bootFeedback();
  });

  it("sounds each other seat's vote, and the room full on the last", async () => {
    const r = await render(vote(0, false));
    await r.rerender(vote(1, false));
    expect(sounds()).toEqual(['seat_fill']);
    await r.rerender(vote(2, true));
    await r.rerender(vote(3, true));
    expect(sounds()).toEqual(['seat_fill', 'seat_fill', 'room_full']);
    await r.unmount();
  });

  it("is silent for the viewer's own vote, even the one that fills the tally", async () => {
    const r = await render(vote(1, false));
    await r.rerender(vote(2, true));
    await r.rerender(vote(2, true));
    expect(sounds()).toEqual([]);
    const last = await render(vote(2, false));
    await last.rerender(vote(3, true));
    expect(sounds()).toEqual([]);
    await r.unmount();
    await last.unmount();
  });

  it('is silent on mounting over votes already cast, and on the tally falling', async () => {
    const r = await render(vote(2, true));
    await r.rerender(vote(1, true));
    expect(sounds()).toEqual([]);
    await r.unmount();
  });
});
