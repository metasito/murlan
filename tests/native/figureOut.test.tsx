// tests/native/figureOut.test.tsx — a player out of the trick is drawn dark by a tint of their own shape. A `filter`
// would lay a square over the cloth on iOS and cut the hat on Android.
import { afterEach, describe, expect, it } from '@jest/globals';
import { cleanup, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { Player } from '@/lib/game/gameEngine';
import { TableLook } from '@/lib/theme';
import { OpponentSeat } from './helpers/tableSeat';

const PLAYER: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'human' };
const HIDDEN = { includeHiddenElements: true };
const seat = (passed: boolean) => <OpponentSeat place="left" player={PLAYER} isActive={false} cardCount={9} passed={passed} />;

const pictures = () => {
  const figure = screen.getByTestId('seat-figure', HIDDEN);
  return figure.queryAll((n) => n.type === 'Image' && !/-lit$/.test(n.props.testID ?? '')).map((n) => ({ source: n.props.source, tint: n.props.tintColor, style: StyleSheet.flatten(n.props.style) }));
};

describe('a player out of the trick', () => {
  afterEach(cleanup);

  it('wears a dark tint of their own picture, on its very box, and over their medal', async () => {
    await render(seat(true));
    const [bust, tint] = pictures();
    expect(tint).toMatchObject({ source: bust.source, tint: TableLook.out.tint });
    const box = ({ left, top, width, height }: Record<string, unknown>) => ({ left, top, width, height });
    expect(box(tint.style as Record<string, unknown>)).toEqual(box(bust.style as Record<string, unknown>));
    expect(tint.style.opacity).toBe(TableLook.out.of);
    expect(StyleSheet.flatten(screen.getByTestId('figure-lit', HIDDEN).props.style).opacity).toBe(0);
    expect(within(screen.getByTestId('seat-figure', HIDDEN)).getByTestId('figure-out', HIDDEN)).toBeTruthy();
    for (const n of screen.getByTestId('seat-figure', HIDDEN).queryAll(() => true)) expect(StyleSheet.flatten(n.props.style)?.filter).toBeUndefined();
  });

  it('is themselves again in the next one', async () => {
    const r = await render(seat(true));
    await r.rerender(seat(false));
    const [bust, ...shades] = pictures();
    expect(bust.tint).toBeUndefined();
    for (const shade of shades) expect(shade.style.opacity).toBe(0);
    expect(screen.queryByTestId('figure-out', HIDDEN)).toBeNull();
  });
});
