// tests/native/roomSeatFill.test.tsx — a seat filling in the room is heard and
// seen: one clack per update that fills a seat, a sting when the last one does, and each
// row entering rather than appearing.
import { describe, it, expect, beforeEach } from "@jest/globals";
import React from "react";
import { screen } from "@testing-library/react-native";
import { getAnimatedStyle } from "./harness/animatedStyle";
import { renderApp } from "./harness/renderApp";

import { RoomSeatList } from "@/components/RoomSeatList";
import { t } from "@/lib/i18n";
import type { WireRoomState } from "@/shared/protocol";
import { bootFeedback, sounds } from "./helpers/feedback";
import { setStoredMotion } from "./harness/env";

const fills = () => sounds().filter((s) => s === "seat_fill").length;
const fulls = () => sounds().filter((s) => s === "room_full").length;

const SEATS = 4;
const ANA = { seatIndex: 0, userId: "u_ana", username: "Ana" };
const BEN = { seatIndex: 1, userId: "u_ben", username: "Ben" };
const CEM = { seatIndex: 2, userId: "u_cem", username: "Cem" };
const DRI = { seatIndex: 3, userId: "u_dri", username: "Dri" };

function seatList(players: WireRoomState["players"]) {
  return (
    <RoomSeatList
      maxSeats={SEATS}
      gameMode="free_for_all"
      players={players}
      hostUserId={ANA.userId}
      myUserId={ANA.userId}
    />
  );
}

function translateY(testID: string): number | undefined {
  const style = getAnimatedStyle(screen.getByTestId(testID, { includeHiddenElements: true })) as {
    transform?: { translateY?: number; matrix?: number[] }[];
  };
  const [first] = style.transform ?? [];
  return first?.matrix ? first.matrix[13] : style.transform?.find((t) => "translateY" in t)?.translateY;
}

describe("a seat filling in the room", () => {
  beforeEach(async () => {
    await bootFeedback();
  });

  it("is silent for the seats already taken when the room opens", async () => {
    const view = await renderApp(seatList([ANA, BEN]));
    expect(fills()).toBe(0);
    expect(fulls()).toBe(0);
    await view.unmount();
  });

  it("clacks once per update that fills a seat, however many it fills, and stings once when the last one does", async () => {
    const view = await renderApp(seatList([ANA]));

    await view.rerender(seatList([ANA, BEN]));
    expect(fills()).toBe(1);
    expect(fulls()).toBe(0);

    await view.rerender(seatList([ANA, BEN, CEM, DRI]));
    expect(fills()).toBe(2);
    expect(fulls()).toBe(1);

    await view.rerender(seatList([ANA, BEN, CEM, DRI]));
    expect(fills()).toBe(2);
    expect(fulls()).toBe(1);
    await view.unmount();
  });

  it("counts a new player in a vacated seat as a fill, and a leaver as none", async () => {
    const view = await renderApp(seatList([ANA, BEN]));

    await view.rerender(seatList([ANA]));
    expect(fills()).toBe(0);

    await view.rerender(seatList([ANA, { ...BEN, userId: "u_eda", username: "Eda" }]));
    expect(fills()).toBe(1);
    await view.unmount();
  });

  it("brings a new player's portrait up from below, and without travel under reduced motion", async () => {
    const moving = await renderApp(seatList([ANA]));
    expect(translateY("room-seat-0-figure")).toBe(0);
    await moving.rerender(seatList([ANA, BEN]));
    expect(translateY("room-seat-1-figure")).toBeGreaterThan(0);
    await moving.unmount();

    await setStoredMotion("on");
    const still = await renderApp(seatList([ANA]));
    await still.rerender(seatList([ANA, BEN]));
    expect(translateY("room-seat-1-figure")).toBe(0);
    await still.unmount();
  });
});

describe("a player in the room whose line drops", () => {
  const OFF = t("seat.offline");
  it("is named as such until it stands again", async () => {
    const view = await renderApp(seatList([ANA, BEN]));
    expect(screen.queryAllByLabelText(new RegExp(OFF))).toHaveLength(0);

    await view.rerender(seatList([ANA, { ...BEN, away: true }]));
    expect(screen.getByLabelText(`Ben. ${OFF}`)).toBeTruthy();
    expect(screen.getByText(`Ben: ${OFF}`, { includeHiddenElements: true })).toBeTruthy();

    await view.rerender(seatList([ANA, BEN]));
    expect(screen.queryAllByLabelText(new RegExp(OFF))).toHaveLength(0);
    await view.unmount();
  });

  it("is still named the host when it is the host", async () => {
    const view = await renderApp(seatList([{ ...ANA, away: true }, BEN]));
    const badge = t("room.hostBadge");
    expect(screen.getByLabelText(new RegExp(`${badge}.*${OFF}$`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`^${badge}`), { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(OFF, { includeHiddenElements: true })).toBeTruthy();
    await view.unmount();
  });
});
