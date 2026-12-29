// Both jest projects, unlike jest.config.js's IOS_ONLY: it asserts painted plates, and lib/theme's shadows branch on android.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getAnimatedStyle } from './harness/animatedStyle';
import { activate } from './tapHelpers';
import { t } from '@/lib/i18n';
import { cardSpokenName } from '@/lib/cardNames';

import type { ServerError } from '@/context/OnlineGameContext';
import { useOnlineRoom, useServerError } from '@/context/onlineGameHooks';
import { NOTICE_GALLERY, type NoticeFixture } from '@/components/table/notices/gallery';
import { NOTICES, type NoticeKind } from '@/components/table/noticeModel';
import { GameTable } from '@/components/GameTable';
import { OfflineBanner } from '@/components/OfflineBanner';
import { en } from '@/locales/en';
import { SettingsProvider } from '@/context/SettingsContext';
import { TurnChip } from '@/components/table/notices/hud';
import type { ConnectionNote } from '@/components/table/connectionNote';
import { CLOCK_RUNNING_OUT_SECONDS, urgentThresholdSeconds } from '@/components/turnTimerUi';
import { NoticePalette, Reading } from '@/lib/theme';
import { LinkDown } from '@/components/table/notices/netNotes';
import { buildCombination, type Card, type GameState, type Player } from '@/lib/game/gameEngine';
import { setConnectivity, setStoredMotion } from './harness/env';
import { renderApp } from './harness/renderApp';
import { wire } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';
import { aThreePlayed } from '../support/game';
import { bootFeedback, haptics } from './helpers/feedback';

const KINDS = Object.keys(NOTICES) as NoticeKind[];
const fixtures = (kind: NoticeKind) => NOTICE_GALLERY[kind] as NoticeFixture[];
const edgeOf = (kind: NoticeKind, tone: string) =>
  (NoticePalette[NOTICES[kind].shape] as Record<string, { edge: string }>)[tone].edge;

beforeEach(() => setStoredMotion('on'));

describe('every notice kind paints one plate, in its tone', () => {
  it('the gallery holds a kind', () => {
    expect(KINDS.length).toBeGreaterThan(0);
  });

  for (const kind of KINDS) {
    for (const fixture of fixtures(kind)) {
      it(`${kind}: ${fixture.name}`, async () => {
        const r = await render(fixture.render(1));
        const plates = screen.getAllByTestId(`notice-${kind}`, { includeHiddenElements: true });
        expect(plates).toHaveLength(1);
        expect(StyleSheet.flatten(plates[0].props.style).borderColor).toBe(edgeOf(kind, fixture.tone));
        await r.unmount();
      });
    }

    it(`${kind}: the gallery covers every tone it declares`, () => {
      const shown = new Set(fixtures(kind).map((f) => f.tone));
      expect([...shown].sort()).toEqual([...NOTICES[kind].tones].sort());
    });
  }
});

const card = (id: string, rank: Card['rank'], suit: Card['suit']): Card => ({ id, rank, suit, isJoker: false });
const SEAT_SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const;
const seat = (i: number, name: string): Player => ({
  id: `player_${i}`,
  name,
  hand: [card(`3_${SEAT_SUITS[i]}`, '3', SEAT_SUITS[i]), card(`4_${SEAT_SUITS[i]}`, '4', SEAT_SUITS[i])],
  type: 'human',
});
const STATE: GameState = {
  players: ['Ana', 'Besi', 'Cimi', 'Drin'].map((n, i) => seat(i, n)),
  currentTurnIndex: 2,
  lastPlayedCombination: buildCombination([card('5_hearts', '5', 'hearts')]),
  lastPlayedBy: 1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
};
const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const noop = () => {};
/** The float opens a sentence with a refusal's words, which are written to sit inside one. */
const sentence = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

describe('the last play', () => {
  it('is said over the pile and drawn by the pile alone', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
      </SafeAreaProvider>,
    );
    const said = screen.getByTestId('game-top-bar', { includeHiddenElements: true });
    expect(said.props.accessibilityLabel).toMatch(/played/);
    expect(said.children).toHaveLength(0);
    await r.unmount();
  });
});

