// tests/native/nativeLayout.test.tsx — what the browser specs cannot see: a screen that CSS lays out right and a phone does not.
// Every key that says a page failed or has nothing yet was as tall as the page on a phone, and the table's settings stood
// under their sheet's foot, while each spec that looks at them passed.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GameTable } from '@/components/GameTable';
import { SettingsModal } from '@/components/SettingsModal';
import { Spacing } from '@/lib/theme';
import { setLocale } from '@/lib/i18n';
import { ACHIEVEMENTS } from '@/lib/achievements';
import { en } from '@/locales/en';
import { sq } from '@/locales/sq';
import { aThreePlayed, card, state } from '../support/game';
import { setWindow } from './harness/env';
import { offlineSave, queriesSettled, renderApp } from './harness/renderApp';
import { TableProviders } from './harness/tableProviders';
import { room } from './harness/wire';
import { layNatively, unlikeCss, type Host } from './helpers/nativeLayout';
import { route, type HttpReply } from './mocks/http';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true },
  usePathname: () => '/',
  useSegments: () => ['(online)'],
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useFocusEffect: (on: () => void) => (require('react') as typeof React).useEffect(on, [on]),
}));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

const page = (load: () => unknown) => (load() as { default: React.ComponentType }).default;
/** What these show is there before the server says anything. */
const PLAIN = {
  home: page(() => require('@/app/index')),
  auth: page(() => require('@/app/auth')),
  recover: page(() => require('@/app/recover')),
  rules: page(() => require('@/app/rules')),
  bots: page(() => require('@/app/lobby')),
  friendsRoom: page(() => require('@/app/(online)/index')),
  quick: page(() => require('@/app/(online)/quickmatch')),
};
/** And these wait for it. */
const LOADED = {
  profile: page(() => require('@/app/profile')),
  friends: page(() => require('@/app/(online)/friends')),
  standings: page(() => require('@/app/(online)/leaderboard')),
  history: page(() => require('@/app/(online)/history')),
};
const Waiting = page(() => require('@/app/(online)/room'));
const Table = page(() => require('@/app/game'));

const PHONES = [[568, 320], [667, 375], [800, 360], [844, 390], [874, 402], [956, 440]] as const;
/** The smallest phone, one of today's, an unfolded one and the largest tablet. */
const DEVICES = [[568, 320], [874, 402], [720, 620], [1366, 1024]] as const;
const ANA = { id: 'u1', username: 'Ana' };
const HIDDEN = { includeHiddenElements: true };
const noop = () => {};

const NONE: Record<string, unknown> = {
  '/api/ratings/me': { season: '2026-08', rating: 1200, rounds: 0, provisional: true },
  '/api/stats/me': { userId: 'u1', roundsPlayed: 0, roundsWon: 0, matchesWon: 0, currentStreak: 0, bestStreak: 0, dailyStreak: 0, bombsPlayed: 0 },
};
const SOME: Record<string, unknown> = {
  '/api/friends': ['Dita', 'Besi', 'Luan'].map((username, i) => ({ id: `f${i}`, username, lastSeen: null })),
  '/api/ratings/me': { season: '2026-08', rating: 1234, rounds: 30, provisional: false },
  '/api/ratings/leaderboard': ['Ana', 'Dita', 'Besi', 'Luan'].map((username, i) => ({ userId: `u${i + 1}`, username, rating: 1300 - i, rounds: 30 })),
  '/api/stats/history': Array.from({ length: 4 }, (_, i) => ({ id: `h${i}`, userId: 'u1', finishedAt: '2026-08-19T00:00:00.000Z', gameMode: 'free_for_all', placement: i + 1, playerCount: 4, points: 1, opponents: [], participants: [{ name: 'Besi', bot: false }], replayId: null })),
  '/api/stats/me': { userId: 'u1', roundsPlayed: 30, roundsWon: 12, matchesWon: 4, currentStreak: 1, bestStreak: 5, dailyStreak: 1, bombsPlayed: 3 },
};
const PATHS = ['/api/friends', '/api/friends/requests', '/api/friends/sent', '/api/replays', '/api/stats/achievements', '/api/ratings/me', '/api/ratings/leaderboard', '/api/stats/history', '/api/stats/me'];
const ANSWERS: Record<string, (path: string) => HttpReply> = {
  'nothing yet': (path) => ({ body: NONE[path] ?? [] }),
  'something to show': (path) => ({ body: SOME[path] ?? [] }),
  'half of it failed': (path) => (/requests|sent|history|achievements/.test(path) ? { status: 500, body: {} } : { body: SOME[path] ?? [] }),
  'every request failed': () => ({ status: 500, body: {} }),
};
const answer = (how: string) => PATHS.forEach((path) => route('GET', path, ANSWERS[how](path)));

