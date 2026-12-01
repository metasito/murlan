// One team colour pair and one selected state, read by every screen that draws them.
import { Colors, Selected, TeamColor } from "../../lib/tokens.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("team A is gold and team B is the text colour, never the notice blue", () => {
  assert.equal(TeamColor.A, Colors.gold);
  assert.equal(TeamColor.B, Colors.text);
  assert.notEqual(TeamColor.B, Colors.info);
});

test("every screen showing a team reads TeamColor", () => {
  for (const file of ["app/lobby.tsx", "components/RoomSeatList.tsx"]) {
    const src = read(file);
    assert.match(src, /TeamColor\[team\]/, file);
    assert.doesNotMatch(src, /Colors\.info|TEAM_COLORS/, file);
  }
});

test("the selected state is an opaque gold-lit surface", () => {
  assert.equal(Selected.borderColor, Colors.gold);
  assert.match(Selected.backgroundColor, /^#[0-9A-F]{6}$/i);
});

test("every exclusive picker draws the selected state from Selected", () => {
  for (const file of ["components/ChoiceChips.tsx", "components/SegmentedControl.tsx", "components/LookPicker.tsx"]) {
    assert.match(read(file), /Selected\b/, file);
  }
});
