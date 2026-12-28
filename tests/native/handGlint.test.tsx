// The light over the hand at the viewer's turn: it waits for their lamp, and a hand reaching for a card puts it out.
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, renderHook } from "@testing-library/react-native";
import { makeMutable } from "react-native-reanimated";
import { useHandGlint } from "@/components/table/handGlint";
import type { Lamps } from "@/components/table/lamps";
import { Motion } from "@/lib/tokens";

const PAST = 1;
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

describe("the light over the hand", () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());

  const onTurn = async () => {
    const bottom = makeMutable(0);
    const lamps = { bottom, pass: makeMutable(null) } as unknown as Lamps;
    const { result, rerender } = await renderHook(({ on }: { on: boolean }) => useHandGlint(on, 11, lamps), { initialProps: { on: false } });
    await rerender({ on: true });
    return { bottom, glint: () => result.current };
  };

  it("comes a beat after the viewer's lamp, and only then", async () => {
    const { bottom, glint } = await onTurn();
    await pass(400);
    expect(glint().at.get()).toBe(PAST);
    await act(async () => bottom.set(0.5));
    await pass(Motion.handGlint.after / 2);
    expect(glint().at.get()).toBeLessThan(0);
    await pass(600);
    expect(glint().at.get()).toBeGreaterThan(0);
    expect(glint().at.get()).toBeLessThan(PAST);
    await pass(1500);
    expect(glint().at.get()).toBe(PAST);
  });

  it("is out at once when a card is touched, and does not come back in that turn", async () => {
    const { bottom, glint } = await onTurn();
    await act(async () => bottom.set(0.5));
    await pass(500);
    await act(async () => glint().out());
    expect(glint().at.get()).toBe(PAST);
    await pass(300);
    expect(glint().at.get()).toBe(PAST);
  });
});
