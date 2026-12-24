import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { act, render, within } from "@testing-library/react-native";
import type { RenderResult } from "@testing-library/react-native";
import type { Combination } from "@/lib/game/gameEngine";
import { bootFeedback } from "./helpers/feedback";
import { keyClockSeconds } from "./helpers/keyClock";
import { card, PAIR, tableAfter } from "./helpers/landing";

const SINGLE: Combination = { type: "single", cards: [card("c", "4", "hearts")], strength: 4 };
const SEATS = ["side-seat-left", "top-seat", "side-seat-right"];

const litSeats = (view: RenderResult) =>
  SEATS.filter(
    (seat) => within(view.getByTestId(seat)).getByTestId("seat-ring").props.dataSet?.seatLit === "true"
  ).map((seat) => String(within(view.getByTestId(seat)).getByTestId("seat-name").props.children));

const pill = (view: RenderResult) =>
  /^(P\d)'s turn/.exec(String(within(view.getByTestId("game-hud-stack")).getByLabelText(/^P\d's turn/, { includeHiddenElements: true }).props.accessibilityLabel))![1];

describe("the turn as it is spoken", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("names the seat whose ring is lit on every frame of a bot's hand-off", async () => {
    const view = await render(tableAfter({ by: 3, combo: PAIR, turn: 1 }));
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    expect(litSeats(view)).toEqual(["P1"]);
    await act(async () => view.rerender(tableAfter({ by: 1, combo: SINGLE, turn: 2 })));

    const seen: string[] = [];
    let handOff = -1;
    for (let f = 0; f < 120 && (handOff < 0 || performance.now() < handOff + 250); f++) {
      const [lit] = litSeats(view);
      seen.push(lit);
      expect([litSeats(view), pill(view)]).toEqual([[lit], lit]);
      if (handOff < 0 && lit === "P2") handOff = performance.now();
      await act(async () => {
        jest.advanceTimersByTime(16);
      });
    }
    expect([seen[0], seen.at(-1)]).toEqual(["P1", "P2"]);
    expect([litSeats(view), pill(view)]).toEqual([["P2"], "P2"]);
    await view.unmount();
  });

  it("never names the viewer to themselves while the card they went out on is still flying", async () => {
    const view = await render(tableAfter({ by: 3, combo: PAIR, turn: 0 }));
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    await act(async () => view.rerender(tableAfter({ by: 0, combo: SINGLE, turn: 1, out: 0 })));
    const chip = () =>
      String(within(view.getByTestId("game-hud-stack")).getByLabelText(/^(It's your turn|P\d's turn)/, { includeHiddenElements: true }).props.accessibilityLabel).replace(/('s)? turn.*/, "");
    const said: string[] = [];
    for (let f = 0; f < 120 && said.at(-1) !== "P1"; f++) {
      if (said.at(-1) !== chip()) said.push(chip());
      await act(async () => {
        jest.advanceTimersByTime(16);
      });
    }
    expect(said).toEqual(["It's your", "P1"]);
    await view.unmount();
  });

  it("draws the viewer's clock once the table turns to them, counted from the state's turn", async () => {
    const view = await render(tableAfter({ by: 2, combo: PAIR, turn: 3, turnSeconds: 30 }));
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    await act(async () => view.rerender(tableAfter({ by: 3, combo: SINGLE, turn: 0, turnSeconds: 30 })));
    const turnArrived = performance.now();
    const count = () => keyClockSeconds(30);
    let held = 0;
    for (; held < 120 && litSeats(view).length > 0; held++) {
      expect([pill(view), count()]).toEqual(["P3", null]);
      await act(async () => {
        jest.advanceTimersByTime(16);
      });
    }
    expect(held).toBeGreaterThan(1);
    await act(async () => {
      jest.advanceTimersByTime(turnArrived + 2100 - performance.now());
    });
    expect([litSeats(view), count()]).toEqual([[], 28]);
    await view.unmount();
  });
});
