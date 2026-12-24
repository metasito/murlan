// tests/native/noticeMarks.test.tsx — the marks the strings no longer carry are drawn
// beside them: the last play's own cards in the bar, the double
// Joker's under the pile, the warning on the offline pill, and the online dot
// on a friend's row (friendsPresenceRow.test.tsx).
import { describe, expect, it } from '@jest/globals';
import React from 'react';
import { render, within } from '@testing-library/react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { HudComboPill, OfflinePill, PileNote } from '@/components/table/notices/hud';
import { exchangeNotes } from '@/components/table/exchangeModel';
import { t } from '@/lib/i18n';

const HIDDEN = { includeHiddenElements: true };
const glyph = (name: keyof typeof Ionicons.glyphMap) => String.fromCodePoint(Number(Ionicons.glyphMap[name]));

describe('a mark a string used to carry is drawn as an icon', () => {
  it.each([['all', 5], ['ends', 2], ['none', 0]] as const)("the bar's last play draws its cards: %s", async (cards, drawn) => {
    const run = (['3', '4', '5', '6', '7'] as const).map((rank) => ({ id: rank, rank, suit: 'clubs' as const, isJoker: false }));
    const view = await render(<HudComboPill scale={1} room={161} play={{ cards: run, fit: { cards, lines: ['Scala', '×5'], size: 12, w: 0 } }} />);
    expect(view.queryAllByTestId('notice-card', HIDDEN)).toHaveLength(drawn);
    view.getByText('Scala\n×5', HIDDEN);
    await view.unmount();
  });

  it('the pile note marks the double Joker, and only it', async () => {
    const shown = { winnerName: 'A', loserName: 'B', winnerIdx: 0, loserIdx: 1, twoJokers: true, oneWay: false };
    const stages = { key: '', receive: 'rest', give: 'waiting', ready: false } as const;
    const closed = { open: false, viewerIsWinner: false, viewerIsLoser: false, winner: null, loser: null } as const;
    const { pillNote } = exchangeNotes({ shown, stages, live: closed, players: [{ name: 'A' }, { name: 'B' }] as never, viewerSeat: 2, spectating: true, t });
    const view = await render(<PileNote scale={1} note={pillNote!} />);
    within(view.getByTestId('notice-pileNote', HIDDEN)).getByText(glyph('star'), HIDDEN);
    await view.rerender(<PileNote scale={1} note={{ text: 'x', testID: 'n' }} />);
    expect(view.queryByTestId('pile-note-joker', HIDDEN)).toBeNull();
    await view.unmount();
  });

  it('the offline pill carries the warning', async () => {
    const view = await render(<OfflinePill scale={1} />);
    within(view.getByTestId('notice-offline', HIDDEN)).getByText(glyph('warning'), HIDDEN);
    await view.unmount();
  });
});
