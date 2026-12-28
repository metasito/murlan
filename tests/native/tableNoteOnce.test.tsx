// tests/native/tableNoteOnce.test.tsx — a note the table has said is not said again when its room changes, as at the end of the match.
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { makeMutable } from "react-native-reanimated";
import { FloatSlot } from "@/components/table/notices/floats";
import { useTableFloat } from "@/components/table/useTableFloat";
import type { NotificationData } from "@/context/NotificationContext";
import type { ViewedGameState } from "@/shared/protocol";

const HOLD = 1000;
const NOTE: NotificationData = { type: "afk", title: "Exchange", message: "a card was given", duration: HOLD };
const STATE = { lastMove: { seq: 0, kind: "deal" } } as unknown as ViewedGameState;
const CHOICE = makeMutable({ ids: [] }) as never;
const take = jest.fn();

function Table({ h, notice }: { h: number; notice: NotificationData | null }) {
  const { float, noteGone } = useTableFloat({ gameState: STATE, error: null, autoPassed: 0, withdrawn: false, viewerSeat: 0, spectating: false, notice, takeNotice: take });
  return <FloatSlot float={float} at={{ x: 0, y: 0 }} refusal={null} choice={CHOICE} between={[{ x: 0, y: 0, w: 400, h }]} onNoteGone={noteGone} scale={1} veiled={false} />;
}
// `getAnimatedStyle` trips on the undefined `height` of a plate sized by `minHeight`.
const seen = () => screen.queryAllByTestId(/^notice-tableNote/, { includeHiddenElements: true }).some((n) => ((n.props.jestAnimatedStyle as { value: { opacity?: number } }).value.opacity ?? 0) > 0);
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

it("stays gone in a room of another height", async () => {
  const r = await render(<Table h={200} notice={NOTE} />);
  await pass(HOLD / 2);
  expect(seen()).toBe(true);
  await pass(3 * HOLD);
  expect(seen()).toBe(false);
  expect(take).toHaveBeenCalledWith(NOTE);
  await r.rerender(<Table h={200} notice={null} />);
  await r.rerender(<Table h={10} notice={null} />);
  await pass(HOLD / 2);
  expect(seen()).toBe(false);
  await r.unmount();
});
