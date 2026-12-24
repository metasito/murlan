// tests/native/cardArtWarm.test.tsx — the face, back and stock bitmaps are fetched
// once, from the table's own mount, rather than on each card's first render
// (#838). `warmCardArt` is exported from CardView.tsx because it is the only
// module that knows the keys — this pins that the warm-up actually reaches all
// of them, without keeping a second list of filenames here.
import { afterEach, describe, it, expect, jest } from "@jest/globals";
import React from "react";
import { Platform } from "react-native";
import { render } from "@testing-library/react-native";

import { HeldCardArt } from "@/components/CardView";
import { CARD_BACK_IDS } from "@/lib/cosmetics";

/** The courts and the aces, and the four-colour deck's own clubs and diamonds. */
const FACES = 16;
const FOUR_COLOUR_FACES = 8;
const JOKERS = 2;
/** Drawn flat, and as the viewer holds it: in the middle, further out and at the end. */
const STOCK = 4;

describe("warmCardArt", () => {
  it("fetches every face picture of both decks, every back and the stock, once per session", () => {
    const loadAsync = jest.fn((_modules: unknown[]) => Promise.resolve([]));
    let warm!: () => void;
    jest.isolateModules(() => {
      jest.doMock("expo-asset", () => ({ Asset: { loadAsync } }));
      ({ warmCardArt: warm } = require("@/components/CardView"));
    });

    warm();
    warm();

    expect(loadAsync).toHaveBeenCalledTimes(1);
    const [modules] = loadAsync.mock.calls[0];
    expect(new Set(modules).size).toBe(FACES + FOUR_COLOUR_FACES + JOKERS + CARD_BACK_IDS.length + STOCK);
  });

  it("swallows a rejected load instead of throwing into the table", async () => {
    const loadAsync = jest.fn(() => Promise.reject(new Error("offline")));
    let warm!: () => void;
    jest.isolateModules(() => {
      jest.doMock("expo-asset", () => ({ Asset: { loadAsync } }));
      ({ warmCardArt: warm } = require("@/components/CardView"));
    });

    expect(() => warm()).not.toThrow();
    // Let the rejection settle so it does not surface as an unhandled one.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

describe("HeldCardArt", () => {
  const { OS } = Platform;
  afterEach(() => {
    Platform.OS = OS;
  });

  it("holds every face's picture on Android, each at a size, and nothing elsewhere", async () => {
    Platform.OS = "android";
    const held = await render(<HeldCardArt />);
    const pictures = held.getAllByTestId("held-art", { includeHiddenElements: true });
    expect(new Set(pictures.map(({ props }) => JSON.stringify(props.source))).size).toBe(FACES + JOKERS + 1);
    for (const { props } of pictures) expect(props.style).toMatchObject({ width: 1, height: 1 });
    Platform.OS = "ios";
    expect((await render(<HeldCardArt />)).toJSON()).toBeNull();
  });
});
