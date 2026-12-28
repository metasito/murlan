// A picture's sharp copy takes over from the small one once it is decoded, in the code the React Compiler makes: what it
// caches must not outlast the arrival.
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { Image, Platform, Text } from "react-native";
import { Asset } from "expo-asset";
import { fetchPicture } from "@/lib/pictures";
import { useBrought } from "@/lib/sharp";

const SMALL = { name: "small", picture: () => 1 };
const SHARP = { name: "sharp", picture: () => 2 };
const LATE = { name: "sharp", picture: () => 4 };
const NEVER = { name: "never", picture: () => 3 };

function Drawn({ sharp }: { sharp: typeof SMALL }) {
  return <Text testID="drawn">{useBrought(sharp, SMALL).name}</Text>;
}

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
  for (const own of ["Image", "innerWidth", "innerHeight"]) Reflect.deleteProperty(window, own);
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

const pair = (sharp: number, until: number) => ({ sharp: { name: "sharp", picture: () => sharp }, until: { name: "small", picture: () => until } });
function Pair({ sharp, until }: ReturnType<typeof pair>) {
  return <Text>{useBrought(sharp, until).name}</Text>;
}

test("the sharp copies wait for every small one drawn with them, come or failed, and one already fetched for none", async () => {
  const small: Record<string, { come: () => void; fail: () => void }> = {};
  jest.spyOn(Image, "prefetch").mockImplementation((uri) => new Promise((come, fail) => (small[uri] = { come: () => come(true), fail: () => fail(new Error("offline")) })));
  void fetchPicture(31);
  await act(async () => small["31"].come());
  await render(
    <>
      <Pair {...pair(11, 10)} />
      <Pair {...pair(21, 20)} />
      <Pair {...pair(31, 30)} />
    </>
  );
  expect(Object.keys(decoded)).toEqual(["31"]);
  await act(async () => small["10"].come());
  expect(Object.keys(decoded)).toEqual(["31"]);
  await act(async () => small["20"].fail());
  expect(Object.keys(decoded).sort()).toEqual(["11", "21", "31"]);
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

// Last: what hangs here stays on its way for the rest of the file.
test("a small copy that hangs does not hold the sharp ones back for good", async () => {
  jest.useFakeTimers();
  jest.spyOn(Image, "prefetch").mockImplementation((uri) => (uri === "40" ? new Promise(() => {}) : Promise.resolve(true)));
  await render(<Pair {...pair(41, 40)} />);
  await act(async () => void jest.advanceTimersByTime(3000));
  expect(Object.keys(decoded)).toEqual(["41"]);
  await render(<Pair {...pair(51, 50)} />);
  jest.useRealTimers();
  expect(Object.keys(decoded)).toEqual(["41", "51"]);
});
