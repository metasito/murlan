// tests/native/pageFlightGivenUp.test.tsx — a way in turned round, and a page's waiting that goes before the camera has reached it. What takes its
// place either flies on from there or, as the tutorial's table, is no page at all: then the screen under it must be
// found at rest, or home is empty once the player is back on it.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { useEffect, useState } from "react";
import { act, render } from "@testing-library/react-native";
import { NavigationContext } from "expo-router/react-navigation";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { CAMERA_MS, PAGE_MS, type Bound, type Flight } from "@/components/parts/camera";
import { flownOut, flyPast, useOpenPage, usePageFlight, useStandsUnderPages } from "@/components/pageFlight";

const mockPush = jest.fn<(...to: unknown[]) => void>();
jest.mock("expo-router", () => ({ router: { push: (...to: unknown[]) => mockPush(...to) } }));

/** Longer than home waits for a page. */
const NEVER = 3200;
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
  usePageFlight(undefined);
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

it("draws a page opened by its address at rest from its first frame, in the place of its waiting", async () => {
  const drawn: number[] = [];
  function Seen() {
    const { arrival } = usePageFlight(undefined);
    const [first] = useState(() => arrival.clock.get());
    useEffect(() => void drawn.push(first), [first]);
    return null;
  }
  const screen = { setOptions: () => {}, isFocused: () => true, addListener: () => () => {}, getParent: () => undefined, getState: () => ({ index: 0 }) } as never;
  const at = await render(<NavigationContext.Provider value={screen}><Seen key="waiting" /></NavigationContext.Provider>);
  await at.rerender(<NavigationContext.Provider value={screen}><Seen key="page" /></NavigationContext.Provider>);
  expect(drawn).toEqual([CAMERA_MS.in, CAMERA_MS.in]);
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

it("brings home back where the page pressed for never comes", async () => {
  await render(<><Home /></>);
  await act(async () => flyPast(() => {}));
  await pass(PAGE_MS.in);
  expect(home.clock.get()).toBeGreaterThan(0);
  await pass(NEVER);
  await pass(CAMERA_MS.drawn);
  expect(home.clock.get()).toBe(0);
});

it("leaves alone the way into a room that home flies on once the page it was pressed for has come and gone", async () => {
  const at = await render(<><Home /></>);
  await act(async () => flyPast(() => {}));
  await at.rerender(<><Home /><Page /></>);
  await pass(CAMERA_MS.drawn);
  await pass(CAMERA_MS.in * 2);
  await act(async () => flownOut(() => {}));
  await at.rerender(<><Home /></>);
  await pass(CAMERA_MS.drawn);
  const arrived = jest.fn();
  await act(async () => {
    home.to.set("room");
    home.clock.set(withTiming(CAMERA_MS.in, { duration: NEVER * 2 }, (finished) => arrived(finished)));
  });
  await pass(NEVER);
  expect(arrived).not.toHaveBeenCalled();
  await pass(NEVER * 2);
  expect(arrived).toHaveBeenCalledWith(true);
});

it("leaves alone the page opened just after one that never came", async () => {
  await render(<><Home /></>);
  await act(async () => flyPast(() => {}));
  await pass(NEVER - 250);
  await act(async () => flyPast(() => {}));
  await pass(20);
  await pass(20);
  const got = home.clock.get();
  expect(got).toBeGreaterThan(0);
  await pass(50);
  expect(home.clock.get()).toBeGreaterThan(got);
});

it("opens one page however often its key is pressed, and another once the player is back", async () => {
  let open!: (to: "/auth") => void;
  function Key() {
    const opens = useOpenPage();
    useEffect(() => void (open = opens), [opens]);
    return null;
  }
  const at = await render(<><Home /><Key /></>);
  const press = () => act(async () => open("/auth"));
  await press();
  await press();
  expect(mockPush).toHaveBeenCalledTimes(1);
  await at.rerender(<><Home /><Key /><Page /></>);
  await at.rerender(<><Home /><Key /></>);
  await press();
  expect(mockPush).toHaveBeenCalledTimes(2);
});

it("opens a page at once after a visit to the tutorial, which never stood among the pages", async () => {
  const told: Record<string, () => void> = {};
  const screen = { isFocused: () => true, addListener: (to: string, on: () => void) => ((told[to] = on), () => {}) } as never;
  let open!: (to: "/auth" | "/tutorial") => void;
  function Key() {
    const opens = useOpenPage();
    useEffect(() => void (open = opens), [opens]);
    return null;
  }
  await render(<NavigationContext.Provider value={screen}><Key /></NavigationContext.Provider>);
  mockPush.mockClear();
  await act(async () => open("/tutorial"));
  await act(async () => told.blur!());
  await act(async () => told.focus!());
  await act(async () => open("/auth"));
  expect(mockPush.mock.calls.map(([to]) => to)).toEqual(["/tutorial", "/auth"]);
});
