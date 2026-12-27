// A picture's sharp copy takes over from the small one once it is decoded, in the code the React Compiler makes: what it
// caches must not outlast the arrival.
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { Platform, Text } from "react-native";
import { Asset } from "expo-asset";
import { useBrought } from "@/lib/sharp";

const SMALL = { name: "small", picture: () => 1 };
const SHARP = { name: "sharp", picture: () => 2 };
const LATE = { name: "sharp", picture: () => 4 };
const NEVER = { name: "never", picture: () => 3 };

function Drawn({ sharp }: { sharp: typeof SMALL }) {
  return <Text testID="drawn">{useBrought(sharp, SMALL).name}</Text>;
}

const NONE = window.Image;
let decoded: Record<string, { come: () => void; fail: () => void }>;
beforeEach(() => {
  decoded = {};
  jest.replaceProperty(Platform, "OS", "web");
  jest.spyOn(Asset, "fromModule").mockImplementation((picture) => ({ uri: String(picture) }) as Asset);
  Object.assign(window, {
    innerWidth: 800,
    innerHeight: 400,
    Image: class {
      src = "";
      naturalWidth = 1;
      naturalHeight = 1;
      decode = () => new Promise<void>((come, fail) => (decoded[this.src] = { come, fail }));
    },
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  window.Image = NONE;
  for (const own of ["innerWidth", "innerHeight"]) Reflect.deleteProperty(window, own);
});

test("the sharp copy is drawn once it has come, and at once from then on", async () => {
  await render(<Drawn sharp={SHARP} />);
  expect(screen.getByTestId("drawn")).toHaveTextContent("small");
  await act(async () => decoded["2"].come());
  expect(screen.getByTestId("drawn")).toHaveTextContent("sharp");
  await screen.unmount();
  await render(<Drawn sharp={SHARP} />);
  expect(screen.getByTestId("drawn")).toHaveTextContent("sharp");
});

test("one that cannot be had leaves the small one standing", async () => {
  await render(<Drawn sharp={NEVER} />);
  await act(async () => decoded["3"].fail());
  expect(screen.getByTestId("drawn")).toHaveTextContent("small");
});

test("one that failed is asked for again", async () => {
  jest.useFakeTimers();
  await render(<Drawn sharp={LATE} />);
  await act(async () => decoded["4"].fail());
  await act(async () => void jest.advanceTimersByTime(1500));
  await act(async () => decoded["4"].come());
  jest.useRealTimers();
  expect(screen.getByTestId("drawn")).toHaveTextContent("sharp");
});
