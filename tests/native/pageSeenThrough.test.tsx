// tests/native/pageSeenThrough.test.tsx — the web's navigator stands every screen on a night of its own. While the camera
// is on its way to a page that night has to go, or the screen it flies past is black instead of seen.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { act, render } from "@testing-library/react-native";
import { Platform } from "react-native";
import { NavigationContext } from "expo-router/react-navigation";
import { useSharedValue } from "react-native-reanimated";
import { CAMERA_MS, type Bound } from "@/components/parts/camera";
import { SCREENS } from "@/lib/device/orientation";

let flights: typeof import("@/components/pageFlight");
beforeEach(() => {
  jest.useFakeTimers();
  // Read as the module loads.
  const os = jest.replaceProperty(Platform, "OS", "web");
  flights = require("@/components/pageFlight");
  os.restore();
});
afterEach(() => void jest.useRealTimers());

function Home() {
  const clock = useSharedValue(0);
  const heading = useSharedValue<1 | -1>(1);
  const to = useSharedValue<Bound>("room");
  flights.useStandsUnderPages("offline", { clock, heading, to });
  return null;
}
function Page() {
  flights.usePageFlight(undefined, false);
  return null;
}

it("takes the night away for as long as what it lies over is seen, and puts it back", async () => {
  const setOptions = jest.fn<(options: { presentation: string; contentStyle: object }) => void>();
  const navigation = { setOptions, isFocused: () => true, addListener: () => () => {}, getParent: () => undefined, getState: () => ({ index: 1 }) };
  await render(
    <>
      <Home />
      <NavigationContext.Provider value={navigation as never}><Page /></NavigationContext.Provider>
    </>
  );
  expect(setOptions).toHaveBeenLastCalledWith({ presentation: "transparentModal", contentStyle: { backgroundColor: "transparent" } });
  await act(async () => void jest.advanceTimersByTime(CAMERA_MS.drawn));
  await act(async () => void jest.advanceTimersByTime(CAMERA_MS.in * 2));
  expect(setOptions).toHaveBeenLastCalledWith({ presentation: "card", contentStyle: SCREENS.contentStyle });
});
