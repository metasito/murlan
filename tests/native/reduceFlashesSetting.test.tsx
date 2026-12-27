import { test, expect, afterEach, jest } from "@jest/globals";
import React from "react";
import { Text, Pressable } from "react-native";
import { render, act, fireEvent, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { SettingsProvider, useSettings } from "@/context/SettingsContext";
import { setMotionPreference, setReduceFlashes, useReduceFlashes } from "@/lib/accessibility";

function Probe() {
  const { reduceFlashes, setReduceFlashes: choose } = useSettings();
  const live = useReduceFlashes();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="toggle" onPress={() => choose(!reduceFlashes)}>
      <Text>{`setting:${reduceFlashes} live:${live}`}</Text>
    </Pressable>
  );
}

async function mountWithStored(raw: string | null) {
  jest.spyOn(AsyncStorage, "getItem").mockResolvedValue(raw);
  const setItem = jest.spyOn(AsyncStorage, "setItem").mockResolvedValue(undefined);
  const r = await render(<SettingsProvider><Probe /></SettingsProvider>);
  await act(async () => {});
  return { r, setItem };
}

afterEach(async () => {
  jest.restoreAllMocks();
  await act(async () => {
    setReduceFlashes(false);
    setMotionPreference("system");
  });
});

test("reduce flashes defaults to off, apart from full animation", async () => {
  await act(async () => setMotionPreference("off"));
  const { r } = await mountWithStored(JSON.stringify({ hapticsEnabled: false }));
  expect(r.getByText("setting:false live:false")).toBeTruthy();
  await r.unmount();
});

test("a stored reduceFlashes:true holds flashes back while animation stays full", async () => {
  await act(async () => setMotionPreference("off"));
  const { r } = await mountWithStored(JSON.stringify({ reduceFlashes: true, motion: "off" }));
  expect(r.getByText("setting:true live:true")).toBeTruthy();
  await r.unmount();
});

test("a stored value that is not a boolean is ignored, not coerced", async () => {
  await act(async () => setMotionPreference("off"));
  const { r } = await mountWithStored(JSON.stringify({ reduceFlashes: "true", motion: "off" }));
  expect(r.getByText("setting:false live:false")).toBeTruthy();
  await r.unmount();
});

test("reduced motion alone still holds flashes back", async () => {
  await act(async () => setMotionPreference("on"));
  const { r } = await mountWithStored(JSON.stringify({ motion: "on" }));
  expect(r.getByText("setting:false live:true")).toBeTruthy();
  await r.unmount();
});

test("switching it on persists and reaches the live flag", async () => {
  await act(async () => setMotionPreference("off"));
  const { r, setItem } = await mountWithStored(JSON.stringify({ motion: "off" }));
  await fireEvent.press(r.getByLabelText("toggle"));
  expect(r.getByText("setting:true live:true")).toBeTruthy();
  await waitFor(() => {
    const last = setItem.mock.calls.at(-1);
    expect(JSON.parse(last![1] as string).settings.reduceFlashes).toBe(true);
  });
  await r.unmount();
});
