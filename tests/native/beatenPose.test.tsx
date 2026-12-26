// tests/native/beatenPose.test.tsx — a play is pushed aside by the play that lands over it, and by nothing else.
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { makeMutable } from "react-native-reanimated";
import { getAnimatedStyle } from "./harness/animatedStyle";
import { NO_LANDING } from "@/components/table/useFlightClock";
import { card, fireLanding, flightOf, pileOf } from "./helpers/landing";
import { setMotionPreference } from "@/lib/accessibility";
import type { ImpactTier } from "@/components/impact";
import { Motion } from "@/lib/theme";

const HIDDEN = { includeHiddenElements: true };
const FROM = { x: -180, y: 160, rot: 24, scale: 1.2 };
const play = (key: string, rank: "3" | "4" | "5") => flightOf(key, [card(`${key}1`, rank, "clubs"), card(`${key}2`, rank, "hearts")], [FROM, FROM]);
const [A, B, C] = [play("a", "3"), play("b", "4"), play("c", "5")];
const STRAIGHT = { x: 0, turn: 0, opacity: 1 };

function poseOf(id: string) {
  const s = getAnimatedStyle(screen.getByTestId(id, HIDDEN)) as { opacity?: number; transform?: Record<string, number | string>[] };
  const of = (k: string) => s.transform?.find((t) => k in t)?.[k];
  return { x: Number(of("translateX") ?? 0) + 0, turn: parseFloat(String(of("rotate") ?? 0)) + 0, opacity: s.opacity ?? 1 };
}

const step = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

async function overAPlay() {
  const signal = makeMutable(NO_LANDING);
  const view = await render(pileOf({ plays: [A], signal }));
  await view.rerender(pileOf({ plays: [A, B], signal }));
  await step(16);
  const land = (key: string, tier: ImpactTier = "pair") => act(async () => fireLanding(signal, { cards: 2, tier, key }));
  return { view, signal, land };
}

describe("the beaten pose", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setMotionPreference("off");
  });
  afterEach(async () => {
    jest.useRealTimers();
    await act(async () => setMotionPreference("system"));
  });

  it("is taken from the contact of the play over it, over the beaten step, and not from its own landing", async () => {
    const { view, land } = await overAPlay();
    await land(A.key);
    await step(Motion.beaten);
    expect(poseOf("pile-prev-layer")).toEqual(STRAIGHT);

    await land(B.key);
    await step(Motion.beaten / 2);
    const halfway = poseOf("pile-prev-layer");
    await step(Motion.beaten);
    const at = poseOf("pile-prev-layer");
    expect(halfway.x).toBeLessThan(0);
    expect(at.x).toBeLessThan(halfway.x);
    expect(at.turn).toBeLessThan(0);
    await view.unmount();
  });

  it("is knocked farther by a bomb, and comes most of the way back", async () => {
    const plain = await overAPlay();
    await plain.land(B.key);
    await step(3 * Motion.beaten);
    const beaten = poseOf("pile-prev-layer");
    await plain.view.unmount();

    const { view, land } = await overAPlay();
    await land(B.key, "bomb");
    await step(Motion.beaten);
    const struck = poseOf("pile-prev-layer");
    await step(2 * Motion.beaten);
    const rest = poseOf("pile-prev-layer");
    expect(struck.x).toBeLessThan(rest.x);
    expect(rest.x).toBeLessThan(beaten.x);
    await view.unmount();
  });

  it("goes out of sight as a second play covers it", async () => {
    const { view, signal, land } = await overAPlay();
    await land(B.key);
    await step(Motion.beaten);
    await view.rerender(pileOf({ plays: [A, B, C], signal }));
    await step(16);
    expect(poseOf("pile-buried-layer").opacity).toBe(1);
    await land(C.key);
    await step(2 * Motion.beaten);
    expect(poseOf("pile-buried-layer").opacity).toBe(0);
    expect(poseOf("pile-prev-layer").x).toBeLessThan(0);
    await view.unmount();
  });

  it("is taken at once under reduced motion, with no knock", async () => {
    setMotionPreference("on");
    const signal = makeMutable(NO_LANDING);
    const view = await render(pileOf({ plays: [A], signal }));
    const over = flightOf("b", B.combo.cards, [FROM, FROM], true);
    await view.rerender(pileOf({ plays: [A, over], flights: [{ ...over, force: "bomb", landing: { ...over.landing, tier: "bomb" } }], signal }));
    await step(48);
    const at = poseOf("pile-prev-layer");
    await step(3 * Motion.beaten);
    expect(at.x).toBeLessThan(0);
    expect(poseOf("pile-prev-layer")).toEqual(at);
    await view.unmount();
  });
});
