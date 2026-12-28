// tests/native/cardArtWarm.test.tsx — the face, back and stock bitmaps are fetched
// once, from the table's own mount, rather than on each card's first render
// (#838). `warmCardArt` is exported from CardView.tsx because it is the only
// module that knows the keys — this pins that the warm-up actually reaches all
// of them, without keeping a second list of filenames here.
import { afterEach, describe, it, expect, jest } from "@jest/globals";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { Platform } from "react-native";
import { render } from "@testing-library/react-native";

import { HeldCardArt } from "@/components/CardView";
import { CARD_BACK_IDS } from "@/lib/cosmetics";

/** The courts, the aces and the jokers, and what a four-colour deck has of its own among them: its clubs and diamonds. */
const FACES = 18;
const FOUR_COLOUR_FACES = 8;
/** Drawn flat, and as the viewer holds it: in the middle, further out and at the end. */
const STOCK = 4;

describe("warmCardArt", () => {
  it("fetches the pictures of the deck in play, every back and the stock, and the other deck's own once it is turned to", () => {
    const loadAsync = jest.fn((_modules: unknown[]) => Promise.resolve([]));
    let warm!: (fourColour: boolean) => void;
    jest.isolateModules(() => {
      jest.doMock("expo-asset", () => ({ Asset: { loadAsync } }));
      ({ warmCardArt: warm } = require("@/components/CardView"));
    });

    warm(false);
    warm(false);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    warm(true);
    warm(true);
    expect(loadAsync).toHaveBeenCalledTimes(2);

    const [two, four] = loadAsync.mock.calls.map(([modules]) => new Set(modules));
    const plain = CARD_BACK_IDS.length + STOCK;
    expect(two.size).toBe(FACES + plain);
    expect(four.size).toBe(FACES + plain);
    expect(new Set([...two, ...four]).size).toBe(FACES + FOUR_COLOUR_FACES + plain);
    // Every card thrown is drawn on it: last in line, the first of them flew without its paper.
    expect([...two][0]).toBe(require("@/assets/images/cards/stock.webp"));
  });

  it("has no picture on disk that no card draws", () => {
    const files = readdirSync(join(__dirname, "../../assets/images/cards/faces"));
    expect(files).toHaveLength(FACES + FOUR_COLOUR_FACES);
  });

  it("swallows a rejected load instead of throwing into the table", async () => {
    const loadAsync = jest.fn(() => Promise.reject(new Error("offline")));
    let warm!: (fourColour: boolean) => void;
    jest.isolateModules(() => {
      jest.doMock("expo-asset", () => ({ Asset: { loadAsync } }));
      ({ warmCardArt: warm } = require("@/components/CardView"));
    });

    expect(() => warm(false)).not.toThrow();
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
    const held = await render(<HeldCardArt scale={1} />);
    const pictures = held.getAllByTestId("held-art", { includeHiddenElements: true });
    expect(new Set(pictures.map(({ props }) => JSON.stringify(props.source))).size).toBe(FACES + 1);
    for (const { props } of pictures) expect(props.style).toMatchObject({ width: 1, height: 1 });
    Platform.OS = "ios";
    expect((await render(<HeldCardArt scale={1} />)).toJSON()).toBeNull();
  });

  it("holds the large stock where the table draws its cards from that", async () => {
    Platform.OS = "android";
    const stock = async (scale: number) => (await render(<HeldCardArt scale={scale} />)).getAllByTestId("held-art", { includeHiddenElements: true }).at(-1)!.props.source;
    const large = await stock(8);
    expect(large).not.toEqual(await stock(1));
    expect(JSON.stringify(large)).toMatch(/large/);
  });
});
