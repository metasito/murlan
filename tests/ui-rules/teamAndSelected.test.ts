// One team colour pair and one selected state, read by every screen that draws them.
import { Colors, FeltGradients, Pewter, Selected, TeamColor } from "../../lib/tokens.ts";
import { contrastRatio } from "../../lib/contrast.ts";
import { BODY_MIN } from "../helpers/contrastColours.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const sources = ["app", "components"].flatMap((dir) =>
  readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => path.posix.join(dir, f.split(path.sep).join("/")))
);

test("team A is gold and team B is pewter, never the text colour or the notice blue", () => {
  assert.equal(TeamColor.A, Colors.gold);
  assert.equal(TeamColor.B, Pewter);
  assert.notEqual(TeamColor.B, Colors.text);
  assert.notEqual(TeamColor.B, Colors.info);
});

test("team B reads as text on the menu surfaces and Colors.felt, and apart from team A", () => {
  const surfaces = [Colors.bg, Colors.bgCard, Colors.felt];
  for (const surface of surfaces) {
    const ratio = contrastRatio(TeamColor.B, surface);
    assert.ok(ratio >= BODY_MIN, `team B over ${surface} is only ${ratio.toFixed(2)}:1`);
  }
  const [a, b] = [TeamColor.A, TeamColor.B].map((c) => c.slice(1).match(/../g)!.map((h) => parseInt(h, 16)));
  assert.ok(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) >= 100, "team colours too close in RGB distance");
});

test("the lit FeltGradient stops are not covered: team B on a felt needs a plate behind it", () => {
  for (const [felt, stops] of Object.entries(FeltGradients)) {
    const ratio = contrastRatio(TeamColor.B, stops[0]);
    assert.ok(ratio < BODY_MIN, `team B over ${felt}'s lit stop is ${ratio.toFixed(2)}:1; it no longer needs a plate, so say so`);
  }
});

test("every screen showing a team reads TeamColor", () => {
  for (const file of ["app/lobby.tsx", "components/RoomSeatList.tsx", "components/table/seats.tsx", "components/table/scorePill.tsx"]) {
    assert.match(read(file), /TeamColor\[team\]/, file);
  }
});

test("info blue is a notice's alone, and no screen keeps its own team or accent colour", () => {
  assert.ok(sources.length > 100, `only ${sources.length} files scanned`);
  const found = sources.flatMap((file) =>
    [...read(file).matchAll(/Colors\.info\b|Colors\.accent(?!Text(?:Bright)?\b)\w*|TEAM_COLORS/g)]
      .filter((m) => !(m[0] === "Colors.info" && file === "components/NotificationBanner.tsx"))
      .map((m) => `${file}: ${m[0]}`)
  );
  assert.deepEqual(found, []);
});

test("the selected state is an opaque surface edged in the chosen colour", () => {
  assert.equal(Selected.borderColor, Colors.chosen);
  assert.match(Selected.backgroundColor, /^#[0-9A-F]{6}$/i);
});

test("every exclusive picker draws the selected state from Selected, at the border width it rests at", () => {
  for (const file of ["components/ChoiceChips.tsx", "components/SegmentedControl.tsx", "components/LookPicker.tsx"]) {
    const src = read(file);
    assert.match(src, /\w+:\s*Selected\s*[,}]/, `${file} uses Selected as a style`);
    const widths = [...src.matchAll(/borderWidth:\s*([0-9.]+)/g)].map((m) => Number(m[1]));
    assert.ok(widths.every((w) => w === Selected.borderWidth), `${file} rests at ${widths.join(", ")}`);
  }
});
