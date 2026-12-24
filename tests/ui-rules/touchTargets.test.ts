// tests/ui-rules/touchTargets.test.ts — nothing in the repo measured a touch target.
//
// tests/e2e/tapTargets.spec.ts is named for them but checks occlusion only:
// whether a control's centre point belongs to something inert. A control can
// pass that while being 32pt tall.
//
// The size sweep lives in the e2e spec, where a rect can actually be measured.
// This is the half that runs in CI: every pressable node in the app, and the
// box its declared styles give it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Spacing, TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { physicalTouchTarget } from "../../components/cardFaceModel.ts";
import { ACTION_BTN_FLOOR, actionBtnSize } from "../../components/seatLayout.ts";
import {
  blankComments,
  declaredBox,
  hitSlopGrowth,
  pressableNodes,
  scannedFiles,
  styleSheetEntries,
} from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Pressables whose box is a number computed at render, so there is no style to read. Each names
 * where the number comes from. The two that scale with the table have their arithmetic asserted
 * at the bottom of this file, which is the half a source scan cannot do; the other two are read
 * off a style the scan does see, one indirection away.
 */
const SIZED_AT_RUNTIME: [string, number, string][] = [
  ["components/table/actions.tsx", 3, "PASSA, GIOCA and Riprova take `actionBtnSize(scale)`, floored at ACTION_BTN_FLOOR"],
  ["components/table/chrome.tsx", 1, "the rail's knobs take `physicalTouchTarget(scale)`, floored at TOUCH_TARGET_MIN"],
  ["components/table/settingsSheet.tsx", 1, "the exit button's box takes `minHeight: physicalTouchTarget(scale)` inline"],
  ["components/table/matchBoard.tsx", 1, "Home and New match on the board paint a `PX.btnH * u` pill inside a box grown to the floor"],
  ["components/table/notices/netNotes.tsx", 2,"the end-match and next-round votes paint a pill notice inside a box `reach` grows to the floor"],
  ["components/HomeAction.tsx", 1, "home's button takes its box from `homeLayout`, held to the floor by tests/ui-rules/homeCardField.test.ts"],
  ["components/HomeCards.tsx", 1, "a waiting card takes its strip from `homeLayout`, held to the floor by tests/ui-rules/homeCardField.test.ts"],
  ["app/(online)/room.tsx", 1, "an invite row takes `{ height: ROW_H }` inline, and ROW_H is the token"],
];

/**
 * Controls declaring the height floor whose width is the row they fill or their own label plus
 * padding, neither of which a source scan can measure. The fourth field is the label of the
 * `sweepSizes` call in `tests/e2e/tapTargets.spec.ts` that measures it on a rendered screen.
 */
const WIDTH_FROM_LAYOUT: [string, number, string, string][] = [
  ["components/HistoryRow.tsx", 1, "a history row, the list's full width", "profile, after a round"],
  ["components/MenuButton.tsx", 1, "a `fullWidth={false}` button, its label plus padding: Forgot password", "sign-in"],
  ["components/NotificationBanner.tsx", 1, "the banner body, the banner's full width", "notification banner"],
  ["components/PlayerMenu.tsx", 1, "a friend's row, the list's width up to its menu", "friends, a friend"],
  ["components/ReplayControls.tsx", 1, "a move row, the move list's full width", "replay"],
  ["components/SegmentedControl.tsx", 1, "a segment, `flex: 1` in the track", "leaderboard"],
  ["components/SettingsModal.tsx", 4, "rows filling the modal's width", "settings"],
  ["components/SettingsRow.tsx", 1, "a switch row, the group's full width", "table settings sheet"],
  ["components/table/notices/hud.tsx", 1, "Riprova, the whole lost pill: its words plus the gold key", "turn pill, connection lost"],
  ["app/(online)/room.tsx", 2, "copy and share, an icon plus a label", "room, waiting for players"],
  ["app/index.tsx", 1, "the invitation's Join and New match, a label plus padding", "home"],
  ["app/profile.tsx", 1, "a door row, the card's full width", "profile"],
  ["components/RulesScreen.tsx", 1, "an FAQ question, a labelled row", "rules, questions"],
];

/**
 * Pressables that are not control-sized boxes: a whole card, a surface, a dismiss scrim. The
 * count per file is the point — a file named here would otherwise absorb the next real
 * control added to it silently, which is the curated list's blind spot one level up.
 */