describe('the turn pill', () => {
  const S = 1.2;
  const tick = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
  };
  /** The seconds the pill's name reads out. */
  const left = () => Number(/(\d+) seconds? left/.exec(screen.getByLabelText(/left to play/).props.accessibilityLabel)?.[1]);
  const drawn = () => {
    const hidden = { includeHiddenElements: true };
    const [plate] = screen.getAllByTestId('notice-turn', hidden);
    const style = (text: string) => StyleSheet.flatten(within(plate).getByText(text, hidden).props.style);
    return {
      plate: StyleSheet.flatten(plate.props.style),
      label: style('Back online').color,
    };
  };
  const pill = (
    <TurnChip seconds={30} active resetKey="t" scale={S} spokenSeat="" connection={{ state: 'back', text: 'Back online' }} />
  );

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('stands on black enamel in its tone, its words in the same ink at the urgent threshold', async () => {
    const want = NoticePalette.bar.ok;
    const r = await render(pill);
    let d = drawn();
    expect(d.plate.backgroundColor).toBeUndefined();
    expect(d.label).toBe(want.ink);
    await tick(30 - urgentThresholdSeconds(30));
    d = drawn();
    expect(d.label).toBe(want.ink);
    await r.unmount();
  });

  it('draws no plate while there is nothing to say, and still speaks the turn', async () => {
    const r = await render(<TurnChip seconds={30} active resetKey="t" scale={S} spokenSeat="Your turn." />);
    expect(screen.queryByTestId('notice-turn', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByLabelText(/^Your turn\./)).toBeTruthy();
    await r.unmount();
  });

  const connected = (state: ConnectionNote['state'], active = true) => (
    <TurnChip seconds={30} active={active} resetKey="t" scale={S} spokenSeat="" connection={{ state, text: 'Note' }} />
  );
  for (const [state, tone, active] of [
    ['reconnected', 'ok', false],
    ['back', 'ok', true],
  ] as const) {
    it(`carries the connection, ${state}`, async () => {
      const r = await render(connected(state, active));
      const hidden = { includeHiddenElements: true };
      const [plate] = screen.getAllByTestId('notice-turn', hidden);
      const dotStyle = StyleSheet.flatten(within(plate).getByTestId('turn-chip-dot', hidden).props.style);
      const { ink, dot } = NoticePalette.bar[tone];
      expect(dotStyle.backgroundColor).toBe(dot.color);
      expect(StyleSheet.flatten(within(plate).getByText('Note', hidden).props.style).color).toBe(ink);
      expect(dotStyle.opacity ?? 1).toBe(1);
      await r.unmount();
    });
  }

  it.each(['offline', 'reconnecting', 'lost'] as const)('draws no plate while the link is %s, which a slab says, and is still the voice of it', async (state) => {
    const r = await render(connected(state));
    expect(screen.queryByTestId('notice-turn', { includeHiddenElements: true })).toBeNull();
    expect(screen.getAllByLabelText('Note').length).toBeGreaterThan(0);
    await r.unmount();
  });

  it('gives way to a slab over the cloth when the device goes offline, and reads the online screen\'s note otherwise', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} connection={{ state: 'reconnected', text: 'Besi is back' }} />
      </SafeAreaProvider>,
    );
    const hidden = { includeHiddenElements: true };
    const said = () => [screen.queryAllByTestId('notice-turn', hidden).length, screen.queryAllByTestId('link-down', hidden).length];
    expect(said()).toEqual([1, 0]);
    await setConnectivity(false);
    expect(said()).toEqual([0, 1]);
    expect(within(screen.getByTestId('link-down', hidden)).getByText(en['offlineBanner.text'], hidden)).toBeTruthy();
    await setConnectivity(null);
    expect(said()).toEqual([1, 0]);
    await r.unmount();
  });

  it("gives way to the viewer's own running clock when another seat is back", async () => {
    const r = await render(connected('reconnected'));
    await tick(30 - CLOCK_RUNNING_OUT_SECONDS);
    const hidden = { includeHiddenElements: true };
    expect(left()).toBe(CLOCK_RUNNING_OUT_SECONDS);
    expect(screen.queryByText('Note', hidden)).toBeNull();
    await r.unmount();
  });

  it('offers Riprova on a lost connection as one key, named for why it is there', async () => {
    const retry = jest.fn();
    const r = await render(
      <LinkDown at={{ x: 0, y: 0, w: 300, h: 180 }} scale={S} note={{ state: 'lost', text: 'Connessione persa', action: { label: 'Riprova', onPress: retry } }} />
    );
    const button = screen.getByRole('button', { name: 'Connessione persa, Riprova' });
    expect(screen.getAllByText('Riprova', { includeHiddenElements: true })).toHaveLength(1);
    await fireEvent.press(button);
    expect(retry).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('holds a frozen clock at its count, and runs on from there', async () => {
    const chip = (frozen: boolean) => (
      <TurnChip seconds={30} active frozen={frozen} resetKey="t" scale={S} spokenSeat="" />
    );
    const r = await render(chip(false));
    await tick(5);
    expect(left()).toBe(25);
    await r.rerender(chip(true));
    await tick(10);
    expect(left()).toBe(25);
    await r.rerender(chip(false));
    await tick(1);
    expect(left()).toBe(24);
    await r.unmount();
  });

  it('a clock held once it has run out stays at zero and expires once', async () => {
    const expire = jest.fn();
    const chip = (frozen: boolean) => (
      <TurnChip seconds={2} active frozen={frozen} resetKey="t" scale={S} spokenSeat="" onExpire={expire} />
    );
    const r = await render(chip(false));
    await tick(2);
    expect(left()).toBe(0);
    expect(expire).toHaveBeenCalledTimes(1);
    await r.rerender(chip(true));
    await r.rerender(chip(false));
    await tick(3);
    expect(left()).toBe(0);
    expect(expire).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('keeps the offline table on its clock when the device goes offline', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
      </SafeAreaProvider>,
    );
    await setConnectivity(false);
    expect(screen.queryByTestId('notice-turn', { includeHiddenElements: true })).toBeNull();
    await r.unmount();
  });

  it('leaves the offline note to the pill off the table while focus mode hides the turn pill', async () => {
    const hidden = { includeHiddenElements: true };
    const r = await render(
      <SettingsProvider>
        <SafeAreaProvider initialMetrics={METRICS}>
          <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} connection={null} />
          <OfflineBanner over="table" />
        </SafeAreaProvider>
      </SettingsProvider>,
    );
    const live = () => screen.getAllByTestId('offline-banner', hidden).at(-1)!.props.accessibilityLiveRegion;
    await setConnectivity(false);
    expect(live()).toBe('none');
    const knob = screen.getByLabelText(en['gameTable.settingsA11yLabel'], hidden);
    await act(async () => fireEvent.press(knob));
    await act(async () => fireEvent.press(screen.getByTestId(`settings-row-${en['gameSettingsSheet.focusMode']}`, hidden)));
    await act(async () => fireEvent.press(knob));
    expect(live()).toBe('assertive');
    await r.unmount();
  });

  it('takes the offline note back from the pill off the table once its own turn pill returns through focus mode', async () => {
    const hidden = { includeHiddenElements: true };
    const table = (ownLink: 'up' | 'reconnecting') => (
      <SettingsProvider>
        <SafeAreaProvider initialMetrics={METRICS}>
          <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} ownLink={ownLink}
            connection={ownLink === 'reconnecting' ? { state: 'reconnecting', text: 'Riconnessione…' } : null} />
          <OfflineBanner over="table" />
        </SafeAreaProvider>
      </SettingsProvider>
    );
    const r = await render(table('up'));
    const live = () => screen.getAllByTestId('offline-banner', hidden).at(-1)!.props.accessibilityLiveRegion;
    await setConnectivity(false);
    const knob = screen.getByLabelText(en['gameTable.settingsA11yLabel'], hidden);
    await act(async () => fireEvent.press(knob));
    await act(async () => fireEvent.press(screen.getByTestId(`settings-row-${en['gameSettingsSheet.focusMode']}`, hidden)));
    await act(async () => fireEvent.press(knob));
    expect(live()).toBe('assertive');
    await r.rerender(table('reconnecting'));
    expect(live()).toBe('none');
    await r.unmount();
  });

  it('brings the turn pill back through focus mode while the viewer is not online, so Riprova stays in reach', async () => {
    const hidden = { includeHiddenElements: true };
    const lost = { state: 'lost', text: 'Connessione persa', action: { label: 'Riprova', onPress: noop } } as const;
    const neverUp = { state: 'reconnecting', text: 'Riconnessione…' } as const;
    const table = (ownLink: 'up' | 'dropped' | 'lost', connection: typeof lost | typeof neverUp | null = ownLink === 'lost' ? lost : null) => (
      <SettingsProvider>
        <SafeAreaProvider initialMetrics={METRICS}>
          <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop}
            ownLink={ownLink} connection={connection} />
        </SafeAreaProvider>
      </SettingsProvider>
    );
    const r = await render(table('up'));
    const knob = screen.getByLabelText(en['gameTable.settingsA11yLabel'], hidden);
    await act(async () => fireEvent.press(knob));
    await act(async () => fireEvent.press(screen.getByTestId(`settings-row-${en['gameSettingsSheet.focusMode']}`, hidden)));
    await act(async () => fireEvent.press(knob));
    const stack = () => screen.getByTestId('game-hud-stack', hidden);
    const reach = async () => {
      await act(async () => jest.advanceTimersByTime(16));
      return [stack().props.pointerEvents, (getAnimatedStyle(stack()) as { opacity: number }).opacity];
    };
    expect(await reach()).toEqual(['none', 0]);
    await r.rerender(table('dropped'));
    expect(await reach()).toEqual(['none', 0]);
    await r.rerender(table('lost'));
    expect(await reach()).toEqual(['box-none', 1]);
    await r.rerender(table('up', neverUp));
    expect(await reach()).toEqual(['box-none', 1]);
    await r.unmount();
  });

  it('is the one notice plate in the HUD stack, and only while it has words', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} connection={null} />
      </SafeAreaProvider>,
    );
    const stack = screen.getByTestId('game-hud-stack', { includeHiddenElements: true });
    expect(within(stack).queryByTestId(/^notice-/, { includeHiddenElements: true })).toBeNull();
    await r.rerender(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} connection={{ state: 'back', text: 'Di nuovo online' }} />
      </SafeAreaProvider>,
    );
    expect(within(stack).getAllByTestId(/^notice-/, { includeHiddenElements: true }).map((n) => n.props.testID)).toEqual(['notice-turn']);
    await r.unmount();
  });
});

