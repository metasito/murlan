// tests/native/roundVoteTally.test.tsx — another seat's next-hand vote is heard as the room's seats are,
// and the tally filling as the room filling, on the round's vote and the match's rematch alike; the
// viewer's own vote is the screen's haptic, except that it fills the room when it is the last.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { render } from '@testing-library/react-native';
import { OnwardKey } from '@/components/table/actions';
import { MatchBoardButtons } from '@/components/table/matchBoard';
import { event } from '@/lib/device/feedback';
import { bootFeedback, ctxAt, settle, sounds, startsOf } from './helpers/feedback';

const noop = () => {};
const round = (votes: number, voted: boolean) => <OnwardKey ready={{ votes, voted, total: 3 }} testID="next" a11yLabel="Next" size={50} width={100} scale={1} onPress={noop} />;
const match = (votes: number, voted: boolean) => (
  <MatchBoardButtons
    unit={1}
    live
    actions={{ onHome: noop, again: { onPress: noop, testID: 'again', tally: { votes, voted, total: 3 } } }}
  />
);

describe.each([
  ['the next-hand vote', round],
  ["the match's rematch", match],
])("%s's tally", (_name, vote) => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("sounds each other seat's vote, and the room full on the last", async () => {
    const r = await render(vote(0, false));
    await r.rerender(vote(1, false));
    await settle(500);
    expect(sounds()).toEqual(['seat_fill']);
    await r.rerender(vote(2, true));
    await settle(500);
    await r.rerender(vote(3, true));
    await settle(500);
    expect(sounds()).toEqual(['seat_fill', 'room_full']);
    await r.unmount();
  });

  it("is silent for the viewer's own vote short of the last", async () => {
    const r = await render(vote(1, false));
    await r.rerender(vote(2, true));
    await r.rerender(vote(2, true));
    await settle();
    expect(sounds()).toEqual([]);
    await r.unmount();
  });

  it("sounds the room full for the viewer's own vote when it is the last", async () => {
    const r = await render(vote(2, false));
    await r.rerender(vote(3, true));
    await settle();
    expect(sounds()).toEqual(['room_full']);
    await r.unmount();
  });

  it('is silent on mounting over votes already cast, and on the tally falling', async () => {
    const r = await render(vote(2, true));
    await r.rerender(vote(1, true));
    await settle();
    expect(sounds()).toEqual([]);
    await r.unmount();
  });

  it('waits out a sting a vote arrives over', async () => {
    const at = performance.now() + 500;
    event([{ kind: 'roundOver', outcome: 'lost' }], at);
    const r = await render(vote(0, false));
    await settle();
    await r.rerender(vote(1, false));
    await settle();
    expect(startsOf('seat_fill')).toEqual([expect.closeTo(ctxAt(at) + 1, 3)]);
    await r.unmount();
  });
});