const rootOf = (node: Host): Host => (node.parent ? rootOf(node.parent) : node);
const whole = (node: Host) => rootOf(node);

async function unlike(): Promise<string[]> {
  const found: string[] = [];
  for (const [width, height] of DEVICES) {
    await setWindow({ width, height, fontScale: 1 });
    found.push(...(await unlikeCss(whole(screen.container), { width, height })).map((one) => `${width}x${height}: ${one}`));
  }
  return found;
}

describe('a phone lays the page as CSS does, on any device', () => {
  it.each(Object.entries(PLAIN))('%s', async (name, Page) => {
    answer('something to show');
    await renderApp(<Page />, name === 'auth' || name === 'recover' ? {} : { user: ANA, online: true, connected: true });
    await queriesSettled();
    expect(await unlike()).toEqual([]);
  });

  describe.each(Object.keys(ANSWERS))('%s', (how) => {
    it.each(Object.entries(LOADED))('%s', async (_, Page) => {
      answer(how);
      await renderApp(<Page />, { user: ANA, online: true, connected: true });
      await queriesSettled();
      expect(await unlike()).toEqual([]);
    });

    it('the sheet that asks friends to a room', async () => {
      answer(how);
      const view = await renderApp(<Waiting />, { user: ANA, online: true, connected: true });
      await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'u1', players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }] }));
      await fireEvent.press(view.getAllByRole('button', { name: en['room.invite'] })[0]);
      await queriesSettled();
      expect(await unlike()).toEqual([]);
    });
  });

  /** What stands behind a press or two, in Albanian, whose words are the longest: an account without a verified address, medals won. */
  const Settings = page(() => require('@/app/settings'));
  const Rules = PLAIN.rules;
  const byId = /^(btn-|player-menu)/;
  it.each<[string, React.ComponentType, string[]]>([
    ['the medals', LOADED.profile, [sq['profile.achievementsTitle']]],
    ['the card backs and felts', LOADED.profile, [sq['home.customize']]],
    ['the figures to choose from', LOADED.profile, ['btn-figure']],
    ['the name being changed', LOADED.profile, ['btn-rename']],
    ['the account', Settings, [sq['settings.viewAccount']]],
    ['the account being deleted', Settings, [sq['settings.viewAccount'], sq['settings.deleteAccount']]],
    ['the password being changed', Settings, [sq['settings.viewAccount'], sq['profile.changePasswordAction']]],
    ['the help', Settings, [sq['settings.viewHelp']]],
    ['the combinations', Rules, [sq['rules.viewCombos']]],
    ['the questions', Rules, [sq['rules.viewQuestions']]],
    ['whom to report or block of a round', LOADED.history, ['player-menu']],
    ['the report of one of them', LOADED.history, ['player-menu', sq['playerMenu.openA11yLabel'].replace('{{username}}', 'Besi')]],
    ['the tutorial', page(() => require('@/app/tutorial')), []],
    ['the code sent by e-mail', page(() => require('@/app/verify-email')), []],
  ])('%s', async (_, Page, presses) => {
    answer('something to show');
    route('GET', '/api/stats/achievements', { body: ACHIEVEMENTS.map(({ id, nameKey, descKey }, i) => ({ id, nameKey, descKey, unlocked: i % 2 === 0, unlockedAt: i % 2 === 0 ? '2026-08-01T00:00:00.000Z' : null })) });
    route('GET', '/api/friends/f0/record', { body: { won: 2, lost: 1 } });
    route('GET', '/api/blocks', { body: [] });
    route('GET', '/api/stats/history', { body: (SOME['/api/stats/history'] as object[]).map((row) => ({ ...row, participants: ['Besi', 'Dita', 'Luan'].map((name, i) => ({ name, bot: false, userId: `f${i}` })) })) });
    await setWindow({ width: 568, height: 320, fontScale: 1 });
    const view = await renderApp(<Page />, { user: { ...ANA, email: 'ana@example.test', emailVerified: false }, online: true, connected: true });
    await act(async () => setLocale('sq'));
    try {
      await queriesSettled();
      for (const press of presses) {
        const key = byId.test(press) ? view.getAllByTestId(press)[0] : view.getAllByLabelText(press)[0];
        await fireEvent.press(key);
        await queriesSettled();
      }
      expect(await unlike()).toEqual([]);
    } finally {
      await act(async () => setLocale('en'));
    }
  });

  it.each([
    ['a question', <ConfirmDialog key="q" request={{ title: 'Leave?', body: 'The match is lost.', confirmLabel: 'Leave', cancelLabel: 'Stay', destructive: true, onConfirm: noop }} onClose={noop} />],
    ['the settings', <SettingsModal key="s" />],
  ])('%s', async (_, ui) => {
    await renderApp(ui, { user: ANA });
    expect(await unlike()).toEqual([]);
  });
});

