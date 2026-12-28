// tests/native/mountsUnseen.test.tsx — what the table mounts a frame or two behind its first picture is nothing anyone would see pop in.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { bringToTable } from '@/components/table/arrivalModel';
import { emptyRankTally, type GameState } from '@/lib/game/gameEngine';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setMotion } from './harness/env';
import { freshDeal, table } from './helpers/dealTable';

type Node = ReturnType<typeof screen.getByTestId>;

const PAINTS = /^(background|border\w*Width|boxShadow|shadow|experimental)/;

/** Everything drawn that is not at opacity 0, itself or under something that is; the one pixel a screen reader's words stand in is none of it. */
function seen(node: Node | string, lit = true): string[] {
  if (typeof node === 'string') return lit ? [node] : [];
  const style = { ...(StyleSheet.flatten(node.props.style as object) ?? {}), ...(node.props.jestAnimatedStyle ? (getAnimatedStyle(node) as object) : {}) } as Record<string, unknown>;
  const here = lit && style.opacity !== 0 && style.width !== 1 && style.display !== 'none';
  const drawn = here && (node.type !== 'View' || Object.keys(style).some((key) => PAINTS.test(key)));
  return [...(drawn ? [`${String(node.type)} ${String(node.props.testID ?? '')}`] : []), ...node.children.flatMap((child) => seen(child as Node | string, here))];
}

const HIDDEN = { includeHiddenElements: true };
const has = (id: string) => screen.queryAllByTestId(id, HIDDEN).length > 0;
const DEFERRED = ['card-box', 'deal-pack', 'btn-passa', 'btn-gioca', 'control-rail'];

/** The table's first picture: as React commits it, before anything deferred, or with all of it. */
async function first(state: GameState, behind: boolean, comes: boolean) {
  if (comes) bringToTable({ mode: 'offline', seats: [0, 1, 2, 3].map((i) => ({ x: 424 + 97 * i, y: 99, w: 84 })) });
  const deferral = jest.spyOn(React, 'useDeferredValue').mockImplementation(<T,>(value: T, initial?: T) => (behind && initial !== undefined ? initial : value));
  const view = await render(table(state));
  const picture = { seen: seen(screen.getByTestId('game-root', HIDDEN)), mounted: DEFERRED.filter(has) };
  await view.unmount();
  deferral.mockRestore();
  return picture;
}

const midRound: GameState = { ...freshDeal, playedRanks: emptyRankTally().map((n, i) => (i === 0 ? 1 : n)), lastMove: { seq: 5, kind: 'pass', seat: 3, closedTrick: false } };

beforeEach(() => void jest.useFakeTimers());
afterEach(async () => {
  await setMotion('system');
  jest.useRealTimers();
});

it.each([
  { opens: 'with a deal', state: freshDeal, behind: ['card-box', 'deal-pack'] },
  { opens: 'with a deal, out of its room', state: freshDeal, comes: true, behind: DEFERRED },
  { opens: 'in the middle of a round', state: midRound, behind: [] },
  { opens: 'with a deal, motion reduced', state: freshDeal, reduced: true, behind: [] },
])('a table that opens $opens looks the same before what it mounts late is there', async ({ state, comes = false, reduced = false, behind }) => {
  await setMotion(reduced ? 'on' : 'off');
  const all = await first(state, false, comes);
  const early = await first(state, true, comes);
  expect(all.seen).toContain('Image table-picture');
  expect(early.seen).toEqual(all.seen);
  expect(all.mounted.filter((id) => !early.mounted.includes(id))).toEqual(behind);
});
