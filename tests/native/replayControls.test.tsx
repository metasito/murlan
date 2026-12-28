// tests/native/replayControls.test.tsx — the controls that make a replay
// readable rather than only watchable.
//
// Two things here cannot be left to a drag. The scrubber has to be operable
// by someone who cannot perform one, which is what `accessibilityRole
//="adjustable"` and its increment/decrement actions are for; and the move
// list must never show a name an account deletion erased.
import { describe, it, expect, jest } from '@jest/globals';

import React from 'react';
import { StyleSheet } from 'react-native';
import { render as renderBare, fireEvent, act } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ReplayTransport, ReplayMoveList } from '@/components/ReplayControls';
import { bootFeedback, haptics } from './helpers/feedback';
import { replayMoments } from '@/lib/game/replay';
import type { ReplayDto } from '@/lib/game/replay';
import { translate, DEFAULT_LOCALE } from '@/shared/i18n';
import type { TranslationKey, TranslationParams } from '@/shared/i18n';

const t = (key: TranslationKey, params?: TranslationParams) =>
  translate(DEFAULT_LOCALE, key, params);

const card = (rank: string, suit: string) => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });

const combo = (type: string, cards: ReturnType<typeof card>[]) => ({ type, cards, strength: 1 });

const REPLAY = {
  id: 'r1',
  finishedAt: '2026-08-20T10:00:00.000Z',
  gameMode: 'free_for_all',
  seats: [
    { seatIndex: 0, userId: 'u1', name: 'Ana' },
    // What a deleted account leaves behind, after the screen's fallback.
    { seatIndex: 1, userId: null, name: 'Deleted player' },
  ],
  finishingOrder: [],
  moves: [
    { seat: 0, combo: combo('single', [card('3', 'spades')]), handCounts: [2, 3] },
    { seat: 1, combo: null, handCounts: [2, 3] },
    {
      seat: 0,
      combo: combo('bomb', [card('7', 'hearts'), card('7', 'clubs'), card('7', 'spades'), card('7', 'diamonds')]),
      handCounts: [1, 3],
    },
  ],
} as unknown as ReplayDto;

const NOOP = () => {};

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const render = (ui: React.ReactElement) => renderBare(<SafeAreaProvider initialMetrics={METRICS}>{ui}</SafeAreaProvider>);

function transport(overrides: Partial<React.ComponentProps<typeof ReplayTransport>> = {}) {
  return render(
    <ReplayTransport
      index={0}
      total={REPLAY.moves.length}
      moments={replayMoments(REPLAY)}
      playing={false}
      atEnd={false}
      speed={1}
      movesOpen={false}
      onScrub={NOOP}
      onStep={NOOP}
      onTogglePlay={NOOP}
      onCycleSpeed={NOOP}
      onToggleMoves={NOOP}
      t={t}
      {...overrides}
    />
  );
}

