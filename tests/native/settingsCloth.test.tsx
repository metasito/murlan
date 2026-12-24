// tests/native/settingsCloth.test.tsx — the cloth a player had chosen before a table's colour followed its mode.
import { describe, it, expect, beforeEach } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { SettingsProvider, useSettings } from '@/context/SettingsContext';
import { SETTINGS_KEY } from '@/lib/storageKeys';

function Probe() {
  const { cloth, playOnLeft } = useSettings();
  return playOnLeft ? <Text>{`cloth: ${cloth}`}</Text> : null;
}

/** The cloth in force once `stored` has been read, which `playOnLeft` tells. */
async function clothFrom(stored: Record<string, unknown>) {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ playOnLeft: true, ...stored }));
  const view = await render(<SettingsProvider><Probe /></SettingsProvider>);
  await waitFor(() => expect(screen.getByText(/^cloth: /)).toBeTruthy());
  const cloth = String(screen.getByText(/^cloth: /).props.children);
  await view.unmount();
  return cloth;
}

describe("a table's colour, read from storage", () => {
  beforeEach(() => AsyncStorage.clear());

  it('keeps one picked in an older build', async () => {
    expect(await clothFrom({ tableFelt: 'notte' })).toBe('cloth: notte');
  });

  it("follows the mode where the older build held its default, which nobody need have picked, or no cloth at all", async () => {
    expect(await clothFrom({ tableFelt: 'verde' })).toBe('cloth: null');
    expect(await clothFrom({ tableFelt: 'nothing' })).toBe('cloth: null');
    expect(await clothFrom({})).toBe('cloth: null');
  });

  it('takes what was chosen since over what an older build left', async () => {
    expect(await clothFrom({ tableFelt: 'notte', cloth: 'verde' })).toBe('cloth: verde');
    expect(await clothFrom({ tableFelt: 'notte', cloth: null })).toBe('cloth: null');
  });
});
