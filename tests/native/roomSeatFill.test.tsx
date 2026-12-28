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
import { bootFeedback, sounds } from "./helpers/feedback";
import { setStoredMotion } from "./harness/env";

const fills = () => sounds().filter((s) => s === "seat_fill").length;
const fulls = () => sounds().filter((s) => s === "room_full").length;

const SEATS = 4;
const ANA = { seatIndex: 0, userId: "u_ana", username: "Ana" };
const BEN = { seatIndex: 1, userId: "u_ben", username: "Ben" };
const CEM = { seatIndex: 2, userId: "u_cem", username: "Cem" };
const DRI = { seatIndex: 3, userId: "u_dri", username: "Dri" };

type Seated = typeof ANA;

function seatList(players: Seated[], onlineIds?: ReadonlySet<string>, friendIds: ReadonlySet<string> = new Set([BEN.userId])) {
  return (
    <RoomSeatList
      maxSeats={SEATS}
      gameMode="free_for_all"
      players={players}
      hostUserId={ANA.userId}
      myUserId={ANA.userId}
      onlineIds={onlineIds}
      friendIds={friendIds}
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

describe("a friend in the room whose line drops", () => {
  const OFF = t("seat.offline");
  it("is named as such until it stands again, and only where it once stood", async () => {
    // Cem is no friend: nobody is told of his line, so nothing is said of it.
    const view = await renderApp(seatList([ANA, BEN, CEM], new Set([BEN.userId])));
    expect(screen.queryAllByLabelText(new RegExp(OFF))).toHaveLength(0);

    await view.rerender(seatList([ANA, BEN, CEM], new Set()));
    expect(screen.getByLabelText(`Ben. ${OFF}`)).toBeTruthy();
    expect(screen.getByLabelText("Cem")).toBeTruthy();
    expect(screen.getByText(`Ben: ${OFF}`, { includeHiddenElements: true })).toBeTruthy();

    await view.rerender(seatList([ANA, BEN, CEM], new Set([BEN.userId])));
    expect(screen.queryAllByLabelText(new RegExp(OFF))).toHaveLength(0);

    // No friend any more, and presence stops telling of him.
    await view.rerender(seatList([ANA, BEN, CEM], new Set(), new Set()));
    expect(screen.queryAllByLabelText(new RegExp(OFF))).toHaveLength(0);
    await view.unmount();
  });
});
