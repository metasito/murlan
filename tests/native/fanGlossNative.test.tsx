// tests/native/fanGlossNative.test.tsx — on iOS and Android an opponent's fan is lit by one gloss drawn for the
// whole fan, as web's `FanGloss`, and no back's foil glint goes through a mask view or a blend (plan Q6).
import { describe, it, expect } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';
import { makeMutable, useSharedValue, type SharedValue } from 'react-native-reanimated';

import { CardView } from '@/components/CardView';
import { TABLE_AT_REST, type CardRect, type CardRects } from '@/components/table/cardRects';
import type { GlossLight } from '@/components/table/cardGloss';
import { OpponentSeat } from '@/components/table/seats';
import { CardTableProvider, useCardTableValue, type OwnedRects } from '@/components/table/useCardRects';
import type { Card, Player } from '@/lib/game/gameEngine';

const at = { x: 0, y: 0 };
const places = { felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, pile: at, hand: at, handWindow: { x: 0, w: 0 }, seats: { top: { x: 437, y: 40 }, left: { x: 60, y: 200 }, right: { x: 814, y: 200 } } };
const opts = { includeHiddenElements: true };
const PER_BACK_GLOSS = /^card-(gloss|foil|level-shade)/;
const player: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'bot' };
const CARD: Card = { id: '3_spades', rank: '3', suit: 'spades', isJoker: false };

function Table({ light, children }: { light: SharedValue<GlossLight>; children: React.ReactNode }) {
  const value = useCardTableValue(places, useSharedValue(TABLE_AT_REST), light, light, useSharedValue(0.75));
  return <CardTableProvider value={value}>{children}</CardTableProvider>;
}

const masked = (n: TestInstance) => n.queryAll((c) => c.props.maskElement !== undefined || (typeof c.type === 'string' && /mask/i.test(c.type)));
const blended = (n: TestInstance) => n.queryAll((c) => StyleSheet.flatten(c.props.style)?.mixBlendMode !== undefined);
const light = () => makeMutable<GlossLight>({ lx: 437, ly: 140, level: 0.75, r: 1, t: 0 });

describe("an opponent's fan on native", () => {
  it.each(['top', 'left', 'right'] as const)('lights its %s backs with one gloss for the fan, and none of its own on any back', async (side) => {
    const view = await render(
      <Table light={light()}>
        <OpponentSeat place={side} player={player} isActive={false} cardCount={13} />
      </Table>
    );
    const backs = screen.getAllByTestId('seat-back', opts);
    expect(backs.length).toBeGreaterThan(1);
    const perBack = backs.flatMap((b) => b.queryAll((c) => typeof c.props.testID === 'string' && PER_BACK_GLOSS.test(c.props.testID)));
    expect({ fanGloss: screen.queryAllByTestId('fan-gloss', opts).length, perBack: perBack.length }).toEqual({ fanGloss: 1, perBack: 0 });
    expect(masked(screen.root as TestInstance)).toHaveLength(0);
    await view.unmount();
  });

  it('glints a back in flight from its baked sprite, through no mask view and no blend', async () => {
    const rects = makeMutable<CardRects>({ 'deal:0': { x: 437, y: 300, w: 40, h: 58, rot: 0, back: true, lift: 0, glow: 0, seen: 1 } as CardRect }) as unknown as OwnedRects;
    const view = await render(
      <Table light={light()}>
        <CardView card={CARD} faceDown rectKey="deal:0" rects={rects} />
      </Table>
    );
    const glint = screen.getByTestId('card-foil-glint', opts);
    expect({ masked: masked(glint).length, blended: blended(glint).length }).toEqual({ masked: 0, blended: 0 });
    await view.unmount();
  });
});
