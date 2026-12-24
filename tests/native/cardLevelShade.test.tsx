import { describe, it, expect, jest } from '@jest/globals';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { makeMutable, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { getAnimatedStyle } from './harness/animatedStyle';

import { CardView } from '@/components/CardView';
import { TABLE_AT_REST, type CardRect, type CardRects } from '@/components/table/cardRects';
import type { GlossLight } from '@/components/table/cardGloss';
import { levelShade } from '@/components/table/feltShader';
import { OpponentSeat } from '@/components/table/seats';
import { CardTableProvider, useCardTableValue, type OwnedRects } from '@/components/table/useCardRects';
import { TABLE_CENTRE } from '@/components/table/lampRig';
import { NO_LANDING } from '@/components/table/useFlightClock';
import { useLampRig, type LampRig } from '@/components/table/useLampRig';
import type { Card, Player } from '@/lib/game/gameEngine';
import { Reconnect } from '@/lib/tokens';
import { flightOf, pileOf } from './helpers/landing';

const shadeReads = { n: 0 };
jest.mock('@/components/table/feltShader', () => {
  const actual = jest.requireActual<typeof import('@/components/table/feltShader')>('@/components/table/feltShader');
  return {
    ...actual,
    levelShade: (level: number) => {
      'worklet';
      shadeReads.n++;
      return actual.levelShade(level);
    },
  };
});

const player: Player = { id: 'player_1', name: 'Besi', hand: [], type: 'bot' };
const at = { x: 0, y: 0 };
const places = { felt: { sx: 1, sy: 1, s: 1, kickAt: at, shakeAt: at }, pile: at, hand: at, handWindow: { x: 0, w: 0 }, seats: { top: at, left: at, right: at } };
const card = (id: string): Card => ({ id, rank: id.split('_')[0] as Card['rank'], suit: id.split('_')[1] as Card['suit'], isJoker: false });
const rect: CardRect = { x: 437, y: 300, w: 58, h: 84, rot: 0, back: false, lift: 0, glow: 0, seen: 1 };
const owned = (id: string) => makeMutable<CardRects>({ [id]: rect }) as unknown as OwnedRects;

function Table({ light, level, children }: { light: SharedValue<GlossLight>; level?: SharedValue<number>; children: React.ReactNode }) {
  const own = useSharedValue(light.value.level);
  const value = useCardTableValue(places, useSharedValue(TABLE_AT_REST), light, level ?? own);
  return <CardTableProvider value={value}>{children}</CardTableProvider>;
}

const shadeOf = (testID: string) => {
  const box = screen.getByTestId(testID, { includeHiddenElements: true });
  const shades = box.queryAll((n) => n.props.testID === 'card-level-shade');
  return shades.map((n) => (getAnimatedStyle(n as Parameters<typeof getAnimatedStyle>[0]) as { opacity?: number }).opacity);
};

describe('the lamp level on the cards', () => {
  it('shades each resting card once, as the mockup shades #lit, and leaves a card in flight bright', async () => {
    const light = makeMutable<GlossLight>({ lx: 437, ly: 140, level: 0.75, r: 1, t: 0 });
    const shaded = (id: string, key: string, faceDown = false) => (
      <View testID={id}>
        <CardView card={card('7_clubs')} faceDown={faceDown} rectKey={key} rects={owned(key)} />
      </View>
    );
    await render(
      <Table light={light}>
        {shaded('hand', 'hand:7_clubs')}
        {shaded('pile', 'pile:7_clubs')}
        <View testID="seat">
          <OpponentSeat place="top" player={player} isActive={false} cardCount={3} />
        </View>
        {shaded('deal', 'deal:0', true)}
        {shaded('leg', 'leg:0')}
      </Table>
    );
    const opacities = Object.fromEntries(['hand', 'pile', 'seat', 'deal', 'leg'].map((id) => [id, shadeOf(id)]));
    expect(opacities).toEqual({ hand: [levelShade(0.75)], pile: [levelShade(0.75)], seat: Array(3).fill(levelShade(0.75)), deal: [], leg: [] });
    const box = (testID: string, inner: string) =>
      StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).queryAll((n) => n.props.testID === inner && typeof n.type === 'string')[0].props.style);
    const face = box('hand', 'card-box');
    expect(box('hand', 'card-level-shade')).toMatchObject({ width: face.width, height: Number(face.height) });
  });

  it('reads the level alone: the sway and a gloss step leave its style untouched', async () => {
    jest.useFakeTimers();
    const light = makeMutable<GlossLight>({ lx: 437, ly: 140, level: 0.75, r: 1, t: 0 });
    const level = makeMutable(0.75);
    await render(
      <Table light={light} level={level}>
        <View testID="hand">
          <CardView card={card('7_clubs')} rectKey="hand:7_clubs" rects={owned('hand:7_clubs')} />
        </View>
      </Table>
    );
    await act(async () => void jest.advanceTimersByTime(100));
    const read = shadeReads.n;
    await act(async () => {
      light.value = { ...light.value, lx: 450, ly: 150, r: 1.2, t: 1 };
      jest.advanceTimersByTime(100);
    });
    expect(shadeReads.n).toBe(read);
    await act(async () => {
      level.value = 0.5;
      jest.advanceTimersByTime(100);
    });
    expect(shadeReads.n).toBeGreaterThan(read);
    jest.useRealTimers();
  });

  it('renders nothing at lamp level 1', async () => {
    jest.useFakeTimers();
    const light = makeMutable<GlossLight>({ lx: 437, ly: 140, level: 1, r: 1, t: 0 });
    const level = makeMutable(1);
    await render(
      <Table light={light} level={level}>
        <View testID="hand">
          <CardView card={card('7_clubs')} rectKey="hand:7_clubs" rects={owned('hand:7_clubs')} />
        </View>
      </Table>
    );
    const shade = () => getAnimatedStyle(screen.getByTestId('card-level-shade', { includeHiddenElements: true }) as Parameters<typeof getAnimatedStyle>[0]) as { display?: string };
    expect(shade().display).toBe('none');
    await act(async () => {
      level.value = 0.75;
      jest.advanceTimersByTime(16);
    });
    expect(shade().display).toBe('flex');
    jest.useRealTimers();
  });

  it('shades a play in flight to the pile as the play it lands on', async () => {
    const light = makeMutable<GlossLight>({ lx: 437, ly: 140, level: 0.75, r: 1, t: 0 });
    const resting = flightOf('rest', [card('3_hearts')], [{ x: 0, y: -100, rot: 0, scale: 0.4 }]);
    const flying = flightOf('fly', [card('A_clubs')], [{ x: 0, y: -100, rot: 0, scale: 0.4 }]);
    await render(<Table light={light}>{pileOf({ plays: [resting, flying], flights: [flying] })}</Table>);
    const shadesIn = (n: ReturnType<typeof screen.getByTestId>) => n.queryAll((c) => c.props.testID === 'card-level-shade' && typeof c.type === 'string').length;
    const fliers = screen.getAllByTestId('flying-card', { includeHiddenElements: true });
    const cards = screen.getAllByTestId('pile-card', { includeHiddenElements: true });
    expect({ fliers: fliers.map(shadesIn), all: screen.queryAllByTestId('card-level-shade', { includeHiddenElements: true }).length }).toEqual({ fliers: [1], all: cards.length });
  });

  it('follows the lamp rig to the reconnect hold\'s level', async () => {
    jest.useFakeTimers();
    const held: { rig?: LampRig } = {};
    function Rigged({ onRig, children }: { onRig: (rig: LampRig) => void; children: React.ReactNode }) {
      const rig = useLampRig({ pool: TABLE_CENTRE, deal: undefined, width: 874, height: 402, landing: useSharedValue(NO_LANDING) });
      useEffect(() => {
        onRig(rig);
      }, [onRig, rig]);
      return <Table light={rig.glossLight} level={rig.shadeLevel}>{children}</Table>;
    }
    await render(
      <Rigged onRig={(rig) => (held.rig = rig)}>
        <View testID="hand">
          <CardView card={card('7_clubs')} rectKey="hand:7_clubs" rects={owned('hand:7_clubs')} />
        </View>
      </Rigged>
    );
    await act(async () => void jest.advanceTimersByTime(100));
    expect(shadeOf('hand')).toEqual([levelShade(1)]);
    await act(async () => {
      held.rig!.hold('link', Reconnect.lamp, 1000);
      jest.advanceTimersByTime(2000);
    });
    expect(shadeOf('hand')[0]).toBeCloseTo(levelShade(Reconnect.lamp), 2);
    jest.useRealTimers();
  });
});
