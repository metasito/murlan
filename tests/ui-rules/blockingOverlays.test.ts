// tests/ui-rules/blockingOverlays.test.ts — an absolutely positioned view covers pixels
// and nothing else: it takes nothing out of the tab order or out of the
// accessibility tree, so every control it hides stays reachable behind it.
//
// React Native's <Modal> is what buys the focus trap, Escape and aria-modal —
// react-native-web ships all three (exports/Modal/ModalFocusTrap.js,
// ModalContent.js). Every blocking layer in the game must use one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  blankComments,
  coversNothing,
  fullBleedAccessors,
  fullBleedNodes,
  scannedFiles,
} from "../helpers/sourceScan.ts";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Every layer that covers the table, with a string from the overlay's own body
 * — an `<AppModal>` somewhere else in the same file says nothing about this one.
 */
const BLOCKING_OVERLAYS: [string, string][] = [
  ["components/ConfirmDialog.tsx", "onBackdropPress="],
  ["components/PlayerMenu.tsx", "onBackdropPress="],
  ["components/SettingsModal.tsx", "<PageRoom"],
  ["components/ErrorFallback.tsx", "styles.modalOverlay"],
  ["components/SessionReplacedNotice.tsx", "<TerminalNotice"],
  ["components/rooms/InviteSheet.tsx", "onBackdropPress="],
  ["components/AccountDialogs.tsx", "onBackdropPress="],
  ["components/screens/RankingScreen.tsx", "onBackdropPress="],
];

/**
 * Full-bleed nodes that cover something other than the table, one entry per file with how
 * many of them it holds. The count is the point: a file named here would otherwise absorb
 * the next blocking layer added to it silently, which is the curated list's blind spot one
 * level up.
 */
