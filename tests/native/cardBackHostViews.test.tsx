// tests/native/cardBackHostViews.test.tsx — a face-down card is a baked image, not a drawing
// (#1418): it builds fewer host views than the SVG back did.
import { describe, it, expect, jest } from "@jest/globals";
import { Platform, StyleSheet } from "react-native";
import { act, render } from "@testing-library/react-native";

import { CardView } from "@/components/CardView";
import { CARD_H, CARD_W } from "@/components/cardFaceModel";
import type { Card } from "@/lib/game/gameEngine";
import { CARD_BACK_IDS } from "@/lib/cosmetics";
import { AGAIN_AFTER_MS } from "@/lib/pictures";

const CARD = { id: "3_spades", rank: "3", suit: "spades" } as Card;
const SVG_BACK_HOST_VIEWS = Platform.select({ ios: 9, default: 10 });

type Node = { type: string; props?: Record<string, unknown>; children?: unknown };

const hosts = (node: unknown): Node[] => {
  if (Array.isArray(node)) return node.flatMap(hosts);
  if (!node || typeof node !== "object") return [];
  const n = node as Node;
  return [n, ...hosts(n.children)];
};

const imagesIn = (tree: unknown, testID: string): unknown[] => {
  const box = hosts(tree).find((n) => n.props?.testID === testID);
  return hosts(box?.children)
    .filter((n) => n.type === "Image")
    .map((n) => (n.props?.source as { testUri?: string } | undefined)?.testUri);
};

const artSizesIn = (tree: unknown, testID: string) => {
  const box = hosts(tree).find((n) => n.props?.testID === testID);
  return hosts(box?.children)
    .filter((n) => n.type === "Image")
    .map((n) => {
      const { width, height } = StyleSheet.flatten(n.props?.style as never) ?? {};
      return { width, height };
    });
};

describe("a card's baked art", () => {
  it("fills a face-down card's box rather than taking the asset's size", async () => {
    const view = await render(<CardView card={CARD} faceDown />);
    expect(artSizesIn(view.toJSON(), "card-box-back")).toEqual([{ width: "100%", height: "100%" }]);
    await view.unmount();
  });

  it("fills a face-up card's box rather than taking the asset's size", async () => {
    const view = await render(<CardView card={CARD} />);
    expect(artSizesIn(view.toJSON(), "card-box")).toEqual([{ width: CARD_W(1), height: CARD_H(1) }]);
    await view.unmount();
  });
});

describe("a face-down card", () => {
  it("builds fewer host views than the SVG back", async () => {
    const view = await render(<CardView card={CARD} faceDown />);
    const count = hosts(view.toJSON()).length;
    await view.unmount();
    expect(count).toBeLessThan(SVG_BACK_HOST_VIEWS);
  });

  it.each(CARD_BACK_IDS)("draws the %s back's own art", async (id) => {
    const view = await render(<CardView card={CARD} faceDown backId={id} />);
    expect(imagesIn(view.toJSON(), "card-box-back")).toEqual([expect.stringMatching(new RegExp(`back_${id}\\.webp$`))]);
    await view.unmount();
  });
});

describe("a face-up card", () => {
  const drawn = async (rank: string) => {
    const view = await render(<CardView card={{ ...CARD, id: `${rank}_spades`, rank } as Card} />);
    return {
      view,
      marks: () => view.queryAllByTestId("card-marks", { includeHiddenElements: true }).length,
      image: () => hosts(view.toJSON()).find((n) => n.type === "Image")!.props as { onLoad?: () => void; onError: () => void },
    };
  };

  it("shows its rank flat until its picture has come, then is that one picture alone, and from the start the next time", async () => {
    const { view, marks, image } = await drawn("3");
    expect(imagesIn(view.toJSON(), "card-box")).toEqual([expect.stringMatching(/faces\/3_of_spades\.webp$/)]);
    expect(marks()).toBe(1);
    await act(async () => image().onLoad!());
    expect(marks()).toBe(0);
    expect(imagesIn(view.toJSON(), "card-box")).toHaveLength(1);
    await view.unmount();
    const again = await drawn("3");
    expect(again.marks()).toBe(0);
    await again.view.unmount();
  });

  it("asks again for a picture that failed, its rank standing meanwhile", async () => {
    jest.useFakeTimers();
    const { view, marks, image } = await drawn("4");
    await act(async () => image().onError());
    await act(async () => jest.advanceTimersByTime(AGAIN_AFTER_MS[0]));
    expect(marks()).toBe(1);
    await act(async () => image().onLoad!());
    expect(marks()).toBe(0);
    await view.unmount();
    jest.useRealTimers();
  });
});
