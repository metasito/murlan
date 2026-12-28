// tests/native/leaveTable.test.tsx — a table is left through its room: the camera is up there before anything takes the table's place.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { act, render } from "@testing-library/react-native";
import { useEffect } from "react";
import type { SharedValue } from "react-native-reanimated";
import { fromTable } from "@/components/table/leftTable";
import { useLookUp } from "@/components/table/lookUp";
import { useRoundEnding } from "@/components/table/useRoundEnding";
import { MATCH_BACK, matchRoom } from "@/lib/timeline/matchEnding";

let ending: SharedValue<number>;
function Table({ ended = false, landed = null }: { ended?: boolean; landed?: number | null }) {
  const { clock } = useRoundEnding({ ended, landed, match: true, pileEmpty: false });
  useEffect(() => void (ending = clock), [clock]);
  useLookUp(clock, ended);
  return null;
}
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it("leaves at once where no table stands", () => {
  const leave = jest.fn();
  fromTable(leave);
  expect(leave).toHaveBeenCalledTimes(1);
});

it("leaves once, and not before the room has come down over it", async () => {
  await render(<Table />);
  const [leave, again] = [jest.fn(() => expect(matchRoom(ending.get())).toBe(1)), jest.fn()];
  await act(async () => fromTable(leave));
  await act(async () => fromTable(again));
  await pass(MATCH_BACK.ms / 2);
  expect(leave).not.toHaveBeenCalled();
  await pass(MATCH_BACK.ms);
  await pass(MATCH_BACK.ms);
  expect(leave).toHaveBeenCalledTimes(1);
  expect(again).not.toHaveBeenCalled();
});

it("still gives the seat up when the table goes by itself on the way", async () => {
  const table = await render(<Table />);
  const leave = jest.fn();
  await act(async () => fromTable(leave));
  await table.unmount();
  expect(leave).toHaveBeenCalledTimes(1);
});

it.each([
  ["the match ends", { ended: true }],
  ["the throw that ended it lands", { ended: true, landed: 0 }],
])("is still left when %s on the way", async (_, over) => {
  const table = await render(<Table />);
  const leave = jest.fn();
  await act(async () => fromTable(leave));
  await pass(MATCH_BACK.ms / 2);
  await table.rerender(<Table {...over} />);
  await pass(2 * MATCH_BACK.ms);
  expect(leave).toHaveBeenCalledTimes(1);
});