describe('the replay scrubber', () => {
  it('reports its position as an adjustable value, not as a bare view', async () => {
    const view = await transport({ index: 1 });

    const scrubber = view.getByLabelText(t('replay.scrubA11yLabel'));
    expect(scrubber.props.accessibilityRole).toBe('adjustable');
    expect(scrubber.props.accessibilityValue).toEqual({ min: 0, max: 3, now: 2, text: t('replay.moveOf', { n: 2, total: 3 }) });
  });

  it('moves without a drag, which is the whole point of the adjustable role', async () => {
    const onScrub = jest.fn();
    const view = await transport({ index: 1, onScrub });
    const scrubber = view.getByLabelText(t('replay.scrubA11yLabel'));

    await act(async () => {
      scrubber.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
      scrubber.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
    });

    expect(onScrub).toHaveBeenNthCalledWith(1, 2);
    expect(onScrub).toHaveBeenNthCalledWith(2, 0);
  });

  // On native a touch's locationX is measured from the view it lands on, so a child that takes the
  // touch reports a place on itself and the replay jumps there.
  it('takes every touch on the bar itself, never on the track or the knob', async () => {
    const view = await transport();
    const hit = view.getByTestId('scrub-hit');
    expect(hit.children.length).toBeGreaterThan(0);
    for (const child of hit.children) {
      expect(typeof child !== 'string' && child.props.pointerEvents).toBe('none');
    }
  });

  it('reads a touch from the middle of the knob, so both ends of the bar are reachable', async () => {
    const onScrub = jest.fn();
    const view = await transport({ onScrub });
    const hit = view.getByTestId('scrub-hit');
    await fireEvent(hit, 'layout', { nativeEvent: { layout: { width: 318, height: 44 } } });
    for (const locationX of [0, 9, 159, 309, 318]) await fireEvent(hit, 'responderGrant', { nativeEvent: { locationX } });
    expect(onScrub.mock.calls.map(([to]) => to)).toEqual([-1, -1, 1, 2, 2]);
  });

  it('ticks once as a drag reaches or passes a bomb or a royal straight, either way, and at nothing else', async () => {
    await bootFeedback();
    const moments = [{ index: 2, kind: 'bomb' }, { index: 5, kind: 'royal' }, { index: 9, kind: 'end' }] as const;
    const view = await transport({ total: 10, index: -1, moments: [...moments] });
    const hit = view.getByTestId('scrub-hit');
    await fireEvent(hit, 'layout', { nativeEvent: { layout: { width: 318, height: 44 } } });
    const drag = async (kind: 'responderGrant' | 'responderMove', to: number) => {
      const before = haptics().length;
      await fireEvent(hit, kind, { nativeEvent: { locationX: 9 + (to + 1) * 30 } });
      return haptics().slice(before);
    };
    expect(await drag('responderGrant', 2)).toEqual([]);
    const felt = [];
    for (const to of [1, 2, 2, 3, 4, 7, 9, 5, 4, 0]) felt.push([to, await drag('responderMove', to)]);
    const tick = ['impactLight'];
    expect(felt).toEqual([[1, []], [2, tick], [2, []], [3, []], [4, []], [7, tick], [9, []], [5, tick], [4, []], [0, tick]]);
  });

  it('jumps to the next bomb without a drag, and only when there is somewhere to jump to', async () => {
    const actions = (view: Awaited<ReturnType<typeof transport>>) =>
      view.getByLabelText(t('replay.scrubA11yLabel')).props.accessibilityActions.map((a: { label?: string }) => a.label);
    const onScrub = jest.fn();
    const withMoments = await transport({ onScrub });
    expect(actions(withMoments)).toContain(t('replay.jumpA11yLabel'));
    await act(async () => {
      withMoments.getByLabelText(t('replay.scrubA11yLabel')).props.onAccessibilityAction({ nativeEvent: { actionName: 'jump' } });
    });
    expect(onScrub).toHaveBeenCalledWith(2);

    const without = await transport({ moments: [] });
    expect(actions(without)).not.toContain(t('replay.jumpA11yLabel'));
  });
});

describe('the replay speed key', () => {
  it('is named with its visible value', async () => {
    const view = await transport({ speed: 2 });
    const key = view.getByLabelText(t('replay.speedA11yLabel', { value: t('replay.speedValue', { n: 2 }) }));
    expect(key.props.accessibilityLabel).toContain(t('replay.speedValue', { n: 2 }));
  });
});

