import { describe, it, expect, afterEach } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

import { FloatingReactions, REACTION_ANCHOR } from '@/components/ReactionLayer';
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
    expect(screen.getByText('Besi')).toBeTruthy();

    await act(async () => clearReactions());
    expect(screen.queryByTestId('picture-applause')).toBeNull();
  });

  it("rises from the sender's side of the table as this viewer sees it", async () => {
    const view = await render(<FloatingReactions viewerSeat={2} playerCount={4} blocked={NOBODY} {...TABLE} />);

    await act(async () => {
      pushReaction({ emoji: '🔥', username: 'Ana', fromSeat: 2, userId: 'u2' });
      pushReaction({ emoji: '👏', username: 'Besi', fromSeat: 0, userId: 'u0' });
    });

    const anchorOf = (seat: number) => StyleSheet.flatten(screen.getByTestId(`reaction-from-${seat}`).props.style);
    expect(anchorOf(2)).toMatchObject(REACTION_ANCHOR.bottom);
    expect(anchorOf(0)).toMatchObject(REACTION_ANCHOR.top);
    await view.unmount();
  });
});
