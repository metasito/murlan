// tests/native/pageFlightGivenUp.test.tsx — a way in turned round, and a page's waiting that goes before the camera has reached it. What takes its
// place either flies on from there or, as the tutorial's table, is no page at all: then the screen under it must be
// found at rest, or home is empty once the player is back on it.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { useEffect, useState } from "react";
import { act, render } from "@testing-library/react-native";
import { useSharedValue } from "react-native-reanimated";
import { CAMERA_MS, PAGE_MS, type Bound, type Flight } from "@/components/parts/camera";
import { flownOut, usePageFlight, useStandsUnderPages } from "@/components/pageFlight";

let home: Flight;
function Home() {
  const clock = useSharedValue(0);
  const heading = useSharedValue<1 | -1>(1);
  const to = useSharedValue<Bound>("room");
  const [flight] = useState<Flight>(() => ({ clock, heading, to }));
  useEffect(() => void (home = flight), [flight]);
  useStandsUnderPages("offline", flight);
  return null;
}
function Page() {
  usePageFlight(undefined, false);
  return null;
}
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
/** Home, with the camera on its way to a page's waiting. Each wait on its own: an animation set in one begins in the next. */
const underWay = async () => {
  const at = await render(<><Home /></>);
  await at.rerender(<><Home /><Page key="waiting" /></>);
  await pass(CAMERA_MS.drawn);
  await pass(PAGE_MS.in / 4);
  await pass(PAGE_MS.in / 4);
  expect(home.clock.get()).toBeGreaterThan(0);
  return at;
};

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it("puts home back at rest when no page takes over", async () => {
  const at = await underWay();
  await at.rerender(<><Home /></>);
  await pass(CAMERA_MS.in * 2);
  expect(home.clock.get()).toBe(0);
});

it("lets the page itself fly on from where its waiting was", async () => {
  const at = await underWay();
  await at.rerender(<><Home /><Page key="page" /></>);
  const passed = home.clock.get();
  await pass(CAMERA_MS.drawn);
  await pass(CAMERA_MS.drawn);
  expect(home.clock.get()).toBeGreaterThan(passed);
  await pass(CAMERA_MS.in * 2);
  expect(home.clock.get()).toBe(0);
});

it("leaves once however often Back is pressed on the way out", async () => {
  const gone = jest.fn();
  await render(<><Home /><Page /></>);
  await pass(CAMERA_MS.drawn);
  await pass(CAMERA_MS.in * 2);
  await act(async () => flownOut(gone));
  await pass(CAMERA_MS.drawn);
  await pass(PAGE_MS.out / 2);
  await pass(PAGE_MS.out / 4);
  const back = home.clock.get();
  expect(back).toBeGreaterThan(0);
  await act(async () => flownOut(gone));
  expect(home.clock.get()).toBe(back);
  await pass(CAMERA_MS.out * 2);
  expect(gone).toHaveBeenCalledTimes(1);
  // The page is not taken away in the frame it is let go in, and a press meets it once more.
  await act(async () => flownOut(gone));
  await pass(CAMERA_MS.drawn);
  expect(home.heading.get()).toBe(1);
  await pass(CAMERA_MS.out * 2);
  expect(gone).toHaveBeenCalledTimes(1);
});

it("turns round on the way in from the frame it has got to, and leaves once however often Back is pressed", async () => {
  const gone = jest.fn();
  const at = await underWay();
  const got = home.clock.get();
  await act(async () => flownOut(gone));
  await act(async () => flownOut(gone));
  expect(home.clock.get()).toBe(got);
  await pass(PAGE_MS.out / 2);
  await pass(PAGE_MS.out / 4);
  expect(home.heading.get()).toBe(1);
  expect(home.clock.get()).toBeLessThan(got);
  await pass(CAMERA_MS.out);
  expect(gone).toHaveBeenCalledTimes(1);
  expect(home.clock.get()).toBe(0);
  await at.unmount();
});
