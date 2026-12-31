// tests/native/roomBringsObject.test.tsx — home puts the thing on its front card away for a flight only when
// the room it flies into draws it: otherwise the card is empty until the room is there.
import { expect, it } from '@jest/globals';
import { bringsObject } from '@/components/rooms/rooms';
import { figureOf } from '@/components/parts/figureModel';
import { NONE_CHOSEN } from '@/shared/figure';
import type { TFn } from '@/lib/i18n';
import type { TableDraft } from '@/components/rooms/useTableSetup';

const t = String as unknown as TFn;
const table = (me: string): TableDraft => ({
  players: [{ name: me, type: 'human' }, ...(['Luan', 'Besnik', 'Gent'] as const).map((name) => ({ name, type: 'bot' as const }))],
  gameMode: 'free_for_all',
  matchLength: "match",
});
const called = (jester: boolean) => ['Tu', 'You', 'Ti', 'Arta', 'Dea', 'Ilir', 'Mira'].find((name) => (figureOf(name, NONE_CHOSEN).hat === 'crown') === jester) as string;

it('leaves the bot on the card where the player wears its hat, so no bot at the table does', () => {
  expect(bringsObject('offline', { mode: 'offline', table: table(called(false)) }, called(false), t, NONE_CHOSEN)).toBe(true);
  expect(bringsObject('offline', { mode: 'offline', table: table(called(true)) }, called(false), t, NONE_CHOSEN)).toBe(false);
});

it('goes by the first table where none was set yet', () => {
  expect(bringsObject('offline', undefined, called(false), t, NONE_CHOSEN)).toBe(true);
  expect(bringsObject('offline', undefined, called(true), t, NONE_CHOSEN)).toBe(false);
});

it('takes what stands for a room of others, however it is set', () => {
  expect(bringsObject('online', undefined, called(false), t, NONE_CHOSEN)).toBe(true);
  expect(bringsObject('friends', undefined, called(false), t, NONE_CHOSEN)).toBe(true);
  expect(bringsObject('passAndPlay', { mode: 'passAndPlay', table: table(called(false)) }, called(false), t, NONE_CHOSEN)).toBe(false);
});
