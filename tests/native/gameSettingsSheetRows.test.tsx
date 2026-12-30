// tests/native/gameSettingsSheetRows.test.tsx — the sheet is a subset of the
// settings menu, and neither the row set nor the volume wiring is reachable from
// the Playwright spec: vibration is native-only, and a browser cannot read the
// glyph an icon name resolves to.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import glyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json';

import { GameSettingsSheet } from '@/components/table/settingsSheet';
import { useGameTable } from '@/context/GameContext';
import { useSettings, useTableChoices } from '@/context/SettingsContext';
import { registerForPush } from '@/lib/device/pushRegistration';
import { buildCombination, type Card } from '@/lib/game/gameEngine';
import { LOCALE_LABELS, setLocale } from '@/lib/i18n';
import { en as locale } from '@/locales/en';
import { it as italian } from '@/locales/it';
import { aThreePlayed, state } from '../support/game';
import { offlineSave, renderAppHook } from './harness/renderApp';
import { TableProviders } from './harness/tableProviders';
import GameScreen from '@/app/game';

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() } }));
jest.mock('@/lib/device/pushRegistration', () => ({ registerForPush: jest.fn(async () => {}), forgetPushRegistration: jest.fn() }));

const METRICS = {
  frame: { x: 0, y: 0, width: 568, height: 320 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let settings: ReturnType<typeof useSettings>;

function Probe() {
  settings = useSettings();
  return null;
}

let tableRenders = 0;
let choices: ReturnType<typeof useTableChoices>;

function TableProbe() {
  tableRenders++;
  choices = useTableChoices();
  return null;
}

async function mount() {
  return render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <TableProviders>
        <Probe />
        <TableProbe />
        <GameSettingsSheet
          rail={40}
          topPad={0}
          bottomPad={0}
          room={500}
          scale={1}
          onClose={() => {}}
          onExit={() => {}}
        />
      </TableProviders>
    </SafeAreaProvider>
  );
}

// An icon is a composite, so the tree carries no `name` to read back. What it
// does carry is the codepoint, in the private use area no other text reaches —
// and the codepoint is the thing that has to be in the built subset (#415).
const charsFor = (names: (keyof typeof glyphMap)[]) =>
  names.map((n) => String.fromCodePoint(glyphMap[n]));

function glyphsOf(view: Awaited<ReturnType<typeof mount>>): string[] {
  const out: string[] = [];
  view.root?.queryAll((node) => {
    for (const child of node.children) {
      if (typeof child === 'string' && [...child].length === 1 && child.codePointAt(0)! >= 0xe000) {
        out.push(child);
      }
    }
    return false;
  });
  return out;
}

const ROWS = [
  locale['settings.sounds'],
  locale['settings.music'],
  locale['settings.haptics'],
  locale['gameSettingsSheet.playOnLeft'],
  locale['gameSettingsSheet.focusMode'],
];

describe('in-game settings sheet rows', () => {
  it('keeps the left-hand swap and focus mode with the stored settings, for the next table', async () => {
    const view = await mount();
    for (const row of ['gameSettingsSheet.playOnLeft', 'gameSettingsSheet.focusMode'] as const) {
      await act(async () => fireEvent.press(screen.getByTestId(`settings-row-${locale[row]}`)));
    }
    expect([settings.playOnLeft, settings.focusMode]).toEqual([true, true]);
    await view.unmount();

    const next = await mount();
    await act(async () => {});
    expect([settings.playOnLeft, settings.focusMode]).toEqual([true, true]);
    await next.unmount();
  });

  it("re-renders the table for its own two choices, and not for a volume step", async () => {
    const view = await mount();
    await act(async () => {});
    const before = tableRenders;
    await act(async () => settings.setSoundVolume(0.3));
    await act(async () => settings.setMusicVolume(0.3));
    expect(tableRenders).toBe(before);

    await act(async () => settings.setPlayOnLeft(!settings.playOnLeft));
    expect(choices.playOnLeft).toBe(settings.playOnLeft);
    expect(tableRenders).toBeGreaterThan(before);
    await act(async () => settings.setPlayOnLeft(true));
    await view.unmount();

    const bare = await render(<TableProbe />);
    expect(choices.playOnLeft).toBe(false);
    await bare.unmount();
  });

  it('carries the settings menu rows, in the menu order', async () => {
    const view = await mount();
    const ids = screen
      .getAllByTestId(/^settings-row-/, { exact: false })
      .map((r) => String(r.props.testID).replace('settings-row-', ''));
    expect(ids).toEqual(ROWS);
    await view.unmount();
  });

  // The glyph is the only part of the row that says "muted" without words.
  it('flips the sound glyph when the volume reaches zero', async () => {
    const view = await mount();
    expect(glyphsOf(view)).toEqual(
      charsFor([
        'log-out-outline',
        'volume-high-outline',
        'musical-notes-outline',
        ...(['phone-portrait-outline', 'hand-left-outline', 'eye-outline'] as const).flatMap((icon) => [icon, 'close-outline', 'checkmark-outline'] as const),
      ])
    );

    await act(async () => settings.setSoundVolume(0));
    expect(glyphsOf(view)).toContain(charsFor(['volume-mute-outline'])[0]);
    await view.unmount();
  });

  // The sheet and the menu hold one value each for sound and music: a level
  // set in either is the level the other shows and moves.
  for (const [row, spoken, read, write] of [
    ['settings.sounds', 'settings.volumeA11yLabel', () => settings.soundVolume, (v: number) => settings.setSoundVolume(v)],
    ['settings.music', 'settings.musicVolumeA11yLabel', () => settings.musicVolume, (v: number) => settings.setMusicVolume(v)],
  ] as const) {
    it(`sets the menu's own ${locale[row]} volume`, async () => {
      const view = await mount();
      await act(async () => write(0.4));
      const slider = screen.getByLabelText(locale[spoken]);
      expect(slider.props.accessibilityValue?.now).toBe(40);

      await act(async () => {
        fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
      });
      expect(read()).toBeCloseTo(0.45, 5);
      await view.unmount();
    });
  }

  it('changes the language of the table behind it, with the turn as it stood and no question from the system', async () => {
    const c = (rank: Card['rank']): Card => ({ id: `${rank}_spades`, rank, suit: 'spades', isJoker: false });
    const following = state({
      players: [
        { id: 'player_0', name: 'Ana', hand: [c('6'), c('7')], type: 'human' },
        { id: 'player_1', name: 'Luan', hand: [c('8'), c('9')], type: 'bot' },
      ],
      currentTurnIndex: 0,
      lastPlayedCombination: buildCombination([c('5')]),
      lastPlayedBy: 1,
      passCount: 0,
      gameMode: 'free_for_all',
      roundOver: false,
      finishingOrder: [],
      openingCard: null,
      playedRanks: aThreePlayed(),
      lastMove: { seq: 1, kind: 'play', seat: 1 },
    });
    const hidden = { includeHiddenElements: true };
    const view = await renderAppHook(useGameTable, {
      offline: offlineSave(following),
      wrap: (probe) => (
        <SafeAreaProvider initialMetrics={METRICS}>
          {probe}
          <GameScreen />
        </SafeAreaProvider>
      ),
    });
    await act(async () => fireEvent.press(screen.getByLabelText(locale['gameTable.settingsA11yLabel'], hidden)));
    expect(screen.getAllByText(locale['gameTable.passLabel'], hidden).length).toBeGreaterThan(0);
    const before = view.result.current.gameState;

    await act(async () => fireEvent.press(screen.getByLabelText(LOCALE_LABELS.it)));
    expect(screen.getAllByText(italian['gameTable.passLabel'], hidden).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(locale['gameTable.passLabel'], hidden)).toEqual([]);
    expect(screen.getByTestId(`settings-row-${italian['gameSettingsSheet.focusMode']}`)).toBeTruthy();
    expect(view.result.current.gameState).toBe(before);
    expect(jest.mocked(registerForPush).mock.calls).toEqual([[{ ask: false }]]);

    await act(async () => setLocale('en'));
    await view.unmount();
  });

  it('exposes one accessible node per row', async () => {
    const view = await mount();
    for (const label of ROWS) {
      expect(screen.queryAllByText(label)).toEqual([]);
    }
    expect(screen.getAllByRole('adjustable')).toHaveLength(2);
    expect(screen.getAllByRole('switch')).toHaveLength(ROWS.length - 2);
    await view.unmount();
  });
});