const NOT_A_BLOCKER: [string, number, string][] = [
  ["components/TeamMark.tsx", 1, "a figure's team ring, absolute within that figure's own box: it takes no touch, and the figure is what a tap reaches"],
  ["components/GameTable.tsx", 10, "the room standing up over a table that is being left, which takes no touch and is gone with it; the box-none layers of the table's one line and of the slab over its cloth, each no wider or higher than what it holds to press; the table's picture and its lights, which a landing dips, at the back of the felt's own layer; the game itself at Layer.table, over the felt it is dealt on — the whole table rather than a layer across it; the score pill's box-none layer, which takes no touch and holds only the pill and, under a match's end, the room that covers it; the match board's box-none layer over that room; the rail's box-none layer, which takes no touch and holds only the rail, greyed with the table; and, within the hand's own row, the box-none layers in which Passa and Gioca fade in as the table arrives, each holding only its key"],
  ["components/ModalBanner.tsx", 1, "the box-none layer a Modal's banner stands in, for Android's gestures: it takes no touch itself, and holds only the banner"],
  ["components/table/ExchangeSlab.tsx", 3, "what beats at a refused card, and what a pass lands in and closes in, all within a layer that takes no touch"],
  ["components/table/MatchStopped.tsx", 1, "a page of its own: the table it was played on is gone"],
  ["components/table/scorePill.tsx", 2, "the pill's press target and its open panel, each absolute within its own box, never the table"],
  ["components/table/chrome.tsx", 1, "the rail is a fixed-width strip down one edge: full-height, never full-screen, and the table is laid out beside it"],
  ["components/table/seats.tsx", 2, "a seat's medal and figure, and the box its moves are made in, each absolute within that seat's own box: it takes no touch, and the seat is what a tap reaches"],
  ["components/table/miniTable.tsx", 1, "the two hands over the small table of the rotate prompt, inside that picture's own box"],
  ["components/table/moodLight.tsx", 2, "light held on the cloth and the rim at a seat, in the felt's own layer under every card, inside a view that takes no touch"],
  ["components/table/tablePicture.tsx", 1, "the room and the cloth, under everything on the table: there is nothing beneath it to withdraw"],
  ["components/table/wall.tsx", 3, "the wall of a room lying down into its table: the wall, the floor and the dark at its far end, within a layer that takes no touch and is gone before the first card lands"],
  ["app/index.tsx", 4, "home itself over its room: the box-none layer all of it steps back in under a banner; the logo, the words, the button and the links in another, the one inside it that arrives after the opening, and the links' own, which drops out of sight with them"],
  ["components/HomeBackdrop.tsx", 2, "the picture behind home and the layer that brings it nearer, inside one that takes no touch and is drawn under everything else"],
  ["components/tutorial/TutorialStage.tsx", 2, "the lesson's own table, which is the screen itself, and the layer of its cards, none of which takes a touch"],
  ["components/LookTable.tsx", 1, "the room the chosen back lies in, behind every choice and out of every touch"],
  ["components/LookPicker.tsx", 4, "the room the choices are placed in, which takes no touch of its own; and a band of a cloth's sample, absolute within that sample's own box"],
  ["components/parts/OwnCard.tsx", 4, "a card's two sides and what is on its back, each absolute within that card's own box"],
  ["components/parts/Figure.tsx", 1, "the first letter of a name where its picture did not come, absolute within that figure's own box"],
  ["components/table/menuGlyph.tsx", 2, "the menu key's cross and the bars it turns through, over its own icon inside the key, which takes no touch"],
  ["components/table/playWord.tsx", 1, "the bomb's word in letters where its picture did not come, absolute within the word's own box, which takes no touch"],
  ["components/OneCard.tsx", 1, "the figure's half of a page's one card, absolute within that half's own box, which takes no touch"],
  ["components/parts/Portrait.tsx", 1, "a portrait's frame, absolute within that portrait's own box"],
  ["components/rooms/FlyingRoom.tsx", 1, "the room home draws while the camera flies into it: hidden and out of reach before and after, and for those 640 ms the screen itself, home's own parts having flown out of sight"],
  ["components/rooms/Seats.tsx", 4, "a seat's words and its figure's double, each absolute within that seat's own box; and the box-none layer the label stands in"],
  ["components/rooms/leaving.tsx", 2, "the box-none layer that takes a room's keys away before its table opens, and the one all its things come back in once that table is left"],
  ["components/rooms/Opening.tsx", 1, "the inside of the front card, opening in it as the camera comes: it takes no touch"],
  ["components/rooms/TableRoom.tsx", 1, "the box-none layer its three tracks stand in"],
  ["components/rooms/RoomStage.tsx", 2, "the room itself, a screen rather than a layer over one; and the button's earlier words, absolute within its own box"],
  ["components/rooms/Places.tsx", 2, "a place's hollow and the portrait in one, each absolute within that place's own box"],
  ["components/screens/WaitingRoomScreen.tsx", 3, "the box-none layer the waiting room's things stand in; and, each absolute within the code's own board, the word that it is copied and the press that copies it"],
  ["components/HomeCards.tsx", 8, "home's hand of cards: the hidden, pointer-transparent layer they are drawn in, the box-none one that holds their targets, and a card's own object, dimming, name and the portrait of who invites the player, each absolute within that card"],
  ["components/table/ExchangeLegs.tsx", 4, "a exchanged card's face and back, each absolute within that card's own box; the pointer-transparent layer the cards and tags ride on; and the overlay's root, which takes no touch except in a device e2e build, where it takes the one tap exchange-phase.yaml releases it with"],
  ["components/table/settingsSheet.tsx", 1, "the sheet's clip, a box-none layer from the rail's edge that takes no touch and holds only the sheet, so its slide never passes over the knob"],
  ["app/(online)/game.tsx", 1,'the overlay layer itself is pointerEvents="box-none" — it takes no touch and holds no content, only the overlays that do'],
];

/**
 * Blocking layers that must not be Modals, each with the properties it carries instead of
 * the ones a Modal would have brought. A property here is a call site, not a promise — but
 * it can only say the layer is wired, never that the wiring is right. What the veil
 * actually withdraws is `tests/native/tableCoveredVeil.test.tsx`'s job.
 */
