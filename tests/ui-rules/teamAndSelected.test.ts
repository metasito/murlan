// One team colour pair and one selected state, read by every screen that draws them.
import { Colors, FeltGradients, Pewter, TeamColor } from "../../lib/tokens.ts";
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
  assert.equal(TeamColor.A, Colors.mark);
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

test("every screen showing a team draws the shared mark, and a seat at the table does not: gold there is the turn's", () => {
  for (const file of ["components/rooms/Places.tsx", "components/rooms/Seats.tsx", "components/table/roundPodium.tsx", "components/table/matchBoard.tsx", "components/table/scorePill.tsx"]) {
    assert.match(read(file), /<Team(?:Dot|Ring) team=\{team\}/, file);
    assert.doesNotMatch(read(file), /TeamColor\[team\]/, `${file} paints its own team colour, shape and all`);
  }
  assert.doesNotMatch(read("components/table/seats.tsx"), /TeamColor|Colors\.mark/);
});

test("the teams differ in shape, not colour alone: a disc against a diamond, each named", () => {
  const mark = read("components/TeamMark.tsx");
  assert.match(mark, /TeamColor\[team\]/, "the one place a team's colour is read");
  assert.match(mark, /team === "B" \? \[\{ rotate: "45deg" \}\]/, "team B is struck as a diamond");
  for (const says of ["components/rooms/Seats.tsx", "components/rooms/Places.tsx", "components/table/roundPodium.tsx", "lib/game/scorePill.ts"])
    assert.match(read(says), /t\("lobby\.team", \{ team/, `${says} says which team it is, in the one keyed team name`);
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

test("every exclusive picker draws the chosen one as the ivory key", () => {
  assert.match(read("components/LookPicker.tsx"), /\w+:\s*Surface\.ivory\s*[,}]/);
  assert.match(read("components/parts/Track.tsx"), /<Slab of="ivory"/);
});
