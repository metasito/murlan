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
import { mockupPx, NOTICES, type NoticeKind } from '@/components/table/noticeModel';
import { GameTable } from '@/components/GameTable';
import { OfflineBanner } from '@/components/OfflineBanner';
import { en } from '@/locales/en';
import { SettingsProvider } from '@/context/SettingsContext';
import { TurnChip } from '@/components/table/notices/hud';
import type { ConnectionNote } from '@/components/table/connectionNote';
import { CHIP_H } from '@/components/seatLayout';
import { CLOCK_RUNNING_OUT_SECONDS, urgentThresholdSeconds } from '@/components/turnTimerUi';
import { Colors, makeShadow, NoticePalette, Radius, TABLE_FONT_SCALE_MAX } from '@/lib/theme';
import { RetryKey } from '@/components/table/actions';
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

// No layout runs here: tests/e2e/tableNotices.nightly.spec.ts's 1.2x case measures the fit; this pins the two halves of it.
describe('the who-starts tile', () => {
  it('caps its rank like all table text, and grows to hold it rather than clipping', async () => {
    const r = await render(NOTICE_GALLERY.whoStarts[0].render(1));
    const tile = screen.getByTestId('notice-tile');
    const rank = within(tile).getByText('3');
    expect(rank.props.allowFontScaling).not.toBe(false);
    expect(rank.props.maxFontSizeMultiplier).toBe(TABLE_FONT_SCALE_MAX);
    const box = StyleSheet.flatten(tile.props.style);
    expect([box.width, box.height, box.overflow]).toEqual([undefined, undefined, undefined]);
    expect(box.minHeight).toBeGreaterThan(0);
    await r.unmount();
  });
});

const card = (id: string, rank: Card['rank'], suit: Card['suit']): Card => ({ id, rank, suit, isJoker: false });
const seat = (i: number, name: string): Player => ({
  id: `player_${i}`,
  name,
  hand: [card(`3_${i}`, '3', 'spades'), card(`4_${i}`, '4', 'clubs')],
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

describe('the HUD combination pill', () => {
  it('is a notice plate, the only one in the top bar', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
      </SafeAreaProvider>,
    );
    const bar = screen.getByTestId('game-top-bar', { includeHiddenElements: true });
    const plates = within(bar).getAllByTestId('notice-hudCombo', { includeHiddenElements: true });
    expect(plates).toHaveLength(1);
    expect(StyleSheet.flatten(plates[0].props.style).borderColor).toBe(NoticePalette.pill.neutral.edge);
    await r.unmount();
  });
});

