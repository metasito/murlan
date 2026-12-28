// tests/native/settingsEnvelope.test.tsx — the stored settings document as
// the provider meets it: a newer build's envelope kept, unknown fields
// carried through writes, a corrupt primary falling back to the backup.
import { test, expect, beforeEach } from "@jest/globals";
import React from "react";
import { Pressable, Text } from "react-native";
import { render, act, fireEvent, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { readStoredSettings } from "@/lib/storedSettings";
import { SETTINGS_BACKUP_KEY, SETTINGS_KEY } from "@/lib/storageKeys";
import { SETTINGS_VERSION, encodeStoredSettings } from "@/lib/settingsEnvelope";

function Probe() {
  const { playOnLeft, setPlayOnLeft } = useSettings();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="toggle"
      onPress={() => setPlayOnLeft(!playOnLeft)}
    >
      <Text>{`playOnLeft: ${playOnLeft}`}</Text>
    </Pressable>
  );
}

const mount = () => render(<SettingsProvider><Probe /></SettingsProvider>);
const storedPrimary = async () => AsyncStorage.getItem(SETTINGS_KEY);

beforeEach(() => AsyncStorage.clear());

test("a newer build's settings are kept untouched, defaults in memory", async () => {
  const newer = JSON.stringify({
    version: SETTINGS_VERSION + 1,
    settings: { playOnLeft: true },
  });
  await AsyncStorage.setItem(SETTINGS_KEY, newer);

  const view = await mount();
  await act(async () => {});
  expect(view.getByText("playOnLeft: false")).toBeTruthy();

  await act(async () => {
    fireEvent.press(view.getByRole("button", { name: "toggle" }));
  });
  await act(async () => {});
  expect(await storedPrimary()).toBe(newer);
  await view.unmount();
});

test("fields this build does not know survive its writes; legacy keys do not", async () => {
  await AsyncStorage.setItem(
    SETTINGS_KEY,
    encodeStoredSettings({ playOnLeft: true, futureField: "keep me", tableFelt: "notte" })
  );

  const view = await mount();
  await waitFor(() => expect(view.getByText("playOnLeft: true")).toBeTruthy());
  await act(async () => {
    fireEvent.press(view.getByRole("button", { name: "toggle" }));
  });

  await waitFor(async () => {
    const written = JSON.parse((await storedPrimary()) ?? "{}");
    expect(written.version).toBe(SETTINGS_VERSION);
    expect(written.settings.playOnLeft).toBe(false);
    expect(written.settings.futureField).toBe("keep me");
    expect(written.settings.tableFelt).toBeUndefined();
  });
  await view.unmount();
});

test("a corrupt primary falls back to the backup; corrupt in both is defaults", async () => {
  await AsyncStorage.setItem(SETTINGS_KEY, "{torn write");
  await AsyncStorage.setItem(SETTINGS_BACKUP_KEY, encodeStoredSettings({ playOnLeft: true }));

  const view = await mount();
  await waitFor(() => expect(view.getByText("playOnLeft: true")).toBeTruthy());
  await view.unmount();

  await AsyncStorage.setItem(SETTINGS_KEY, "{torn write");
  await AsyncStorage.setItem(SETTINGS_BACKUP_KEY, "also torn");
  const again = await mount();
  await act(async () => {});
  expect(again.getByText("playOnLeft: false")).toBeTruthy();
  await again.unmount();
});

test("who reads the settings before the provider falls back to the backup too, and never past a newer build's", async () => {
  await AsyncStorage.setItem(SETTINGS_BACKUP_KEY, encodeStoredSettings({ motion: "reduce" }));
  await AsyncStorage.setItem(SETTINGS_KEY, "{torn write");
  expect(await readStoredSettings()).toEqual({ motion: "reduce" });
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ version: SETTINGS_VERSION + 1, settings: {} }));
  expect(await readStoredSettings()).toBeNull();
});