const NON_MODAL_OVERLAYS: [string, number, string, string, [string, RegExp][]][] = [
  [
    "components/table/rotateOverlay.tsx",
    1,
    "portraitOverlayStyles.overlay",
    "a presented Modal held back the layout that would have lifted it, and the table stayed covered (#1378); " +
      "the table veils itself behind the cover (`tests/native/tableRelocksAfterEntry.test.tsx`)",
    [
      ["hides its siblings from VoiceOver", /portraitOverlayStyles\.overlay\b[^>]* accessibilityViewIsModal=\{up\}/],
      ["names itself", /a11yGroup\(`\$\{title\}/],
    ],
  ],
  [
    "components/Opening.tsx",
    1,
    "styles.over",
    "the opening holds nothing to focus and leaves on its own clock, and a Modal's native window would hold the screen " +
      "under it back from the launch it is meant to cover",
    [
      ["is unreachable rather than landed on", /testID="opening"[\s\S]{0,240}\{\.\.\.a11yHidden\(\)\}/],
      ["is ended by a tap", /onResponderRelease=\{\(\) => leave\(true\)\}/],
      ["is ended by any key", /addEventListener\("keydown", skip\)/],
      ["gives up on a film that has not arrived", /setTimeout\(giveUp, LOAD_MS\)/],
      ["takes no touch once home is handed over", /pointerEvents=\{covered \? "auto" : "none"\}/],
    ],
  ],
  [
    "components/table/settingsSheet.tsx",
    2,
    'testID="settings-veil"',
    "two halves, over the table and over the strip under the rail knob that opened it, which stays above both: the knob is the sheet's own close control (#195)",
    [
      ["traps focus", /useFocusTrap\(/],
      ["answers Escape", /useEscapeToClose\(/],
      ["answers the Android back gesture", /useBackToClose\(/],
      ["is announced as a dialog", /a11yDialog\(/],
    ],
  ],
  [
    "components/table/whoStarts.tsx",
    1,
    'testID="start-reason-gate"',
    "there is nothing inside it to focus and nothing to answer: it holds the table for one " +
      "reading and then leaves on its own clock, and a Modal would put a focus trap around a " +
      "surface whose only interaction is a tap anywhere to be rid of it",
    [
      [
        "is unreachable rather than landed on",
        /testID="start-reason-gate"[\s\S]{0,240}\{\.\.\.a11yHidden\(\)\}/,
      ],
      ["announces itself as an alert instead", /<A11yStatus[\s\S]{0,160}role="alert"/],
      [
        "releases the table on a reading budget rather than a guessed delay",
        /setTimeout\(\(\) => doneRef\.current\(\), OPENING_NOTICE_MS\)/,
      ],
    ],
  ],
];

/**
 * Layers that do cover a screen and do not trap focus. Listed rather than fixed here, each
 * against the issue that owns it: a reader behind one of these can still reach the controls
 * underneath. Adding to this list is how the debt stays visible — a new untrapped layer
 * cannot land without naming itself here. Empty is the goal, not the invariant.
 */
const UNTRAPPED: [string, number, string][] = [];

/** Every full-bleed node that could cover something, by file. */
export function candidatesByFile(files: string[], read: (rel: string) => string): Map<string, string[]> {
  const sources = new Map(files.map((f) => [f, blankComments(read(f))]));
  // A style sheet and the node wearing it need not share a file, so an accessor declared
  // anywhere is offered to every file that names its object.
  const declaredIn = new Map<string, string>();
  for (const [file, source] of sources) {
    for (const accessor of fullBleedAccessors(source)) declaredIn.set(accessor, file);
  }
  const found = new Map<string, string[]>();
  for (const [file, source] of sources) {
    const imported = [...declaredIn]
      .filter(
        ([accessor, from]) =>
          from !== file && new RegExp(String.raw`\b${accessor.split(".")[0]}\b`).test(source)
      )
      .map(([accessor]) => accessor);
    const covering = fullBleedNodes(source, imported).filter((tag) => !coversNothing(tag));
    if (covering.length) found.set(file, covering);
  }
  return found;
}

/** The text of every `<AppModal …>…</AppModal>` in `source`, nesting-aware. */
export function modalBodies(source: string): string[] {
  const out: string[] = [];
  const TAG = "<AppModal";
  for (let at = source.indexOf(TAG); at !== -1; at = source.indexOf(TAG, at + 1)) {
    if (/[A-Za-z0-9_]/.test(source[at + TAG.length] ?? "")) continue;
    const close = source.indexOf("</AppModal>", at);
    if (close !== -1) out.push(source.slice(at, close));
  }
  return out;
}

// The scan does not decide what a layer covers — it cannot, from source. It only refuses a
// candidate nobody has classified, so forgetting one is a red build rather than a silent
// hole. #337 added `components/table/chrome.tsx` to the curated list by hand; nothing would
// have noticed if the person adding the layer had not remembered.
test("every full-bleed layer has been classified by a human", () => {
  const candidates = candidatesByFile(scannedFiles(repoRoot), (rel) =>
    readFileSync(path.join(repoRoot, rel), "utf8")
  );
  const count = (list: [string, number, ...unknown[]][], file: string) =>
    list.filter(([f]) => f === file).reduce((n, [, c]) => n + c, 0);

  const unclassified: string[] = [];
  for (const [file, tags] of candidates) {
    const claimed =
      BLOCKING_OVERLAYS.filter(([f]) => f === file).length +
      count(NOT_A_BLOCKER, file) +
      count(NON_MODAL_OVERLAYS, file) +
      count(UNTRAPPED, file);
    if (claimed === tags.length) continue;
    const shown = tags.map((t) => `      ${t.replace(/\s+/g, " ").slice(0, 110)}`);
    unclassified.push(
      [`${file}: ${tags.length} full-bleed node(s), ${claimed} classified`, ...shown].join("\n")
    );
  }

  assert.deepEqual(
    unclassified,
    [],
    "classify each of these into BLOCKING_OVERLAYS, NOT_A_BLOCKER, NON_MODAL_OVERLAYS or UNTRAPPED " +
      `— a layer nobody has ruled on is a layer nobody has checked:\n  ${unclassified.join("\n  ")}`
  );
});

test("the classification lists name files that still exist and still qualify", () => {
  const candidates = candidatesByFile(scannedFiles(repoRoot), (rel) =>
    readFileSync(path.join(repoRoot, rel), "utf8")
  );
  const stale = [...NOT_A_BLOCKER, ...NON_MODAL_OVERLAYS, ...UNTRAPPED]
    .map(([file]) => file)
    .filter((file) => !candidates.has(file));
  assert.deepEqual(stale, [], `no longer full-bleed, so drop the entry: ${stale.join(", ")}`);
});

test("every blocking overlay is inside a real modal", () => {
  const offenders = BLOCKING_OVERLAYS.filter(([rel, marker]) => {
    const source = blankComments(readFileSync(path.join(repoRoot, rel), "utf8"));
    return !modalBodies(source).some((body) => body.includes(marker));
  }).map(([rel, marker]) => `${rel} (${marker})`);

  assert.deepEqual(
    offenders,
    [],
    `these cover the table without trapping focus: ${offenders.join(", ")}`
  );
});

// A <Modal> with no onRequestClose swallows Escape and the Android back
// gesture. Each of these answers it — inertly where the overlay is a gate the
// player has to pass through, which the source says at the call site.
test("every blocking overlay answers a close request and names itself", () => {
  const offenders: string[] = [];
  for (const [rel, marker] of BLOCKING_OVERLAYS) {
    const source = blankComments(readFileSync(path.join(repoRoot, rel), "utf8"));
    for (const body of modalBodies(source)) {
      if (!body.includes(marker)) continue;
      if (!/onRequestClose=/.test(body)) offenders.push(`${rel} (${marker}): no close handler`);
      // aria-modal with no name announces as an unnamed dialog. `a11yGroup`
      // carries the label as its argument, so the prop is not written out.
      if (!/accessibilityLabel=|a11yGroup\(/.test(body)) {
        offenders.push(`${rel} (${marker}): unnamed`);
      }
    }
  }
  assert.deepEqual(offenders, [], offenders.join(", "));
});

test("the scanner reads one modal at a time", () => {
  assert.deepEqual(modalBodies("<AppModal a>x</AppModal>\n<AppModal b>y</AppModal>"), [
    "<AppModal a>x",
    "<AppModal b>y",
  ]);
  assert.deepEqual(modalBodies("<AppModalContent>x</AppModalContent>"), []);
});

for (const [rel, , marker, why, properties] of NON_MODAL_OVERLAYS) {
  test(`${rel} covers a screen on a non-modal layer's own terms`, () => {
    const source = blankComments(readFileSync(path.join(repoRoot, rel), "utf8"));
    // This list asserts an absence, so a marker that no longer matches anything
    // would satisfy it silently — the opposite failure mode to BLOCKING_OVERLAYS.
    assert.ok(source.includes(marker), `${rel}: nothing in the source matches ${marker}`);
    assert.ok(
      !modalBodies(source).some((body) => body.includes(marker)),
      `${rel} (${marker}) is inside a Modal now, so it belongs in BLOCKING_OVERLAYS`
    );
    const missing = properties.filter(([, re]) => !re.test(source)).map(([what]) => what);
    assert.deepEqual(missing, [], `${rel} no longer ${missing.join(", nor ")} — ${why}`);
  });
}