const NOT_A_TARGET: [string, number, string][] = [
  ["components/CardView.tsx", 1, "a playing card, sized CARD_W x CARD_H — the hand's geometry, not a control's"],
  ["components/table/settingsSheet.tsx", 2, "the two halves of the veil, which cover the table beside the rail and the strip under it"],
  ["app/(online)/quickmatch.tsx", 1, "a mode card, laid out at card size rather than control size"],
];

/**
 * Controls measured under the floor. Listed rather than fixed here, each against the issue
 * that owns it: raising any of these moves a laid-out screen by more than a hairline, which
 * is a design change and not a guard's to make. Adding to this list is how the debt stays
 * visible — a new undersized control cannot land without naming itself here. Empty is the
 * goal, not the invariant.
 */
const UNDER_THE_FLOOR: [string, number, string][] = [
];

type Candidate = { file: string; line: number; width: number | null; height: number | null };

/** Whether `source` imports `object` from somewhere else, rather than declaring it. */
const imports = (source: string, object: string) =>
  new RegExp(String.raw`import\s[^;]*\b${object}\b[^;]*from`).test(source);

/**
 * `source` with every size naming a numeric constant it declares (`minHeight: ROW_H` beside
 * `const ROW_H = 52;`) written as that number, so the box reads as declared. A name bound to
 * anything else — an expression, an import — stays a name, and the box stays undeclared.
 */