describe('on the smallest phones', () => {
  it.each(PHONES)("a friend's key stands in the sheet that asks them to a room, at %s by %s", async (width, height) => {
    await setWindow({ width, height, fontScale: 1 });
    answer('something to show');
    const view = await renderApp(<Waiting />, { user: ANA, online: true, connected: true });
    await view.socket().deliver('room:state', room({ code: 'ABCDEF', hostUserId: 'u1', players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }] }));
    await fireEvent.press(view.getAllByRole('button', { name: en['room.invite'] })[0]);
    await queriesSettled();
    const key = view.getByRole('button', { name: en['room.inviteA11yLabel'].replace('{{username}}', 'Dita') });
    const { y, h } = (await layNatively(whole(key), { width, height }))(key);
    expect(y + h).toBeLessThanOrEqual(height - Spacing.lg);
  });

  it.each(PHONES)("no link of the home page runs into the next beside a player's long name, at %s by %s", async (width, height) => {
    await setWindow({ width, height, fontScale: 1 });
    answer('something to show');
    await renderApp(<PLAIN.home />, { user: { id: 'u1', username: 'Wilhelmina_Mammola' }, online: true, connected: true });
    await act(async () => setLocale('it'));
    await queriesSettled();
    const links = ['home-account-avatar', 'home-friends', 'home-ranking', 'home-rules', 'home-account-settings'].map((id) => screen.getByTestId(id));
    const box = await layNatively(whole(links[0]), { width, height });
    links.slice(1).forEach((link, i) => expect(box(link).x - box(links[i]).x - box(links[i]).w).toBeGreaterThanOrEqual(Spacing.sm));
    await act(async () => setLocale('en'));
  });
});

describe("the table's settings", () => {
  const seat = (i: number) => ({ id: `player_${i}`, name: ['Ana', 'Ilir', 'Erion', 'Besnik'][i], hand: (['5', '6', '7'] as const).map((rank) => card(rank, (['spades', 'hearts', 'clubs', 'diamonds'] as const)[i])), type: i === 0 ? ('human' as const) : ('bot' as const) });
  const playing = state({ players: [0, 1, 2, 3].map(seat), currentTurnIndex: 0, lastPlayedCombination: null, lastPlayedBy: -1, playedRanks: aThreePlayed() });

  it.each(PHONES)('stand whole in the sheet, unscrolled, at %s by %s', async (width, height) => {
    await setWindow({ width, height, fontScale: 1 });
    const frame = { x: 0, y: 0, width, height };
    await renderApp(
      <SafeAreaProvider initialMetrics={{ frame, insets: { top: 0, left: 59, right: 59, bottom: 21 } }}><Table /></SafeAreaProvider>,
      { offline: offlineSave(playing) }
    );
    await fireEvent.press(screen.getByRole('button', { name: en['gameTable.settingsA11yLabel'], ...HIDDEN }));
    await act(async () => {});
    const list = screen.getByTestId('settings-rows');
    const box = await layNatively(whole(list), { width, height });
    const foot = box(list).y + box(list).h;
    const rows = [en['settings.sounds'], en['settings.music'], en['settings.haptics'], en['gameSettingsSheet.playOnLeft'], en['gameSettingsSheet.focusMode'], en['settings.turnClock']];
    const stands = rows.map((row) => Math.max(...within(list).getAllByText(row, HIDDEN).map(box).map(({ y, h }) => y + h)));
    expect(await unlikeCss(whole(list), { width, height })).toEqual([]);
    expect(rows.filter((_, i) => stands[i] > foot)).toEqual([]);
  });
});

