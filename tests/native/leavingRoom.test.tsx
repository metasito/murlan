// tests/native/leavingRoom.test.tsx — a room that a table was laid over is the same room when that table is left: it must
// stand there again, whole and answering.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { NavigationContext } from "expo-router/react-navigation";
import { Leaves, LeavingProvider } from "@/components/rooms/leaving";
import { toTable } from "@/components/rooms/flightPlan";
import { Motion } from "@/lib/theme";
import { getAnimatedStyle } from "./harness/animatedStyle";

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it("stands again, whole and answering, once the table over it is left", async () => {
  const told: Record<string, () => void> = {};
  const navigation = {
    isFocused: () => true,
    addListener: (event: string, listener: () => void) => {
      told[event] = listener;
      return () => {};
    },
  } as unknown as React.ContextType<typeof NavigationContext>;
  const view = await render(
    <NavigationContext.Provider value={navigation}>
      <LeavingProvider mode="friends" stands>
        <Leaves>
          <Text>Join</Text>
        </Leaves>
      </LeavingProvider>
    </NavigationContext.Provider>
  );
  const words = () => screen.getByText("Join", { includeHiddenElements: true }).parent!;
  const shown = () => (getAnimatedStyle(words()) as { opacity: number }).opacity;
  const pass = () => act(async () => void jest.advanceTimersByTime(Motion.duration.tap * 2));
  await pass();
  expect(shown()).toBe(1);

  const opened = jest.fn();
  await act(async () => toTable(opened));
  await pass();
  expect(opened).toHaveBeenCalledTimes(1);
  expect(shown()).toBe(0);
  expect(words().parent).toHaveProp("pointerEvents", "none");

  await act(async () => told.blur());
  await act(async () => told.focus());
  await pass();
  expect(shown()).toBe(1);
  expect(words().parent).toHaveProp("pointerEvents", "box-none");
  await view.unmount();
});
