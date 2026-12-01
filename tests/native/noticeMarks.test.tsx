// tests/native/noticeMarks.test.tsx — the marks the strings no longer carry are drawn
// beside them: the bomb's and the royal straight's on the HUD pill, the double
// Joker's under the pile, the warning on the offline pill, and the online dot
// on a friend's row (friendsPresenceRow.test.tsx).
import { describe, expect, it } from '@jest/globals';
import React from 'react';
import { render, within } from '@testing-library/react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { HudComboPill, OfflinePill, PileNote } from '@/components/table/notices/hud';
import { exchangeNotes } from '@/components/table/exchangeModel';
import { comboMark } from '@/lib/comboName';
import { t } from '@/lib/i18n';

const HIDDEN = { includeHiddenElements: true };
const glyph = (name: keyof typeof Ionicons.glyphMap) => String.fromCodePoint(Number(Ionicons.glyphMap[name]));

describe('a mark a string used to carry is drawn as an icon', () => {
  it.each([
    ['bomb', glyph('flame')],
    ['royal_straight', glyph('star')],
  ] as const)('the HUD pill marks a %s', async (type, drawn) => {
    const view = await render(<HudComboPill scale={1} play={{ name: 'Besnik', combo: 'x', mark: comboMark(type) }} />);
    within(view.getByTestId('notice-hudCombo', HIDDEN)).getByText(drawn, HIDDEN);
    await view.unmount();
  });

  it('the HUD pill draws no mark for an ordinary play', async () => {
    const view = await render(<HudComboPill scale={1} play={{ name: 'Besnik', combo: 'x', mark: comboMark('pair') }} />);
    expect(view.queryByTestId('hud-combo-mark', HIDDEN)).toBeNull();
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
