// tests/native/swipeStaysOnTheTable.test.tsx — iOS 26 reads a rightward swipe that starts anywhere as "back" unless the
// screen says no, so sliding along the hand took the table off the screen.
import { expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import path from "node:path";
import { standRoom, tableScreen } from "@/components/rooms/flightPlan";
import { SCREENS, STILL_SCREENS } from "@/lib/device/orientation";

it("no page goes back on a swipe that starts away from its edge", () => {
  expect(SCREENS.fullScreenGestureEnabled).toBe(false);
  expect(STILL_SCREENS.fullScreenGestureEnabled).toBe(false);
});

it.each(["app/_layout.tsx", "app/(online)/_layout.tsx"])("%s keeps its table on the screen under any swipe", (file) => {
  const source = readFileSync(path.join(__dirname, "../..", file), "utf8");
  expect(source.match(/<Stack\.Screen name="game"[^>]*>/g)).toEqual(['<Stack.Screen name="game" options={tableScreen} />']);
});

it("holds whether or not the table comes out of a room", () => {
  expect(tableScreen()).toEqual({ gestureEnabled: false });
  const gone = standRoom({} as Parameters<typeof standRoom>[0]);
  expect(tableScreen()).toEqual({ gestureEnabled: false, animation: "none" });
  gone();
});
