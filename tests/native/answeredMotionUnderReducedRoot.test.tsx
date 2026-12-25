import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { ReduceMotion, ReducedMotionConfig } from "react-native-reanimated";
import { getAnimatedStyle } from "./harness/animatedStyle";
import { setMotionPreference } from "@/lib/accessibility";
import { FloatingReactions } from "@/components/ReactionLayer";
import { clearReactions, PHRASE_TTL_MS, pushReaction } from "@/lib/reactions";
import { tableLayout } from "@/components/tableLayout";
import { ExchangeSlab } from "@/components/table/ExchangeSlab";
import { figureOf } from "@/components/parts/figureModel";
import { Motion } from "@/lib/theme";

const TABLE = { layout: tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } }), stage: "play", watching: false } as const;
const NOBODY: ReadonlySet<string> = new Set();
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const underReducedRoot = (children: React.ReactNode) => (
  <>
    <ReducedMotionConfig mode={ReduceMotion.Always} />
    {children}
  </>
);

beforeEach(() => {
  jest.useFakeTimers();
  setMotionPreference("on");
});
afterEach(() => {
  jest.useRealTimers();
  setMotionPreference("system");
});

describe("under the app's reduced motion, an animation that answers it plays its reduced form", () => {

  it("a table reaction shows, then fades, rather than its sequence skipping to the fade's end", async () => {
    const view = await render(underReducedRoot(<FloatingReactions viewerSeat={0} playerCount={4} blocked={NOBODY} {...TABLE} />));
    await act(async () => pushReaction({ emoji: "🔥", username: "Ana", fromSeat: 2, userId: "u2" }));
    await advance(100);
    expect((getAnimatedStyle(screen.getByTestId("reaction-from-2")) as { opacity: number }).opacity).toBeGreaterThan(0.5);
    await act(async () => clearReactions());
    await view.unmount();
  });

  it("a phrase stays readable to its fade, standing still", async () => {
    const view = await render(underReducedRoot(<FloatingReactions viewerSeat={0} playerCount={4} blocked={NOBODY} {...TABLE} />));
    await act(async () => pushReaction({ phrase: "goodGame", username: "Ana", fromSeat: 2, userId: "u2" }));
    const drawn = () => getAnimatedStyle(screen.getByTestId("phrase-from-2", { includeHiddenElements: true }).parent!) as { opacity: number; transform: object[] };
    for (const step of [200, PHRASE_TTL_MS / 2, PHRASE_TTL_MS / 2 - 500]) {
      await advance(step);
      expect(drawn().opacity).toBe(1);
      expect(drawn().transform).toEqual([{ translateY: 0 }]);
    }
    await act(async () => clearReactions());
    await view.unmount();
  });

  it("the ask to give a card dims twice when a wrong card is tapped", async () => {
    const ask = (pulse: number) => underReducedRoot(
        <ExchangeSlab says={{ kind: "ask", who: { seat: 1, place: 2 }, asks: true, sentence: "Give a card", note: null }} figures={["Ana", "Bea"].map((name) => ({ name, look: figureOf(name) }))} places={TABLE.layout.exchangeSlab} ask scale={1} pulse={pulse} veiled={false} />
      );
    const view = await render(ask(0));
    await view.rerender(ask(1));
    const seen: number[] = [];
    for (let ms = 0; ms < 5 * Motion.duration.tap; ms += 16) {
      await advance(16);
      seen.push((getAnimatedStyle(screen.getByTestId("exchange-prompt-pulse", { includeHiddenElements: true })) as { opacity: number }).opacity);
    }
    const dips = seen.filter((o, i) => o < 0.9 && o <= (seen[i - 1] ?? 1) && o < (seen[i + 1] ?? 1));
    expect(dips).toHaveLength(2);
    expect(seen.at(-1)).toBe(1);
    await view.unmount();
  });
});
