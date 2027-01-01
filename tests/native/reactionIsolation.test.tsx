import { describe, it, expect, afterEach } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import { FloatingReactions } from '@/components/ReactionLayer';
import { reactionPlace } from '@/components/phrasePlaces';
import { clearReactions, pushReaction } from '@/lib/reactions';
import { tableLayout } from '@/components/tableLayout';

const TABLE = { layout: tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } }), stage: 'play', watching: false } as const;
const NOBODY: ReadonlySet<string> = new Set();

// A reaction lands in its own store, not in the online game context: an emoji
// in the context value re-renders the whole online screen — the table and every
// card in the hand — twice per reaction. FloatingReactions reads the store
// itself, so the write commits there and stops.
//
// The 2.5 s expiry is the store's, and tests/ui-rules/reactions.test.ts pins it there.
describe('a reaction re-renders the emoji layer and nothing above it', () => {
  afterEach(async () => {
    // Also cancels the pending removal, which would otherwise fire into the
    // next test.
    await act(async () => clearReactions());
  });

  it('does not re-render the component that renders FloatingReactions', async () => {
    let tableRenders = 0;
    // Stands in for OnlineGameScreen: it renders the emoji layer and knows
    // nothing else about reactions.
    function Table() {
      tableRenders += 1;
      return <FloatingReactions viewerSeat={0} playerCount={4} blocked={NOBODY} {...TABLE} />;
    }

    await render(<Table />);
    const afterMount = tableRenders;

    await act(async () => {
      pushReaction({ emoji: '🔥', username: 'Ana', fromSeat: 1, userId: 'u1' });
    });

    expect(screen.getByTestId('picture-fire')).toBeTruthy();
    expect(tableRenders).toBe(afterMount);
  });

  it('names the sender, and follows the store when the reaction leaves it', async () => {
    await render(<FloatingReactions viewerSeat={0} playerCount={4} blocked={NOBODY} {...TABLE} />);

    await act(async () => {
      pushReaction({ emoji: '👏', username: 'Besi', fromSeat: 2, userId: 'u2' });
    });
    expect(screen.getByTestId('picture-applause')).toBeTruthy();
    expect(screen.getByTestId('picture-applause').props.accessibilityLabel).toBe('Besi: applause');
    expect(screen.queryByText('Besi')).toBeNull();

    await act(async () => clearReactions());
    expect(screen.queryByTestId('picture-applause')).toBeNull();
  });

  it("pops up at the sender's side of the table as this viewer sees it, or at them on the podium", async () => {
    const view = await render(<FloatingReactions viewerSeat={2} playerCount={4} blocked={NOBODY} {...TABLE} />);

    await act(async () => {
      pushReaction({ emoji: '🔥', username: 'Ana', fromSeat: 2, userId: 'u2' });
      pushReaction({ emoji: '👏', username: 'Besi', fromSeat: 0, userId: 'u0' });
    });

    const anchorOf = (seat: number) => StyleSheet.flatten(screen.getByTestId(`reaction-from-${seat}`).props.style);
    const at = (dir: 'bottom' | 'top' | 'left', stand?: typeof STAND) => {
      const { x, y, size } = reactionPlace(TABLE.layout, dir, 'play', stand);
      return { left: x, top: y, width: size };
    };
    const STAND = { x: 200, y: 100, w: 90, h: 126 };
    expect(anchorOf(2)).toMatchObject(at('bottom'));
    expect(anchorOf(0)).toMatchObject(at('top'));
    await view.rerender(<FloatingReactions viewerSeat={2} playerCount={4} blocked={NOBODY} {...TABLE} stands={{ left: STAND }} />);
    expect(anchorOf(0)).toMatchObject(at('top'));
    await act(async () => pushReaction({ emoji: '👏', username: 'Cen', fromSeat: 1, userId: 'u1' }));
    expect(anchorOf(1)).toMatchObject(at('left', STAND));
    await view.unmount();
  });

  it('goes with its sender when the table turns to the result and then the board', async () => {
    const layer = (now: Partial<React.ComponentProps<typeof FloatingReactions>>) => <FloatingReactions viewerSeat={0} playerCount={4} blocked={NOBODY} {...TABLE} {...now} />;
    const STAND = { x: 200, y: 100, w: 90, h: 126 };
    const view = await render(layer({}));
    await act(async () => pushReaction({ emoji: '🔥', username: 'Ana', fromSeat: 2, userId: 'u2' }));
    const drawn = () => {
      const { left, top, width } = StyleSheet.flatten(screen.getByTestId('reaction-from-2').props.style);
      return { left, top, width };
    };
    const placed = (...now: [stage: 'play' | 'result' | 'board', stand?: typeof STAND]) => {
      const { x, y, size } = reactionPlace(TABLE.layout, 'top', ...now);
      return { left: x, top: y, width: size };
    };
    const inPlay = drawn();
    expect(inPlay).toEqual(placed('play'));
    await view.rerender(layer({ stage: 'result', stands: { top: STAND } }));
    expect(drawn()).toEqual(placed('result', STAND));
    expect(drawn()).not.toEqual(inPlay);
    await view.rerender(layer({ stage: 'board' }));
    expect(drawn()).toEqual(placed('board'));
    await view.unmount();
  });
});
