// A vacated seat's badge names its player in whatever fits its room, so it is never held to the room's edge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tableRects } from "../../components/tableRects.ts";
import { noticeWidth, vacatedName } from "../../components/table/noticeWidth.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { INSETS } from "../helpers/phoneTable.ts";

const SE = { width: 568, height: 320 };
const LONGEST = "m".repeat(USERNAME_MAX);
const vacated = (name: string) => ({ name, cards: 0, badge: { kind: "vacated" as const } });

test("the longest lowercase name a vacated seat can have leaves every badge short of its room on an iPhone SE", () => {
  for (const insets of Object.values(INSETS)) {
    const solved = tableRects({
      ...SE,
      insets,
      locale: "it",
      state: {
        seats: { top: vacated(LONGEST), left: vacated(LONGEST), right: vacated(LONGEST) },
        hand: { cards: 13, onTurn: false, faceDown: false },
        pile: 0,
        chips: { combo: [], turn: [] },
      },
    });
    for (const as of ["badgeTop", "badgeLeft", "badgeRight"] as const) {
      assert.ok(solved.rects[as], `${as} is drawn`);
      assert.equal(solved.capped[as] ?? false, false, `${as} is held to its room's edge`);
    }
  }
});

test("a name is cut only as far as its badge needs, and a short one stays whole", () => {
  const room = 138.7;
  const named = (name: string) => noticeWidth("vacated", "it", 1, [{ runs: [{ run: "text:game.seatLeft", slots: [name] }] }]);
  const cut = vacatedName(LONGEST, "it", 1, room);
  assert.ok(cut.endsWith("…") && named(cut) <= room, cut);
  assert.ok(named(`${[...cut].slice(0, -1).join("")}m…`) > room, "it cut one letter more than it had to");
  assert.equal(vacatedName("Ana", "it", 1, room), "Ana");
});
