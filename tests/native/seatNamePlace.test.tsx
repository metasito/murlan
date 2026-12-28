import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { PixelRatio, StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { seatNameSet } from '@/components/seatLayout';
import { NOTICE_FACES } from '@/components/table/noticeModel';
import { roomBeside, seatMarkRow, seatNameRow, type SeatMarkState } from '@/components/table/seatWords';
import { seatLines } from '@/components/tableLayout';
import type { Player } from '@/lib/game/gameEngine';
import { getAnimatedStyle } from './harness/animatedStyle';
import { LAYOUT, OpponentSeat } from './helpers/tableSeat';

const PLAYER: Player = { id: 'player_1', name: 'Besnik', hand: [], type: 'human' };
const SCALE = LAYOUT.scale;
const CARDS = 13;
const MARKS: [string, SeatMarkState, object][] = [
  ['passed', { kind: 'passed' }, { passed: true }],
  ['away', { kind: 'away' }, { reconnecting: { seconds: 60, resetKey: 'a' } }],
];

describe("a seat's words sit where tableRects places them", () => {
  it('a covered name is hidden by a view the arrival writes nothing on', async () => {
    const coming = { clock: makeMutable(1e6), sits: 'right', from: { x: 0, y: 0, w: 84 } } as const;
    const r = await render(<OpponentSeat place="right" player={PLAYER} isActive={false} cardCount={CARDS} coming={coming} nameless />);
    const line = screen.getByTestId('seat-line', { includeHiddenElements: true });
    expect((getAnimatedStyle(line as never) as { opacity: number }).opacity).toBe(1);
    expect(StyleSheet.flatten((line.children[0] as typeof line).props.style).opacity).toBe(0);
    await r.unmount();
  });

  describe.each(['top', 'left', 'right'] as const)('on the %s seat', (place) => {
    const lines = seatLines(LAYOUT, place);
    const at = LAYOUT.seats[place];
    const inSeat = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => ({ left: x - at.x, top: y - at.y, width: w, height: h });

    it("the name's box and face are the ones the solver reads", async () => {
      const r = await render(<OpponentSeat place={place} player={PLAYER} isActive={false} cardCount={CARDS} />);
      expect(StyleSheet.flatten(screen.getByTestId('seat-line').props.style)).toMatchObject(inSeat(seatNameRow(lines.name, PLAYER.name, CARDS, SCALE, 'en', PixelRatio.getFontScale()).rect));
      const name = StyleSheet.flatten(screen.getByTestId('seat-name').props.style);
      const set = seatNameSet(SCALE);
      expect([name.fontFamily, name.fontSize, name.textTransform ?? 'none']).toEqual([NOTICE_FACES[set.face].fontFamily, set.size, 'none']);
      await r.unmount();
    });

    it.each(MARKS)('%s: what became of it stands under the name, or beside it at the top seat', async (_, state, props) => {
      const r = await render(<OpponentSeat place={place} player={PLAYER} isActive={false} cardCount={CARDS} {...props} />);
      const under = inSeat(seatMarkRow(lines.mark, seatNameRow(roomBeside(lines.name, state, SCALE, 'en', PixelRatio.getFontScale()), PLAYER.name, CARDS, SCALE, 'en', PixelRatio.getFontScale()).rect, state, SCALE, 'en', PixelRatio.getFontScale()).rect);
      const boxes = r.container.queryAll((n) => StyleSheet.flatten(n.props.style)?.top === under.top).map((n) => StyleSheet.flatten(n.props.style));
      expect(boxes).toEqual([expect.objectContaining(under)]);
      await r.unmount();
    });
  });
});