describe('the table lays its own as CSS does', () => {
  const names = ['Ana', 'Wilhelmina_Mammola', 'Erion', 'Besnik'];
  const seats = (hand: boolean) => names.map((name, i) => ({ id: `player_${i}`, name, hand: hand ? [card('5', 'spades'), card('9', 'hearts')] : [], type: i === 0 ? ('human' as const) : ('bot' as const) }));
  const playing = state({ players: seats(true), currentTurnIndex: 0, lastPlayedCombination: null, lastPlayedBy: -1, playedRanks: aThreePlayed() });
  const over = state({ ...playing, players: seats(false), roundOver: true, finishingOrder: ['player_0', 'player_1', 'player_2', 'player_3'] });
  const points = { player_0: 3, player_1: 2, player_2: 1, player_3: 0 };
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());

  it.each<[string, Partial<React.ComponentProps<typeof GameTable>>, string]>([
    ['in play', { gameState: playing }, 'seat-ring'],
    ['at the end of a round', { roundResult: { onContinue: noop }, placementPoints: points }, 'podium-portrait'],
    ['at the end of a match', { matchOver: true, placementPoints: points, matchActions: { onHome: noop, again: { onPress: noop, testID: 'btn-new-match' } } }, 'btn-new-match'],
  ])('%s', async (_, props, shows) => {
    await act(async () => setLocale('sq'));
    try {
      const found: string[] = [];
      for (const [width, height] of DEVICES) {
        await setWindow({ width, height, fontScale: 1 });
        const view = await render(
          <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
            <GameTable gameState={over} viewerSeat={0} matchScore={{ scores: { player_0: 22, player_1: 4, player_2: 2, player_3: 1 }, target: 21 }} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} onRoundLanded={noop} {...props} />
          </SafeAreaProvider>
        );
        for (let t = 0; t < 9_000; t += 100) await act(async () => void jest.advanceTimersByTime(100));
        const shown = view.getAllByTestId(shows, HIDDEN)[0];
        found.push(...(await unlikeCss(whole(shown), { width, height })).map((one) => `${width}x${height}: ${one}`));
        await view.unmount();
      }
      expect(found).toEqual([]);
    } finally {
      await act(async () => setLocale('en'));
    }
  });

  it.each(PHONES)("the vote to end a match stands in the settings with the rest, unscrolled, at %s by %s", async (width, height) => {
    await setWindow({ width, height, fontScale: 1 });
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height }, insets: { top: 0, left: 0, right: 0, bottom: 21 } }}>
        <TableProviders>
          <GameTable gameState={playing} viewerSeat={0} endMatchVote={{ voted: false, votes: 1, total: 3, onPress: noop }} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} onRoundLanded={noop} />
        </TableProviders>
      </SafeAreaProvider>
    );
    await fireEvent.press(screen.getByRole('button', { name: en['gameTable.settingsA11yLabel'], ...HIDDEN }));
    for (let t = 0; t < 1_000; t += 100) await act(async () => void jest.advanceTimersByTime(100));
    const list = screen.getByTestId('settings-rows', HIDDEN);
    const box = await layNatively(whole(list), { width, height });
    const foot = box(list).y + box(list).h;
    const keys = [within(list).getByTestId('end-match-vote', HIDDEN), ...within(list).getAllByRole('switch', HIDDEN)];
    expect(keys.map((key) => Math.round(box(key).y + box(key).h - foot)).filter((under) => under > 0)).toEqual([]);
  });
});