describe("the table's refusals and lines", () => {
  const hidden = { includeHiddenElements: true };
  const edge = (id: string) => StyleSheet.flatten(screen.getByTestId(id, hidden).props.style).borderColor;
  const said = (text: string) =>
    screen.getAllByRole('text', hidden).filter((n) => n.props.accessibilityLiveRegion === 'polite' && n.props.accessibilityLabel === text).length;
  const at = (state: GameState, error: ServerError | null = null, tableCovered = false) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable gameState={state} viewerSeat={0} error={error} tableCovered={tableCovered} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
    </SafeAreaProvider>
  );
  const nope = (seq: number) => ({ text: 'Nope', seq });
  const withAna = (over: Partial<Player>) => ({ ...STATE, players: STATE.players.map((p, i) => (i === 0 ? { ...p, ...over } : p)) });

  it('a refused GIOCA says its reason on the key, and the slot reads it out', async () => {
    const r = await render(at({ ...STATE, currentTurnIndex: 0 }));
    await act(async () => {
      await activate(screen.getByLabelText(cardSpokenName(card('3_spades', '3', 'spades'), t)));
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('btn-gioca'));
    });
    expect(within(screen.getByTestId('btn-gioca')).getByText(t('gameTable.need.higher'), hidden)).toBeTruthy();
    await waitFor(() => expect(said(sentence(t('gameTable.playA11ySpokenTooLow')))).toBe(1));
    await r.unmount();
  });

  it('a refused reason is not read back when a cover over the table lifts', async () => {
    const yours = { ...STATE, currentTurnIndex: 0 };
    const r = await render(at(yours));
    await act(async () => {
      await activate(screen.getByLabelText(cardSpokenName(card('3_spades', '3', 'spades'), t)));
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('btn-gioca'));
    });
    await r.rerender(at(yours, null, true));
    await r.rerender(at(yours));
    await act(async () => {
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(said(sentence(t('gameTable.playA11ySpokenTooLow')))).toBe(0);
    await r.unmount();
  });

  it('a seat gone out stands with its medal and its place where its hand was, and waits for the others', async () => {
    const r = await render(at(withAna({ hand: [], finishPosition: 1 })));
    const stand = within(screen.getByTestId('finish-stand', hidden));
    expect(stand.getByText(`${t('scorePill.place', { position: t('result.position1') })}!`, hidden)).toBeTruthy();
    expect(stand.getByText(t('gameTable.waitingOthers'), hidden)).toBeTruthy();
    expect(stand.getByTestId('seat-finish-trophy', hidden)).toBeTruthy();
    await r.unmount();
  });

  it('going out is read out by a region that was there before it, and no longer once the round is over', async () => {
    const r = await render(at(STATE));
    const region = () => screen.getByTestId('finish-status', hidden);
    const spoken = async () => {
      await act(async () => {
        await new Promise((done) => setTimeout(done, 20));
      });
      return region().props.accessibilityLabel;
    };
    const before = region();
    expect(await spoken()).toBe('');
    const out = withAna({ hand: [], finishPosition: 1 });
    await r.rerender(at(out));
    expect(await spoken()).toBe(`${t('scorePill.place', { position: t('result.position1') })}. ${t('gameTable.waitingOthers')}`);
    expect(region()).toBe(before);
    await r.rerender(at({ ...out, roundOver: true }));
    expect(await spoken()).toBe('');
    await r.unmount();
  });

  it('whoever only watches is told nothing of a place: the player who went out keeps their name, with the medal on it', async () => {
    const watching = (state: GameState) => {
      const table = at(state);
      return React.cloneElement(table, {}, React.cloneElement(table.props.children, { spectating: true }));
    };
    const r = await render(watching(STATE));
    await r.rerender(watching(withAna({ hand: [], finishPosition: 1 })));
    await act(async () => {
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(screen.queryByTestId('finish-stand', hidden)).toBeNull();
    expect(screen.getByTestId('finish-status', hidden).props.accessibilityLabel).toBe('');
    const seat = within(screen.getByTestId('watched-seat', hidden));
    expect(seat.getAllByText(STATE.players[0].name, hidden).length).toBeGreaterThan(0);
    expect(seat.getByTestId('seat-finish-trophy', hidden)).toBeTruthy();
    await r.unmount();
  });

  it('whoever only watches is told between two rounds that the players are waited for, and nothing once the match is over', async () => {
    const watching = (over: Partial<GameState>, scored: { matchOver?: boolean; placementPoints?: Record<string, number> } = {}) => {
      const table = at({ ...STATE, ...over });
      return React.cloneElement(table, {}, React.cloneElement(table.props.children, { spectating: true, ...scored }));
    };
    const r = await render(watching({}));
    expect(within(screen.getByTestId('watching', hidden)).getByText(t('gameTable.watching'), hidden)).toBeTruthy();
    await r.rerender(watching({ roundOver: true }));
    expect(within(screen.getByTestId('watching', hidden)).getByText(t('gameTable.watching'), hidden)).toBeTruthy();
    await r.rerender(watching({ roundOver: true }, { placementPoints: { player_0: 3 } }));
    expect(within(screen.getByTestId('watching', hidden)).getByText(t('gameTable.waitingOthers'), hidden)).toBeTruthy();
    await r.rerender(watching({ roundOver: true }, { matchOver: true, placementPoints: { player_0: 3 } }));
    expect(screen.queryByTestId('watching', hidden)).toBeNull();
    await r.unmount();
  });

  it('a seat the round placed last keeps its hand and is not told it finished', async () => {
    const r = await render(at(withAna({ finishPosition: 4 })));
    expect(screen.queryByTestId('finish-stand', hidden)).toBeNull();
    expect(screen.queryByText(t('gameTable.waitingOthers'), hidden)).toBeNull();
    expect(screen.getAllByTestId(/^hand-card-/, hidden).length).toBe(STATE.players[0].hand.length);
    await r.unmount();
  });

  it('an empty hand not yet out is the same gold pill', async () => {
    const r = await render(at(withAna({ hand: [] })));
    expect(edge('notice-emptyHand')).toBe(NoticePalette.pill.gold.edge);
    expect(within(screen.getByTestId('notice-emptyHand', hidden)).getByText(t('gameShared.emptyHand'), hidden)).toBeTruthy();
    await r.unmount();
  });

  it('an error arrives as the toast float in the bad tone, and the same error again floats again', async () => {
    const r = await render(at(STATE, nope(1)));
    expect(edge('notice-errorToast')).toBe(NoticePalette.float.bad.edge);
    await waitFor(() => expect(said('Nope')).toBe(1));
    await r.rerender(at(STATE, null));
    expect(said('Nope')).toBe(0);
    await r.rerender(at(STATE, nope(2)));
    await waitFor(() => expect(said('Nope')).toBe(1));
    expect(screen.getAllByTestId('notice-errorToast', hidden)).toHaveLength(1);
    await r.unmount();
  });

  it('an error arriving under a cover is not read out when the cover lifts', async () => {
    const r = await render(at(STATE, null, true));
    await r.rerender(at(STATE, nope(1), true));
    await r.rerender(at(STATE, nope(1)));
    await act(async () => {
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(said('Nope')).toBe(0);
    await r.unmount();
  });

  let live: FakeSocket;
  const online = async (child: React.ReactNode) => {
    const view = await renderApp(<SafeAreaProvider initialMetrics={METRICS}>{child}</SafeAreaProvider>, {
      user: { id: 'u1', username: 'Ana' },
      online: true,
      connected: true,
    });
    live = view.socket();
    return view;
  };
  const refuse = () => live.deliver('game:error', { code: 'NEWER_SERVER_REFUSAL', message: 'Nope' });
  const deal = () => live.deliver('game:state', wire(STATE, 0, { players: STATE.players.map((p) => ({ ...p, handCount: p.hand.length, vacated: false })) }), () => {});

  it('the same server error arriving twice floats twice', async () => {
    const OnlineTable = () => (
      <GameTable gameState={STATE} viewerSeat={0} error={useServerError('table')} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
    );
    const r = await online(<OnlineTable />);
    await deal();
    await refuse();
    const first = screen.getByTestId('notice-errorToast', hidden);
    await refuse();
    expect(screen.getByTestId('notice-errorToast', hidden) === first).toBe(false);
    await r.unmount();
  });

  it('leaving the table retires its refusal, so the lobby under it does not show one', async () => {
    const seen: { error?: ServerError | null; leaveRoom?: () => void } = {};
    const Probe = () => {
      seen.error = useServerError('lobby');
      seen.leaveRoom = useOnlineRoom().leaveRoom;
      return null;
    };
    const r = await online(<Probe />);
    await refuse();
    expect(seen.error?.text).toBe('Nope');
    await act(async () => seen.leaveRoom?.());
    expect(seen.error).toBeNull();
    await r.unmount();
  });
});

describe('an autopass', () => {
  const hidden = { includeHiddenElements: true };
  const onMove: GameState = { ...STATE, currentTurnIndex: 0, lastMove: { seq: 1, kind: 'play', seat: 1 } };
  const passed: GameState = { ...STATE, currentTurnIndex: 3, passCount: 1, lastMove: { seq: 2, kind: 'pass', seat: 0, closedTrick: false } };
  const at = (state: GameState, autoPassed: number) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable gameState={state} viewerSeat={0} autoPassed={autoPassed} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
    </SafeAreaProvider>
  );
  const floated = () => {
    const plates = screen.queryAllByTestId('notice-passFloat', hidden);
    expect(plates).toHaveLength(1);
    return within(plates[0]);
  };
  const reads = (words: string) => {
    expect(floated().queryByText(words, hidden)).toBeTruthy();
    expect(floated().queryByText(t('gameShared.passedLabel'), hidden)).toBeNull();
  };

  it('floats the pass reading its own title, the pass and its notice in one render', async () => {
    const r = await render(at(onMove, 0));
    await r.rerender(at(passed, 1));
    reads(t('game.autoPassTitle'));
    await r.unmount();
  });

  it('re-titles the viewer\'s pass that landed first, in the same life, never a second float', async () => {
    const r = await render(at(onMove, 0));
    await r.rerender(at(passed, 0));
    const plate = screen.getByTestId('notice-passFloat', hidden);
    await r.rerender(at(passed, 1));
    reads(t('game.autoPassTitle'));
    expect(screen.getByTestId('notice-passFloat', hidden)).toBe(plate);
    await r.unmount();
  });

  it('warns the hand once per autopass it counts, from either table, never on mounting or on the count resetting', async () => {
    await bootFeedback();
    const warns = () => haptics().filter((h) => h === 'notificationWarning');
    const r = await render(at(onMove, 2));
    expect(warns()).toHaveLength(0);
    await r.rerender(at(passed, 3));
    expect(warns()).toHaveLength(1);
    await r.rerender(at(passed, 3));
    await r.rerender(at(passed, 0));
    expect(warns()).toHaveLength(1);
    await r.unmount();
  });

  it('floats nothing for a timed-out lead, where the server played a card rather than passed', async () => {
    const leading = { ...STATE, currentTurnIndex: 0, lastPlayedCombination: null, lastPlayedBy: -1 };
    const led = { ...STATE, currentTurnIndex: 3, lastPlayedCombination: buildCombination([card('3_spades', '3', 'spades')]), lastPlayedBy: 0 };
    const r = await render(at(leading, 0));
    await r.rerender(at(led, 0));
    await r.rerender(at(led, 1));
    expect(screen.queryAllByTestId('notice-passFloat', hidden)).toHaveLength(0);
    await r.unmount();
  });
});

describe('the end-match vote', () => {
  it('is said once in the place of the table\'s sentence and then waits in the settings, a dot on their key', async () => {
    jest.useFakeTimers();
    const hidden = { includeHiddenElements: true };
    const table = (votes: number) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        <SettingsProvider>
        <GameTable gameState={STATE} viewerSeat={0} endMatchVote={{ voted: false, votes, total: 3, onPress: noop }} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
        </SettingsProvider>
      </SafeAreaProvider>
    );
    const calls = () => screen.queryAllByTestId('end-match-call', hidden).length;
    const r = await render(table(0));
    expect(calls()).toBe(1);
    await act(async () => void jest.advanceTimersByTime(Reading.notice + 16));
    expect(calls()).toBe(0);
    expect(screen.getByTestId('menu-dot', hidden)).toBeTruthy();
    await r.rerender(table(1));
    expect(calls()).toBe(1);
    await act(async () => fireEvent.press(screen.getByLabelText(en['gameTable.settingsA11yLabel'], hidden)));
    expect(within(screen.getByTestId('end-match-vote', hidden)).getByText(`${en['game.endMatchVoteShort']} 1/3`, hidden)).toBeTruthy();
    await r.unmount();
    jest.useRealTimers();
  });

  it('keeps the viewer\'s own vote standing with the count, and gives the place back once it is taken back', async () => {
    jest.useFakeTimers();
    const hidden = { includeHiddenElements: true };
    const press = jest.fn();
    const table = (voted: boolean, votes: number) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        <SettingsProvider>
        <GameTable gameState={STATE} viewerSeat={0} endMatchVote={{ voted, votes, total: 3, onPress: press }} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
        </SettingsProvider>
      </SafeAreaProvider>
    );
    const stands = (words: string) => within(screen.getByTestId('end-match-call', hidden)).getByText(words, hidden);
    const waits = () => act(async () => void jest.advanceTimersByTime(3 * Reading.notice));
    const r = await render(table(false, 0));
    await waits();
    await r.rerender(table(true, 1));
    await waits();
    expect(stands(`${en['game.endMatchVoted']} 1/3`)).toBeTruthy();
    await r.rerender(table(true, 2));
    await waits();
    expect(stands(`${en['game.endMatchVoted']} 2/3`)).toBeTruthy();
    await act(async () => fireEvent.press(within(screen.getByTestId('end-match-call', hidden)).getByLabelText(en['game.endMatchWithdrawButton'], hidden)));
    expect(press).toHaveBeenCalledTimes(1);
    await r.rerender(table(false, 0));
    await waits();
    expect(screen.queryByTestId('end-match-call', hidden)).toBeNull();
    await r.rerender(table(false, 1));
    expect(stands(`${en['game.endMatchVoteShort']} 1/3`)).toBeTruthy();
    await r.unmount();
    jest.useRealTimers();
  });
});