describe('the replay move list', () => {
  it('marks only the current move as current', async () => {
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={REPLAY} index={1} onJumpTo={NOOP} onClose={NOOP} viewerSeat={0} watching t={t} />
    );
    const passed = { name: 'Deleted player', action: t('replay.movePassed') };

    expect(view.getByLabelText(t('replay.moveRowCurrentA11yLabel', { n: 2, ...passed }))).toBeTruthy();
    expect(view.queryByLabelText(t('replay.moveRowA11yLabel', { n: 2, ...passed }))).toBeNull();
    expect(view.queryByLabelText(t('replay.moveRowCurrentA11yLabel', { n: 1, name: 'Ana', action: 'Single · 3' }))).toBeNull();
  });

  it('reads one row per move, naming the seat and what it did', async () => {
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={REPLAY} index={-1} onJumpTo={NOOP} onClose={NOOP} viewerSeat={0} watching t={t} />
    );

    expect(view.getByLabelText(t('replay.moveRowA11yLabel', { n: 1, name: 'Ana', action: 'Single · 3' }))).toBeTruthy();
    expect(
      view.getByLabelText(
        t('replay.moveRowA11yLabel', { n: 2, name: 'Deleted player', action: t('replay.movePassed') })
      )
    ).toBeTruthy();
  });

  it('jumps to the move that was tapped', async () => {
    const onJumpTo = jest.fn();
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={REPLAY} index={0} onJumpTo={onJumpTo} onClose={NOOP} viewerSeat={0} watching t={t} />
    );

    await fireEvent.press(
      view.getByLabelText(
        t('replay.moveRowA11yLabel', { n: 2, name: 'Deleted player', action: t('replay.movePassed') })
      )
    );

    expect(onJumpTo).toHaveBeenCalledWith(1);
  });

  it('names the combination and its cards, reusing the rules screen wording', async () => {
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={REPLAY} index={0} onJumpTo={NOOP} onClose={NOOP} viewerSeat={0} watching t={t} />
    );

    const bombAction = t('replay.movePlayed', {
      combo: t('term.combo.bomb'),
      cards: '7 7 7 7',
    });
    expect(
      view.getByLabelText(t('replay.moveRowA11yLabel', { n: 3, name: 'Ana', action: bombAction }))
    ).toBeTruthy();
  });

  it('names a Joker in words, not by the face index', async () => {
    const joker = { id: 'joker_colored', rank: 'joker_colored', suit: null, isJoker: true };
    const replay = { ...REPLAY, moves: [{ seat: 0, combo: { type: 'single', cards: [joker], strength: 1 }, handCounts: [0, 3] }] } as unknown as ReplayDto;
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={replay} index={0} onJumpTo={NOOP} onClose={NOOP} viewerSeat={0} watching t={t} />
    );

    const action = t('replay.movePlayed', { combo: t('term.combo.single'), cards: t('cardView.jokerColored') });
    expect(view.getByLabelText(t('replay.moveRowCurrentA11yLabel', { n: 1, name: 'Ana', action }))).toBeTruthy();
  });

  it.each(['en', 'it', 'sq'] as const)('speaks no glyph for a bomb or royal straight row in %s, and draws its icon', async (locale) => {
    const lt = (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params);
    const royal = combo('royal_straight', ['3', '4', '5', '6', '7'].map((r) => card(r, 'hearts')));
    const replay = { ...REPLAY, moves: [REPLAY.moves[2], { seat: 0, combo: royal, handCounts: [0, 3] }] } as ReplayDto;
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={replay} index={0} onJumpTo={NOOP} onClose={NOOP} viewerSeat={0} watching t={lt} />
    );

    const rows = view.getAllByRole('button').filter((b) => /Ana/.test(String(b.props.accessibilityLabel)));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.props.accessibilityLabel).not.toMatch(/💣|★/);
    }
    for (const mark of ['mark-bomb', 'mark-royal']) expect(view.getAllByTestId(mark, { includeHiddenElements: true })).toHaveLength(1);
  });

  it('says so rather than rendering an empty panel when a round has no moves', async () => {
    const view = await render(
      <ReplayMoveList w={232} over={false} viewerSeat={0} watching
        replay={{ ...REPLAY, moves: [] } as ReplayDto}
        index={-1}
        onJumpTo={NOOP}
        onClose={NOOP}
        t={t}
      />
    );

    expect(view.getByText(t('replay.moveListEmpty'))).toBeTruthy();
  });
});

describe('the key to the moves', () => {
  it('says where the replay stands, and opens the list', async () => {
    const onToggleMoves = jest.fn();
    const view = await transport({ onToggleMoves });
    const key = view.getByLabelText(new RegExp(t('replay.movesToggleA11yLabel')));
    expect(key.props.accessibilityLabel).toContain(t('replay.moveOf', { n: 1, total: 3 }));
    await fireEvent.press(key);
    expect(onToggleMoves).toHaveBeenCalledTimes(1);
  });
});

describe('the scrub bar markers', () => {
  it('stand on a track that clips nothing, so the flame tick is drawn whole', async () => {
    const view = await transport();
    for (const id of ['scrub-hit', 'scrub-track']) {
      expect(StyleSheet.flatten(view.getByTestId(id).props.style).overflow).not.toBe('hidden');
    }
  });
});

describe('the viewer in the move list', () => {
  it('reads Tu for the viewer seat and the name for everyone else', async () => {
    const view = await render(
      <ReplayMoveList w={232} over={false} replay={REPLAY} index={-1} onJumpTo={NOOP} onClose={NOOP} viewerSeat={0} watching={false} t={t} />
    );

    expect(view.getByLabelText(t('replay.moveRowA11yLabel', { n: 1, name: t('gameShared.you'), action: 'Single · 3' }))).toBeTruthy();
    expect(view.queryByLabelText(t('replay.moveRowA11yLabel', { n: 1, name: 'Ana', action: 'Single · 3' }))).toBeNull();
    expect(view.getByLabelText(t('replay.moveRowA11yLabel', { n: 2, name: 'Deleted player', action: t('replay.movePassed') }))).toBeTruthy();
  });
});
