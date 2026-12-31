// tests/native/matchBoardFinish.test.tsx — a lost match's board says where the viewer finished, as an
// ordinal of the table's size, and the board's keys read as the table's keys do.
import { afterEach, beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BoardButton, MatchBoardButtons, matchTitleText, matchWinnerSpoken, type MatchWinner } from '@/components/table/matchBoard';
import { BOARD } from '@/components/table/matchBoardModel';
import { Enamel, Font } from '@/lib/theme';
import { getAnimatedStyle } from './harness/animatedStyle';
import { t } from '@/lib/i18n';

const HIDDEN = { includeHiddenElements: true };
const labelInk = () => StyleSheet.flatten(screen.getAllByTestId('board-key-label', HIDDEN).at(-1)!.props.style).color;
const lost = (place: number, of: number): MatchWinner => ({ name: 'Luan', mine: false, draw: false, total: 21, finish: { place, of } });

describe('what the match board is headed', () => {
  it.each([
    [2, 4, '2nd place', 'You · 2nd of 4'],
    [3, 3, '3rd place', 'You · 3rd of 3'],
  ])('lost, the viewer is told place %i of %i first', async (place, of, title, words) => {
    expect(matchTitleText(lost(place, of), t)).toBe(title);
    expect(matchWinnerSpoken(lost(place, of), t)).toContain(words);
  });

  it('lost between two, it names who won', () => {
    expect(matchTitleText(lost(2, 2), t)).toBe(t('matchBoard.winsName', { name: 'Luan' }));
    expect(matchWinnerSpoken(lost(2, 2), t)).toContain('You · 2nd of 2');
  });

  it('won, it says so', async () => {
    expect(matchTitleText({ name: 'You', mine: true, draw: false, total: 21 }, t)).toBe(t('matchBoard.youWon'));
  });
});

describe('the match board keys', () => {
  it('are as tall as the board gives them at unit 1, label as the keys do, and keep the primary on the right', async () => {
    await render(
      <MatchBoardButtons
        actions={{ onHome: () => {}, again: { onPress: () => {}, testID: 'btn-new-match' } }}
        unit={1}
        live
      />
    );
    const faces = screen.getAllByTestId('board-key-face', HIDDEN);
    expect(faces.map((f) => StyleSheet.flatten(f.props.style).height)).toEqual([BOARD.keys.h, BOARD.keys.h]);
    const labels = screen.getAllByTestId('board-key-label', HIDDEN).map((l) => StyleSheet.flatten(l.props.style));
    expect(labels.every((s) => s.textTransform === undefined && s.fontFamily === Font.title)).toBe(true);
    const order = screen.getAllByRole('button', HIDDEN).map((b) => b.props.testID);
    expect(order).toEqual(['btn-home', 'btn-new-match']);
  });
});

describe('the match board keys under a finger', () => {
  const sunk = (i: number) => {
    const { transform } = getAnimatedStyle(screen.getAllByTestId('board-key-face', HIDDEN)[i]) as { transform?: { translateY: number }[] };
    return transform?.[0]?.translateY ?? 0;
  };

  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());
  const settle = () => act(async () => void jest.advanceTimersByTime(2_000));

  it('go down while held, and come back on release', async () => {
    await render(<MatchBoardButtons actions={{ onHome: () => {}, again: { onPress: () => {}, testID: 'btn-new-match' } }} unit={1} live />);
    await fireEvent(screen.getByTestId('btn-home', HIDDEN), 'pressIn', { nativeEvent: { pageX: 40, pageY: 300 } });
    await settle();
    expect(sunk(0)).toBeGreaterThan(0);
    await fireEvent(screen.getByTestId('btn-home', HIDDEN), 'pressOut');
    await settle();
    expect(sunk(0)).toBeCloseTo(0);
  });

  it('do not move while the board is not live', async () => {
    await render(<BoardButton label="Menu" testID="btn-home" onPress={() => {}} unit={1} live={false} />);
    await fireEvent(screen.getByTestId('btn-home', HIDDEN), 'pressIn', { nativeEvent: { pageX: 40, pageY: 300 } });
    await settle();
    expect(sunk(0)).toBe(0);
  });
});

describe('the match board, once the viewer has voted for the rematch', () => {
  const voted = { votes: 1, total: 2, voted: true };
  const again = (tally?: typeof voted) => ({ onHome: () => {}, again: { onPress: () => {}, testID: 'btn-rivincita', tally } });

  it('wears the check of the vote notice, not the primary key fill', async () => {
    await render(<MatchBoardButtons actions={again(voted)} unit={1} live />);
    expect(screen.getByTestId('board-vote-check', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('btn-rivincita', HIDDEN).props.accessibilityState).toMatchObject({ selected: true, disabled: false });
    expect(labelInk()).not.toBe(Enamel.gold.ink);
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
    expect(labelInk()).toBe(Enamel.gold.ink);
    expect(screen.getByTestId('btn-rivincita', HIDDEN).props.accessibilityHint).toBeUndefined();
  });

  it('tells a player who has not voted how many have', async () => {
    await render(<MatchBoardButtons actions={again({ ...voted, voted: false })} unit={1} live />);
    const ready = t('roundOverOverlay.nextRoundWaiting', { count: 1, total: 2 });
    expect(screen.getByText(t('result.newMatch'), HIDDEN)).toBeTruthy();
    expect(screen.getByText(ready, HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('btn-rivincita', HIDDEN).props.accessibilityLabel).toContain(ready);
  });
});