describe('the turn pill', () => {
  const S = 1.2;
  const at = (px: number) => mockupPx(px, S);
  const TURN = {
    neutral: { lit: false, edge: Colors.goldBorder, label: Colors.textSecondary, dot: Colors.gold, count: Colors.gold, glow: null, dotGlow: null },
    lit: {
      lit: true,
      edge: 'rgba(243,224,166,0.8)',
      label: Colors.goldLit,
      dot: Colors.goldLit,
      count: Colors.goldLit,
      glow: makeShadow(Colors.goldLit, 0, 0, 0.28, at(20.6), 0),
      dotGlow: makeShadow(Colors.goldLit, 0, 0, 1, at(6), 0),
    },
  } as const;
  const tick = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
  };
  const drawn = () => {
    const hidden = { includeHiddenElements: true };
    const [plate] = screen.getAllByTestId('notice-turn', hidden);
    const style = (text: string) => StyleSheet.flatten(screen.getByText(text, hidden).props.style);
    return {
      plate: StyleSheet.flatten(plate.props.style),
      dot: StyleSheet.flatten(within(plate).getByTestId('turn-chip-dot', hidden).props.style),
      label: style('Your turn').color,
      labelSize: style('Your turn').fontSize,
      count: (n: number) => style(String(n)).color,
      countSize: (n: number) => style(String(n)).fontSize,
    };
  };
  const pill = (lit: boolean) => (
    <TurnChip seconds={30} active resetKey="t" scale={S} lit={lit} chipText="Your turn" spokenSeat="" />
  );

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  for (const [tone, want] of Object.entries(TURN)) {
    it(`paints the ${tone} pill as #turn, its count in its ink until the urgent threshold and dim red after`, async () => {
      const r = await render(pill(want.lit));
      let d = drawn();
      expect(d.plate).toMatchObject({ height: CHIP_H(S), borderColor: want.edge });
      expect(d.plate.paddingHorizontal).toBeCloseTo(at(13));
      expect(d.plate.gap).toBeCloseTo(at(7));
      expect(d.labelSize).toBeCloseTo(at(10));
      expect(d.countSize(30)).toBeCloseTo(at(12));
      const glowKeys = (style: object) => Object.keys(style).filter((k) => /shadow|elevation/i.test(k));
      if (want.glow) expect(d.plate).toMatchObject(want.glow);
      else expect(glowKeys(d.plate)).toEqual([]);
      if (want.dotGlow) expect(d.dot).toMatchObject(want.dotGlow);
      else expect(glowKeys(d.dot)).toEqual([]);
      expect(d.dot).toMatchObject({ width: at(6), height: at(6), backgroundColor: want.dot });
      expect(d.label).toBe(want.label);
      expect(d.count(30)).toBe(want.count);
      await tick(30 - urgentThresholdSeconds(30));
      d = drawn();
      expect(d.count(urgentThresholdSeconds(30))).toBe(Colors.dangerDim);
      expect(d.plate.borderColor).toBe(want.edge);
      await r.unmount();
    });
  }

  it("the gallery's clocks stand still, so its last-seconds pill stays ember however long the bench shows it", async () => {
    for (const fixture of fixtures('turn')) {
      const r = await render(fixture.render(S));
      await tick(CLOCK_RUNNING_OUT_SECONDS + 1);
      const [plate] = screen.getAllByTestId('notice-turn', { includeHiddenElements: true });
      expect([fixture.name, StyleSheet.flatten(plate.props.style).borderColor]).toEqual([fixture.name, edgeOf('turn', fixture.tone)]);
      await r.unmount();
    }
  });

  it("turns ember in the lit pill's last CLOCK_RUNNING_OUT_SECONDS, with #1265's colours and glow", async () => {
    const r = await render(pill(true));
    await tick(30 - CLOCK_RUNNING_OUT_SECONDS);
    const d = drawn();
    expect(d.plate).toMatchObject({ borderColor: Colors.ember, ...makeShadow(Colors.emberGlow, 0, 0, 0.5, 18 * S, 0) });
    expect(d.dot).toMatchObject({ backgroundColor: Colors.emberDot, ...makeShadow(Colors.emberDot, 0, 0, 1, 9 * S, 0) });
    expect(d.label).toBe(Colors.emberLabel);
    expect(d.count(CLOCK_RUNNING_OUT_SECONDS)).toBe(Colors.emberCount);
    await r.unmount();
  });

  const connected = (state: ConnectionNote['state'], active = true) => (
    <TurnChip seconds={30} active={active} resetKey="t" scale={S} lit chipText="Your turn" spokenSeat="" connection={{ state, text: 'Note' }} />
  );
  for (const [state, edge, ink, dot, active] of [
    ['offline', Colors.offlineEdge, Colors.offlineInk, Colors.offlineDot, true],
    ['reconnected', Colors.onlineEdge, Colors.onlineInk, Colors.onlineDot, false],
    ['reconnecting', Colors.goldBorder, Colors.textSecondary, Colors.gold, true],
    ['back', Colors.onlineEdge, Colors.onlineInk, Colors.onlineDot, true],
    ['lost', Colors.offlineEdge, Colors.offlineInk, Colors.offlineDot, true],
  ] as const) {
    it(`carries the connection, ${state}, in place of the seat and its count`, async () => {
      const r = await render(connected(state, active));
      const hidden = { includeHiddenElements: true };
      const [plate] = screen.getAllByTestId('notice-turn', hidden);
      const dotStyle = StyleSheet.flatten(within(plate).getByTestId('turn-chip-dot', hidden).props.style);
      expect(StyleSheet.flatten(plate.props.style).borderColor).toBe(edge);
      expect(dotStyle.backgroundColor).toBe(dot);
      expect(StyleSheet.flatten(within(plate).getByText('Note', hidden).props.style).color).toBe(ink);
      expect(screen.queryByTestId('turn-chip-count', hidden) !== null).toBe(['offline', 'reconnecting', 'lost'].includes(state));
      expect(screen.queryByText('Your turn', hidden)).toBeNull();
      expect(dotStyle.opacity ?? 1).toBe(1);
      await r.unmount();
    });
  }

  it('keeps a muted count while the link is down, and none for a seat that is not on the clock', async () => {
    const hidden = { includeHiddenElements: true };
    for (const state of ['reconnecting', 'lost'] as const) {
      const r = await render(connected(state));
      const count = screen.getByTestId('turn-chip-count', hidden);
      expect(StyleSheet.flatten(count.props.style).color).not.toBe(Colors.emberCount);
      await r.unmount();
    }
    const idle = await render(connected('reconnecting', false));
    expect(screen.queryByTestId('turn-chip-count', hidden)).toBeNull();
    await idle.unmount();
  });

  it('turns bad on the table when the device goes offline, and reads the online screen\'s note otherwise', async () => {
    const table = (connection?: ConnectionNote) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} connection={connection} />
      </SafeAreaProvider>
    );
    const edge = () => StyleSheet.flatten(screen.getAllByTestId('notice-turn', { includeHiddenElements: true })[0].props.style).borderColor;
    const r = await render(table({ state: 'reconnected', text: 'Besi is back' }));
    expect(edge()).toBe(Colors.onlineEdge);
    await setConnectivity(false);
    expect(edge()).toBe(Colors.offlineEdge);
    await setConnectivity(null);
    expect(edge()).toBe(Colors.onlineEdge);
    await r.unmount();
  });

  it("gives way to the viewer's own running clock when another seat is back", async () => {
    const r = await render(connected('reconnected'));
    await tick(30 - CLOCK_RUNNING_OUT_SECONDS);
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId('turn-chip-count', hidden)).toBeTruthy();
    expect(screen.queryByText('Note', hidden)).toBeNull();
    expect(StyleSheet.flatten(screen.getAllByTestId('notice-turn', hidden)[0].props.style).borderColor).toBe(Colors.ember);
    await r.unmount();
  });

  it('offers Riprova on a lost connection as one button, the whole pill its target', async () => {
    const retry = jest.fn();
    const r = await render(
      <TurnChip seconds={30} active resetKey="t" scale={S} lit chipText="Your turn" spokenSeat=""
        connection={{ state: 'lost', text: 'Connessione persa', action: { label: 'Riprova', onPress: retry } }} />
    );
    const button = screen.getByRole('button', { name: 'Connessione persa, Riprova' });
    const key = StyleSheet.flatten(screen.getByTestId('turn-chip-retry', { includeHiddenElements: true }).props.style);
    expect(key).toMatchObject({ backgroundColor: Colors.gold, color: Colors.badgeInk });
    expect(screen.getByText('Riprova', { includeHiddenElements: true })).toBeTruthy();
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(button);
    expect(retry).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('holds a frozen clock at its count, and runs on from there', async () => {
    const chip = (frozen: boolean) => (
      <TurnChip seconds={30} active frozen={frozen} resetKey="t" scale={S} lit chipText="Your turn" spokenSeat="" />
    );
    const count = () => screen.getByTestId('turn-chip-count', { includeHiddenElements: true }).props.children;
    const r = await render(chip(false));
    await tick(5);
    expect(count()).toBe(25);
    await r.rerender(chip(true));
    await tick(10);
    expect(count()).toBe(25);
    await r.rerender(chip(false));
    await tick(1);
    expect(count()).toBe(24);
    await r.unmount();
  });

  it('a clock held once it has run out stays at zero and expires once', async () => {
    const expire = jest.fn();
    const chip = (frozen: boolean) => (
      <TurnChip seconds={2} active frozen={frozen} resetKey="t" scale={S} lit chipText="Your turn" spokenSeat="" onExpire={expire} />
    );
    const count = () => screen.getByTestId('turn-chip-count', { includeHiddenElements: true }).props.children;
    const r = await render(chip(false));
    await tick(2);
    expect(count()).toBe(0);
    expect(expire).toHaveBeenCalledTimes(1);
    await r.rerender(chip(true));
    await r.rerender(chip(false));
    await tick(3);
    expect(count()).toBe(0);
    expect(expire).toHaveBeenCalledTimes(1);
    await r.unmount();
  });

  it('keeps the offline table on its clock when the device goes offline', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
      </SafeAreaProvider>,
    );
    const edge = () => StyleSheet.flatten(screen.getAllByTestId('notice-turn', { includeHiddenElements: true })[0].props.style).borderColor;
    const before = edge();
    await setConnectivity(false);
    expect(edge()).toBe(before);
    await r.unmount();
  });

  it('leaves the offline note to the pill off the table while focus mode hides the turn pill', async () => {
    const hidden = { includeHiddenElements: true };
    const r = await render(
      <SettingsProvider>
        <SafeAreaProvider initialMetrics={METRICS}>
          <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} connection={null} />
          <OfflineBanner />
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
          <OfflineBanner />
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

  it('is the one notice plate in the HUD stack', async () => {
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable gameState={STATE} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
      </SafeAreaProvider>,
    );
    const stack = screen.getByTestId('game-hud-stack', { includeHiddenElements: true });
    const plates = within(stack).getAllByTestId('notice-turn', { includeHiddenElements: true });
    expect(plates).toHaveLength(1);
    expect(within(plates[0]).getAllByTestId('turn-chip-dot', { includeHiddenElements: true })).toHaveLength(1);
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

  it('a refused GIOCA floats its reason in the bad tone, and the slot reads it out', async () => {
    const r = await render(at({ ...STATE, currentTurnIndex: 0 }));
    await act(async () => {
      await activate(screen.getByLabelText(cardSpokenName(card('3_0', '3', 'spades'), t)));
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('btn-gioca'));
    });
    expect(edge('notice-rejectFloat')).toBe(NoticePalette.float.bad.edge);
    expect(within(screen.getByTestId('notice-rejectFloat', hidden)).getByText(sentence(t('gameTable.playA11ySpokenTooLow')), hidden)).toBeTruthy();
    await waitFor(() => expect(said(sentence(t('gameTable.playA11ySpokenTooLow')))).toBe(1));
    await r.unmount();
  });

  it('a refused reason is not read back when a cover over the table lifts', async () => {
    const yours = { ...STATE, currentTurnIndex: 0 };
    const r = await render(at(yours));
    await act(async () => {
      await activate(screen.getByLabelText(cardSpokenName(card('3_0', '3', 'spades'), t)));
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

  it('a seat gone out waits for the others on a gold pill, in its own words', async () => {
    const r = await render(at(withAna({ hand: [], finishPosition: 1 })));
    expect(edge('notice-waitingOthers')).toBe(NoticePalette.pill.gold.edge);
    expect(within(screen.getByTestId('notice-waitingOthers', hidden)).getByText(t('gameTable.waitingOthers'), hidden)).toBeTruthy();
    await r.unmount();
  });

  it('a seat the round placed last keeps its hand and is not told it finished', async () => {
    const r = await render(at(withAna({ finishPosition: 4 })));
    expect(screen.queryByTestId('notice-waitingOthers', hidden)).toBeNull();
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
    const led = { ...STATE, currentTurnIndex: 3, lastPlayedCombination: buildCombination([card('3_0', '3', 'spades')]), lastPlayedBy: 0 };
    const r = await render(at(leading, 0));
    await r.rerender(at(led, 0));
    await r.rerender(at(led, 1));
    expect(screen.queryAllByTestId('notice-passFloat', hidden)).toHaveLength(0);
    await r.unmount();
  });
});

describe('the end-match vote', () => {
  it('gives way to the open score pill, whose rows it would cover', async () => {
    const hidden = { includeHiddenElements: true };
    const r = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <GameTable
          gameState={STATE}
          viewerSeat={0}
          matchScore={{ scores: {}, target: 21 }}
          endMatchVote={{ voted: false, votes: 0, total: 4, onPress: noop }}
          onPlay={noop}
          onPass={noop}
          onQuit={noop}
          onExchangeGive={noop}
        />
      </SafeAreaProvider>,
    );
    expect(screen.getAllByTestId('notice-endMatchVote', hidden)).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('score-pill', hidden));
    expect(screen.queryAllByTestId('notice-endMatchVote', hidden)).toHaveLength(0);
    await r.unmount();
  });
});

describe('the Riprova key', () => {
  it('retries on a press, in the key radius', async () => {
    const retry = jest.fn();
    const r = await render(<RetryKey onPress={retry} label="Riprova" size={64} scale={1} />);
    expect(StyleSheet.flatten(screen.getByTestId('btn-retry-box').props.style).borderRadius).toBe(Radius.key);
    await fireEvent.press(screen.getByRole('button', { name: 'Riprova' }));
    expect(retry).toHaveBeenCalledTimes(1);
    await r.unmount();
  });
});
