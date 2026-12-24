// tests/native/matchBoardFinish.test.tsx — a lost match's board says where the viewer finished, as an
// ordinal of the table's size, and the board's keys read as the table's keys do.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { MatchBoardButtons, MatchWinnerBox, matchWinnerSpoken, type MatchWinner } from '@/components/table/matchBoard';
import { Colors, Font, PressedFace } from '@/lib/theme';
import { t } from '@/lib/i18n';

const HIDDEN = { includeHiddenElements: true };
const faceFill = () => StyleSheet.flatten(screen.getAllByTestId('board-key-face', HIDDEN).at(-1)!.props.style).backgroundColor;
const lost = (place: number, of: number): MatchWinner => ({ name: 'Luan', mine: false, draw: false, total: 21, finish: { place, of } });

describe('the match board, lost', () => {
  it.each([
    [2, 4, 'You · 2nd of 4'],
    [3, 3, 'You · 3rd of 3'],
    [4, 4, 'You · 4th of 4'],
    [2, 2, 'You · 2nd of 2'],
  ])('names place %i of %i', async (place, of, words) => {
    await render(<MatchWinnerBox winner={lost(place, of)} unit={1} height={252} />);
    expect(screen.getByTestId('match-finish', HIDDEN).props.children).toBe(words);
    expect(matchWinnerSpoken(lost(place, of), t)).toContain(words);
  });

  it('says nothing of a finish on a win', async () => {
    await render(<MatchWinnerBox winner={{ name: 'Ana', mine: true, draw: false, total: 21 }} unit={1} height={252} />);
    expect(screen.queryByTestId('match-finish', HIDDEN)).toBeNull();
  });
});

describe('the match board keys', () => {
  it('are 40 tall at unit 1, label as the keys do, and keep the primary on the right', async () => {
    await render(
      <MatchBoardButtons
        actions={{ onHome: () => {}, again: { onPress: () => {}, testID: 'btn-new-match' } }}
        unit={1}
        live
      />
    );
    const faces = screen.getAllByTestId('board-key-face', HIDDEN);
    expect(faces.map((f) => StyleSheet.flatten(f.props.style).height)).toEqual([40, 40]);
    const labels = screen.getAllByTestId('board-key-label', HIDDEN).map((l) => StyleSheet.flatten(l.props.style));
    expect(labels.every((s) => s.textTransform === undefined && s.fontFamily === Font.title)).toBe(true);
    const order = screen.getAllByRole('button', HIDDEN).map((b) => b.props.testID);
    expect(order).toEqual(['btn-home', 'btn-new-match']);
  });
});

describe('the match board keys under a finger', () => {
  const faceStyle = (i: number) => StyleSheet.flatten(screen.getAllByTestId('board-key-face', HIDDEN)[i].props.style);

  it('take the menu buttons\' pressed face while down, and give it back on release', async () => {
    await render(<MatchBoardButtons actions={{ onHome: () => {}, again: { onPress: () => {}, testID: 'btn-new-match' } }} unit={1} live />);
    const rest = [faceStyle(0).backgroundColor, faceStyle(1).backgroundColor];
    await fireEvent(screen.getByTestId('btn-home', HIDDEN), 'pressIn');
    expect(faceStyle(0).backgroundColor).toBe(PressedFace.secondary.backgroundColor);
    expect(faceStyle(0).borderColor).toBe(PressedFace.secondary.borderColor);
    await fireEvent(screen.getByTestId('btn-home', HIDDEN), 'pressOut');
    expect(faceStyle(0).backgroundColor).toBe(rest[0]);
    await fireEvent(screen.getByTestId('btn-new-match', HIDDEN), 'pressIn');
    expect(faceStyle(1).backgroundColor).toBe(PressedFace.primary.backgroundColor);
    await fireEvent(screen.getByTestId('btn-new-match', HIDDEN), 'pressOut');
    expect(faceStyle(1).backgroundColor).toBe(rest[1]);
  });

  it('show nothing while the board is not live', async () => {
    await render(<MatchBoardButtons actions={{ onHome: () => {}, again: null }} unit={1} live={false} />);
    const rest = faceStyle(0).backgroundColor;
    await fireEvent(screen.getByTestId('btn-home', HIDDEN), 'pressIn');
    expect(faceStyle(0).backgroundColor).toBe(rest);
  });
});

describe('the match board, once the viewer has voted for the rematch', () => {
  const voted = { votes: 1, total: 2, voted: true };
  const again = (tally?: typeof voted) => ({ onHome: () => {}, again: { onPress: () => {}, testID: 'btn-rivincita', tally } });

  it('wears the check of the vote notice, not the primary key fill', async () => {
    await render(<MatchBoardButtons actions={again(voted)} unit={1} live />);
    expect(screen.getByTestId('board-vote-check', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('btn-rivincita', HIDDEN).props.accessibilityState).toMatchObject({ selected: true, disabled: false });
    expect(faceFill()).not.toBe(Colors.action);
    expect(screen.getByText(t('roundOverOverlay.nextRoundWaiting', { count: 1, total: 2 }), HIDDEN)).toBeTruthy();
  });

  it('stays pressable, and says a tap withdraws the vote', async () => {
    const onPress = jest.fn();
    await render(<MatchBoardButtons actions={{ onHome: () => {}, again: { onPress, testID: 'btn-rivincita', tally: voted } }} unit={1} live />);
    const key = screen.getByTestId('btn-rivincita', HIDDEN);
    expect(key.props.accessibilityHint).toBe(t('matchBoard.withdrawVoteA11yHint'));
    await fireEvent.press(key);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the fill and no check before the vote', async () => {
    await render(<MatchBoardButtons actions={again({ ...voted, voted: false, votes: 0 })} unit={1} live />);
    expect(screen.queryByTestId('board-vote-check', HIDDEN)).toBeNull();
    expect(faceFill()).toBe(Colors.action);
    expect(screen.getByTestId('btn-rivincita', HIDDEN).props.accessibilityHint).toBeUndefined();
  });
});