export function inlineSizeConstants(source: string): string {
  const values = new Map(
    [...source.matchAll(/^\s*(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*(\d+(?:\.\d+)?)\s*;/gm)].map((m) => [
      m[1],
      m[2],
    ])
  );
  return source.replace(
    /\b((?:min)?(?:Height|Width|height|width)\s*:\s*)([A-Z][A-Z0-9_]*)\b/g,
    (all, head: string, name: string) => (values.has(name) ? head + values.get(name) : all)
  );
}

/**
 * Every pressable node in the app, with the box its declared styles give it, per dimension.
 *
 * A style sheet and the node wearing it need not share a file — `rotateOverlay.tsx` wears
 * `portraitOverlayStyles.overlay`, which `chrome.tsx` declares — so an accessor this file does
 * not declare is looked up elsewhere. Only when this file actually *imports* that object:
 * 78 accessor names are declared in more than one file, `styles` above all, and matching on the
 * bare name lets a pressable borrow an unrelated file's box and pass on it.
 *
 * A `null` dimension is one no style it wears declares. That is not a pass: a box that comes
 * from padding, from flex or from a runtime prop is not decidable from source, which is exactly
 * why the caller refuses it rather than judging it.
 */
export function pressableBoxes(files: string[], read: (rel: string) => string): Candidate[] {
  const sources = new Map(files.map((f) => [f, inlineSizeConstants(blankComments(read(f)))]));
  const sheets = new Map([...sources].map(([f, s]) => [f, styleSheetEntries(s)]));
  const declaredIn = new Map<string, string>();
  for (const [, entries] of sheets) {
    for (const [accessor, body] of entries) declaredIn.set(accessor, body);
  }

  const out: Candidate[] = [];
  for (const [file, source] of sources) {
    const local = sheets.get(file)!;
    const declaresObject = new Set([...local.keys()].map((a) => a.split(".")[0]));
    for (const node of pressableNodes(source)) {
      const bodies = node.accessors
        .map((a) => {
          const here = local.get(a);
          if (here !== undefined) return here;
          const object = a.split(".")[0];
          if (declaresObject.has(object) || !imports(source, object)) return undefined;
          return declaredIn.get(a);
        })
        .filter((b): b is string => b !== undefined);

      // A layer that covers its whole parent is self-evidently larger than a thumb.
      if (
        node.accessors.includes("StyleSheet.absoluteFill") ||
        bodies.some((b) => /absoluteFill(Object)?\b/.test(b))
      ) {
        continue;
      }
      // react-native-web's Pressable ignores hitSlop.
      const slop = /\.(native|ios|android)\.tsx$/.test(file) ? hitSlopGrowth(node.tag, Spacing) : 0;
      const grown = (n: number | null) => (n === null ? null : n + slop);
      const boxes = bodies.map((b) => declaredBox(b, TOUCH_TARGET_MIN));
      const widest = (side: "width" | "height") => {
        const found = boxes.map((b) => b[side]).filter((n): n is number => n !== null);
        return found.length ? Math.max(...found) : null;
      };
      out.push({
        file,
        line: node.line,
        width: grown(widest("width")),
        height: grown(widest("height")),
      });
    }
  }
  return out;
}

/** Both dimensions must be declared and reach the floor; an undeclared one is a question. */
const measuresUp = (c: Candidate) =>
  c.width !== null && c.height !== null && c.width >= TOUCH_TARGET_MIN && c.height >= TOUCH_TARGET_MIN;

const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("the touch minimum is the iOS HIG floor", () => {
  assert.equal(TOUCH_TARGET_MIN, 44);
});

// The scan does not decide whether an undeclared box is big enough — it cannot, from source.
// It only refuses a control nobody has ruled on, so forgetting one is a red build rather than
// a silent hole. #393 promoted a control whose style already declared the floor as a literal,
// absent from every list here; nothing would have noticed had it been 32.
test("every control's touch size has been ruled on", () => {
  const byFile = new Map<string, Candidate[]>();
  for (const c of pressableBoxes(scannedFiles(repoRoot), read)) {
    if (measuresUp(c)) continue;
    byFile.set(c.file, [...(byFile.get(c.file) ?? []), c]);
  }

  const lists = [SIZED_AT_RUNTIME, WIDTH_FROM_LAYOUT, NOT_A_TARGET, UNDER_THE_FLOOR].flat();
  const claimed = (file: string) =>
    lists.filter(([f]) => f === file).reduce((n, [, c]) => n + c, 0);

  // Every file either list names, so a claim that no longer matches anything is a failure too:
  // a stale entry is a claim going spare, and the next control added to that file inherits it.
  const files = new Set([...byFile.keys(), ...lists.map(([f]) => f)]);
  const wrong: string[] = [];
  for (const file of files) {
    const found = byFile.get(file) ?? [];
    if (claimed(file) === found.length) continue;
    const shown = found.map(
      (c) => `      line ${c.line}: ${c.width ?? "?"} x ${c.height ?? "?"}`
    );
    wrong.push([`${file}: ${found.length} unmeasured, ${claimed(file)} classified`, ...shown].join("\n"));
  }

  assert.deepEqual(
    wrong,
    [],
    "each of these needs one entry in SIZED_AT_RUNTIME, WIDTH_FROM_LAYOUT, NOT_A_TARGET or UNDER_THE_FLOOR, and no " +
      "more: a control nobody has ruled on is a control nobody has measured, and a claim with " +
      "nothing left to cover is one the next control will inherit"
  );
});

// A label only counts where the spec passes it as `sweepSizes`'s own argument, outside a comment.
test("every control whose width comes from layout is measured by a named sweep", () => {
  const specs = ["tests/e2e/tapTargets.spec.ts", "tests/e2e/tapTargetsOnlineRound.spec.ts", "tests/e2e/reconnect.spec.ts"];
  const spec = specs.map((f) => blankComments(read(f))).join("\n");
  const swept = new Set([...spec.matchAll(/\bsweepSizes\(\s*(?:page|otherPage)\s*,\s*"([^"]+)"/g)].map((m) => m[1]));
  const unswept = WIDTH_FROM_LAYOUT.filter(([, , , screen]) => !swept.has(screen)).map(
    ([file, , , screen]) => `${file}: no sweepSizes(page, "${screen}", …) in ${specs.join(" or ")}`
  );
  assert.deepEqual(unswept, []);
});

// Without this the suite above passes on a scan that finds nothing, which is what a broken
// reader looks like: no candidates, no failures, green.
//
// A floor against the reader breaking, never a census. Consolidating controls onto
// a shared component moves them from this count to the shared-use count, so the
// two are also held together to the floor each had before a move: a move is
// neutral there, and only a control the scan stops seeing lowers the total.
const PRESSABLE_OPENING = /<(?:Pressable|TouchableOpacity)/g;
const openingsIn = (file: string) => read(file).match(PRESSABLE_OPENING)?.length ?? 0;
const COVERAGE_FLOOR = 60 + 40;

/**
 * The shared controls, each one Pressable whose every box clears the floor. A screen that
 * renders one holds a target the scan above meets only once, inside the component, so their
 * uses are counted on their own, against their own floor.
 */
const SHARED_CONTROLS: Record<string, string[]> = {
  MenuButton: ["sizeStyles.sm", "sizeStyles.md", "sizeStyles.lg", "styles.ghostSize"],
  IconButton: ["styles.box"],
  Toggle: ["styles.control"],
};
const SHARED_USE_FLOOR = 40;

/** Every rendered use of a shared control, outside the file that declares it. */
function sharedPressableUses(files: string[]): { file: string; control: string }[] {
  return files.flatMap((file) => {
    const source = blankComments(read(file));
    return Object.keys(SHARED_CONTROLS).flatMap((control) =>
      file === `components/${control}.tsx`
        ? []
        : [...source.matchAll(new RegExp(String.raw`<${control}\b`, "g"))].map(() => ({ file, control }))
    );
  });
}

test("a shared control is one Pressable, and every box it can take clears the floor", () => {
  for (const [control, accessors] of Object.entries(SHARED_CONTROLS)) {
    const source = blankComments(read(`components/${control}.tsx`));
    assert.equal(pressableNodes(source).length, 1, `${control} renders more than one Pressable`);
    const entries = styleSheetEntries(source);
    for (const accessor of accessors) {
      const body = entries.get(accessor);
      assert.ok(body, `${control} no longer declares ${accessor}`);
      const box = declaredBox(body, TOUCH_TARGET_MIN);
      assert.ok((box.height ?? 0) >= TOUCH_TARGET_MIN, `${control} ${accessor} is ${box.height ?? "?"} tall`);
    }
  }
});

/**
 * Controls that were hand-written Pressables and became MenuButtons, by the function that
 * renders them. The raw floor was lowered by exactly these, so each must still be seen.
 */
const MOVED_TO_MENU_BUTTON: [string, string, number][] = [
  ["components/FormField.tsx", "FormLink", 1],
  ["components/ConfirmDialog.tsx", "ConfirmDialog", 3],
];

/** The source of `name`, from its declaration to the next top-level function. */
function functionBody(source: string, name: string): string | undefined {
  const start = source.search(new RegExp(String.raw`^(export )?function ${name}\b`, "m"));
  if (start < 0) return undefined;
  const rest = source.slice(start + 1);
  const end = rest.search(/^(export )?function \w/m);
  return end < 0 ? rest : rest.slice(0, end);
}

test("the shared controls are rendered where the screens put them", () => {
  const files = scannedFiles(repoRoot);
  const uses = sharedPressableUses(files);
  assert.ok(uses.length > SHARED_USE_FLOOR, `only ${uses.length} uses of a shared control, against a floor of ${SHARED_USE_FLOOR}`);

  const lost = MOVED_TO_MENU_BUTTON.flatMap(([file, owner, count]) => {
    if (!files.includes(file)) return [`${file} is no longer scanned`];
    const body = functionBody(blankComments(read(file)), owner);
    const found = body ? [...body.matchAll(/<MenuButton\b/g)].length : 0;
    return found === count ? [] : [`${file} ${owner}: ${found} MenuButtons, expected ${count}`];
  });
  assert.deepEqual(lost, []);
});

test("raw pressables and shared-control uses together cover what they did before a move", () => {
  const files = scannedFiles(repoRoot);
  const total = pressableBoxes(files, read).length + sharedPressableUses(files).length;
  assert.ok(total >= COVERAGE_FLOOR, `${total} targets found, against a floor of ${COVERAGE_FLOOR}`);
});
// A share rather than a count, for the same reason: it does not move when controls are shared out.
const MEASURED_SHARE = 0.7;

test("the scan finds the app's controls, and reads a real box", () => {
  const files = scannedFiles(repoRoot);
  const candidates = pressableBoxes(files, read);
  const scannedDirs = new Set(files.map((f) => f.split("/")[0]));
  for (const dir of ["components", "app"]) {
    assert.ok(scannedDirs.has(dir), `the scan no longer reads ${dir}/`);
  }
  const foundIn = new Map<string, number>();
  for (const c of candidates) foundIn.set(c.file, (foundIn.get(c.file) ?? 0) + 1);
  const silent = files.filter((f) => openingsIn(f) > 0 && !foundIn.has(f));
  assert.deepEqual(silent, [], "files render a Pressable the scan reads nothing from");
  const openings = files.reduce((n, f) => n + openingsIn(f), 0);
  assert.ok(
    candidates.length >= openings,
    `only ${candidates.length} pressables found, against ${openings} written`
  );
  // The count is what a consolidation moves; the spread is not. A reader that
  // has stopped parsing returns nothing, or everything from one lucky file, and
  // this catches both without moving when controls are shared out.
  const filesWithControls = new Set(candidates.map((c) => c.file));
  assert.ok(
    filesWithControls.size > 10,
    `controls found in only ${filesWithControls.size} files — the reader has stopped parsing`
  );
  const measured = candidates.filter((c) => c.width !== null || c.height !== null).length;
  assert.ok(
    measured / candidates.length >= MEASURED_SHARE,
    `the reader measured only ${measured} of ${candidates.length} candidates`
  );
  // MenuButton is the in-repo reference for what this project considers a correct control.
  const md = styleSheetEntries(read("components/MenuButton.tsx")).get("sizeStyles.md");
  assert.ok(md, "MenuButton no longer declares a md size");
  assert.deepEqual(declaredBox(md, TOUCH_TARGET_MIN), { width: null, height: 52 });
});

test("a box has to clear the floor in both dimensions, and only its own", () => {
  const box = (body: string) => declaredBox(body, TOUCH_TARGET_MIN);
  const at = (width: number | null, height: number | null) => ({ file: "x", line: 1, width, height });

  // A 200pt-wide control 20pt tall is a 20pt-tall control.
  assert.deepEqual(box("width: 200, height: 20"), { width: 200, height: 20 });
  assert.equal(measuresUp(at(200, 20)), false);
  assert.equal(measuresUp(at(44, 44)), true);
  // A width-only chip is ~30pt tall in landscape: the undeclared half is not a pass.
  assert.equal(measuresUp(at(null, 44)), false);
  assert.equal(measuresUp(at(44, null)), false);
  assert.equal(measuresUp(at(null, 20)), false);
  assert.equal(measuresUp(at(null, null)), false, "an undeclared box is a question, not a pass");

  // An offset is not a box.
  assert.deepEqual(box("height: 20, shadowOffset: { width: 44, height: 44 }"), {
    width: null,
    height: 20,
  });
  assert.deepEqual(box("minHeight: TOUCH_TARGET_MIN"), { width: null, height: 44 });
});

test("a size named by a constant the file declares reads as its value, under the floor too", () => {
  const seeded = new Map([
    [
      "components/Rows.tsx",
      `const ROW_H = 52;\nconst SHORT = 36;\nconst SUM = ROW_H + 4;\n` +
        `const styles = StyleSheet.create({ row: { minHeight: ROW_H, width: SHORT }, sum: { height: SUM } });\n` +
        `export const A = () => <Pressable style={styles.row} onPress={go} />;\n` +
        `export const B = () => <Pressable style={styles.sum} onPress={go} />;\n`,
    ],
  ]);
  const found = pressableBoxes([...seeded.keys()], (f) => seeded.get(f)!);
  assert.deepEqual(
    found.map((c) => [c.width, c.height]),
    [
      [36, 52],
      [null, null],
    ]
  );
  assert.equal(measuresUp(found[0]), false, "a constant under the floor is still under it");
});

test("a pressable cannot borrow a same-named style from a file it does not import", () => {
  const seeded = new Map([
    ["components/Big.tsx", `const styles = StyleSheet.create({ btn: { height: 60, width: 60 } });\n`],
    [
      "components/Small.tsx",
      `const styles = StyleSheet.create({ other: { height: 60 } });\n` +
        `export const S = () => <Pressable style={styles.btn} onPress={go} />;\n`,
    ],
  ]);
  const found = pressableBoxes([...seeded.keys()], (f) => seeded.get(f)!);
  assert.deepEqual(found, [{ file: "components/Small.tsx", line: 2, width: null, height: null }]);
});

test("hitSlop counts only in a file that never renders on web", () => {
  const tag = `export const S = () => <Pressable style={styles.btn} hitSlop={Spacing.sm} onPress={go} />;\n`;
  const sheet = `const styles = StyleSheet.create({ btn: { height: 36, width: 36 } });\n`;
  const files = ["components/A.tsx", "components/A.native.tsx", "components/A.ios.tsx", "components/A.android.tsx"];
  const found = pressableBoxes(files, () => sheet + tag);
  const grown = 36 + Spacing.sm * 2;
  assert.deepEqual(
    found.map((c) => [c.file, c.width, c.height]),
    [
      ["components/A.tsx", 36, 36],
      ["components/A.native.tsx", grown, grown],
      ["components/A.ios.tsx", grown, grown],
      ["components/A.android.tsx", grown, grown],
    ]
  );
});

test("a control nobody has ruled on fails, naming itself", () => {
  const seeded = new Map(scannedFiles(repoRoot).map((f) => [f, read(f)]));
  seeded.set(
    "components/Seeded.tsx",
    `const styles = StyleSheet.create({ tiny: { height: 20 } });\n` +
      `export const S = () => <Pressable style={styles.tiny} onPress={go} />;\n`
  );
  const found = pressableBoxes([...seeded.keys()], (f) => seeded.get(f)!).filter(
    (c) => c.file === "components/Seeded.tsx"
  );
  assert.deepEqual(found, [{ file: "components/Seeded.tsx", line: 2, width: null, height: 20 }]);
});

// A file already in a list is the case a plain per-file exemption gets wrong: it clears the
// file, and the next control added to it inherits the clearance.
test("a second control in a classified file is not absorbed by its entry", () => {
  const file = "components/table/settingsSheet.tsx";
  const seeded = new Map(scannedFiles(repoRoot).map((f) => [f, read(f)]));
  seeded.set(
    file,
    seeded.get(file)! + `\nexport const Extra = () => <Pressable style={sheetStyles.exitPressed} onPress={go} />;\n`
  );
  const before = pressableBoxes(scannedFiles(repoRoot), read).filter((c) => c.file === file).length;
  const after = pressableBoxes([...seeded.keys()], (f) => seeded.get(f)!).filter(
    (c) => c.file === file
  ).length;
  assert.equal(after, before + 1, "the scan counts nodes, so an extra one cannot hide behind an entry");
});

// Measured on web by tests/e2e/tapTargetsVotes.spec.ts; this pins that each vote takes the growth.
test("the votes grow their own box to the floor rather than borrow hitSlop", () => {
  const source = read("components/table/notices/netNotes.tsx");
  assert.doesNotMatch(source, /hitSlop=/,"react-native-web ignores hitSlop on a Pressable");
  assert.match(source, /style=\{pressDim\(reach\("roundVote", scale\)\)\}/);
  assert.match(source, /style=\{pressDim\(reach\("endMatchVote", scale\)\)\}/);
});

test("an invite row is a touch target in both orientations", () => {
  const source = read("app/(online)/room.tsx");
  assert.match(source, /const ROW_H = TOUCH_TARGET_MIN;/);
  assert.match(source, /inviteStyles\.row,\s*\{ height: ROW_H \}/);
});

// The settings sheet's exit, the rail's knobs and PASSA and GIOCA are rendered at their model's
// size in tests/native/tableWiring.test.tsx; what is left here is the model's own arithmetic.
test("physicalTouchTarget holds the HIG floor and grows past it", () => {
  // A touch target's floor is physical size, never `TOUCH_TARGET_MIN * s`: on
  // an iPhone SE the table's scale is 0.82, which would put a scaled knob at
  // 36pt.
  assert.equal(physicalTouchTarget(0.82), TOUCH_TARGET_MIN);
  assert.equal(physicalTouchTarget(1), TOUCH_TARGET_MIN);
  assert.ok(physicalTouchTarget(1.13) > TOUCH_TARGET_MIN);
});

// PASSA and GIOCA are the two most-pressed controls in the app, and the only
// ones whose box is a square that scales: `64 * s`, floored at 48pt physical.
test("actionBtnSize scales up and never falls below a thumb", () => {
  assert.equal(actionBtnSize(0.7), ACTION_BTN_FLOOR);
  assert.ok(actionBtnSize(0.82) > ACTION_BTN_FLOOR, "an iPhone SE's key is held at the floor rather than scaled");
  assert.equal(actionBtnSize(1), 64);
  assert.ok(actionBtnSize(2) > actionBtnSize(1), "the key does not grow with the table");
});
