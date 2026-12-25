// tests/native/rulesFaqVeil.test.tsx — a collapsed FAQ answer is withdrawn
// from assistive tech, and opening it brings it back.
import { beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { comboName } from '@/lib/comboName';
import { targetsFor, type CombinationType } from '@/lib/game/gameEngine';
import { setLocale, SUPPORTED_LOCALES, type TranslationKey } from '@/lib/i18n';
import { en as locale } from '@/locales/en';
import { catalogs } from '@/shared/i18n';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() } }));

import RulesScreen from '@/app/rules';
import { setWindow } from './harness/env';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

/** The questions are one of the screen's three views. */
const openQuestions = async (words: Record<'rules.viewQuestions', string> = locale) => fireEvent.press(screen.getByLabelText(words['rules.viewQuestions']));

const HIDDEN = { includeHiddenElements: true };

// Upright every answer is under its question; lying down only the one asked for is drawn.
beforeEach(() => setWindow({ width: 390, height: 844 }));

describe('the ways to play cards', () => {
  it('show the same cards on their keys as large beside them', async () => {
    await setWindow({ width: 844, height: 390, fontScale: 1 });
    const view = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <RulesScreen />
      </SafeAreaProvider>
    );
    await fireEvent.press(screen.getByLabelText(locale['rules.viewCombos']));
    type Node = ReturnType<typeof screen.getByRole>;
    const pictures = (node: Node): number => (/Image/.test(node.type) ? 1 : 0) + node.children.reduce((sum, child) => sum + (typeof child === 'string' ? 0 : pictures(child)), 0);
    // A card's stock is one, and its face's picture another.
    const onKey = (type: CombinationType) => pictures(screen.getByRole('radio', { name: comboName(type, (key) => locale[key]) }));
    expect((['bomb', 'royal_straight', 'pair'] as const).map(onKey)).toEqual([4 + 4, 5 + 3, 2]);
    await view.unmount();
  });
});

describe('the rules FAQ', () => {
  it('veils a collapsed answer and unveils it once opened', async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <RulesScreen />
      </SafeAreaProvider>
    );
    await openQuestions();
    expect(screen.getByTestId('faq-answer-0', HIDDEN).props.accessibilityElementsHidden).toBe(true);

    await fireEvent.press(screen.getByLabelText(locale['rules.faq.q1']));
    expect(screen.getByTestId('faq-answer-0', HIDDEN).props.accessibilityElementsHidden).toBe(false);
    expect(screen.getByTestId('faq-answer-1', HIDDEN).props.accessibilityElementsHidden).toBe(true);
    await view.unmount();
  });

  it("lists every ladder the engine plays, at every seat count, and no placeholder", async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <RulesScreen />
      </SafeAreaProvider>
    );
    await openQuestions();
    const answer = screen.getByText(new RegExp(locale['rules.faq.a8'].slice(0, 20)), HIDDEN).props.children as string;
    for (const length of ['match', 'short'] as const) {
      for (const seats of [2, 3, 4]) expect(answer).toContain(targetsFor(seats, length).join(' → '));
    }
    expect(answer).not.toContain('{{');
    await view.unmount();
  });

  it.each(SUPPORTED_LOCALES)('quotes each control by the label it wears, in %s', async (name) => {
    const words = catalogs[name];
    await act(async () => setLocale(name));
    const view = await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <RulesScreen />
      </SafeAreaProvider>
    );
    await openQuestions(words);
    const answer = (index: number) => within(screen.getByTestId(`faq-answer-${index}`, HIDDEN)).getByText(/./s, HIDDEN).props.children as string;
    const quoted: [number, TranslationKey[]][] = [
      [9, ['quickmatch.title', 'quickmatch.mode2Label', 'quickmatch.modeTrioLabel', 'quickmatch.mode4FreeLabel', 'quickmatch.mode2v2Label']],
      [16, ['result.nextRound', 'result.newMatch', 'result.home']],
      [17, ['bot.difficultyEasy', 'bot.difficultyNormal', 'bot.difficultyHard']],
    ];
    for (const [n, keys] of quoted) {
      for (const key of keys) expect(answer(n - 1)).toMatch(new RegExp(`(?<!\\p{L})${words[key]}(?!\\p{L})`, 'u'));
      expect(answer(n - 1)).not.toContain('{{');
    }
    await view.unmount();
    await act(async () => setLocale('en'));
  });
});
