// tests/native/yourTurnWaits.test.tsx — "your turn" gives a grand play's word its place for as long as that is said, and no longer.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { makeMutable } from "react-native-reanimated";
import type { CountdownClock } from "@/components/table/countdown";
import { NO_LANDING } from "@/components/table/useFlightClock";
import { YourTurn } from "@/components/table/yourTurn";
import { Motion } from "@/lib/theme";
import { getAnimatedStyle } from "./harness/animatedStyle";

const CLOCK = { key: "t", seconds: 30, counting: false, elapsedMs: () => 0 } as unknown as CountdownClock;

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

/** How long the words take to show, `landed` ms after the play `key` came down. */
async function shownAfter(landed: number, key: string): Promise<number> {
  const landing = makeMutable({ ...NO_LANDING, key, at: performance.now() - landed });
  const r = await render(
    <YourTurn at={{ y: 0, h: 40 } as never} scale={1} turn="1" stuck={false} taken={false} after="royal" landing={landing} clock={CLOCK} timed={false} touched={{ current: null }} chosen={null} refused={false} />
  );
  const words = () => screen.getByTestId("your-turn", { includeHiddenElements: true }).children[0] as never;
  let ms = 0;
  while ((getAnimatedStyle(words()) as { opacity: number }).opacity === 0 && ms < 3000) {
    await act(async () => void jest.advanceTimersByTime(16));
    ms += 16;
  }
  await r.unmount();
  return ms;
}

it("waits out the word of the play that has just landed, or is still to land", async () => {
  expect(await shownAfter(0, "royal")).toBeGreaterThanOrEqual(Motion.landing.word.end);
  expect(await shownAfter(5000, "the play before")).toBeGreaterThanOrEqual(Motion.landing.word.end);
});

it("waits only for what is left of it, and not at all once it has gone", async () => {
  const left = await shownAfter(Motion.landing.word.end - 400, "royal");
  expect(left).toBeGreaterThanOrEqual(400);
  expect(left).toBeLessThan(500);
  expect(await shownAfter(5000, "royal")).toBeLessThan(100);
});
