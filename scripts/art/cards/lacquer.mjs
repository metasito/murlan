// The marks of a card's face as one sheet of cells, each at the size a face 64 units wide gives it. Run by itself it draws
// the sheet flat, for lacquer.py to raise and light:
//
//   node scripts/art/cards/lacquer.mjs <marks.png>
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { CARD_H, CARD_W, faceMarks, jokerIndex, jokerPath, jokerStarPath, rankMark, rankPath, suitMarksPath } from "../../../components/cardFaceModel.ts";

const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CanvasKitInit = skiaRequire("canvaskit-wasm/bin/full/canvaskit.js");
export const CK = await CanvasKitInit({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

export const [FACE_W, FACE_H] = [CARD_W(1), CARD_H(1)];
/** Pixels a unit, the side of a cell in units, and the sheet in cells. */
export const SHEET = { px: 11, cell: 30, across: 6, down: 5 };

export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const SUITS = ["spades", "hearts", "diamonds", "clubs"];
/** The word takes two cells, one over the other. */
const WORD = { col: SHEET.across - 1, row: SHEET.down - 2 };
const ORDER = [
  ...RANKS.map((rank) => `rank_${rank}`),
  ...SUITS.flatMap((suit) => [`index_${suit}`, `pip_${suit}`, `turned_${suit}`]),
  "star_filled",
  "star_open",
];
if (ORDER.length > SHEET.across * SHEET.down - 2) throw new Error("the sheet has too few cells");
const spots = Array.from({ length: SHEET.across * SHEET.down }, (_, i) => ({ col: i % SHEET.across, row: Math.floor(i / SHEET.across) })).filter(
  ({ col, row }) => col !== WORD.col || row < WORD.row
);

/** Each cell's middle on the sheet and its height, in units. A mark lies in it by its own middle. */
export function cellOf(name) {
  if (name === "word") return { x: (WORD.col + 0.5) * SHEET.cell, y: (WORD.row + 1) * SHEET.cell, h: 2 * SHEET.cell };
  const { col, row } = spots[ORDER.indexOf(name)];
  return { x: (col + 0.5) * SHEET.cell, y: (row + 0.5) * SHEET.cell, h: SHEET.cell };
}

/** Every mark of a face: its cell, its middle on the face and its outline there, in units. */
export function marksOf(rank, suit) {
  if (!suit) {
    const { word, starSize, starY } = jokerIndex(FACE_W, FACE_H);
    const filled = rank === "joker_colored";
    return [
      { cell: "word", x: word.x, y: word.y, d: jokerPath(FACE_W, FACE_H) },
      { cell: filled ? "star_filled" : "star_open", x: word.x, y: starY, d: jokerStarPath(word.x, starY, starSize, filled) },
    ];
  }
  const [index, ...pips] = faceMarks(rank, FACE_W, FACE_H);
  return [
    { cell: `rank_${rank}`, ...rankMark(FACE_W, FACE_H), d: rankPath(rank, FACE_W, FACE_H) },
    { cell: `index_${suit}`, ...index, d: suitMarksPath(suit, [index]) },
    ...pips.map((pip) => ({ cell: `${pip.flipped ? "turned" : "pip"}_${suit}`, ...pip, d: suitMarksPath(suit, [pip]) })),
  ];
}

/** Every mark in its cell, white on black. */
export function drawSheet() {
  const { px, cell, across, down } = SHEET;
  const surface = CK.MakeSurface(across * cell * px, down * cell * px);
  const canvas = surface.getCanvas();
  canvas.clear(CK.BLACK);
  canvas.scale(px, px);
  const white = new CK.Paint();
  white.setAntiAlias(true);
  white.setColor(CK.WHITE);
  const drawn = new Set();
  for (const mark of [...SUITS.flatMap((suit) => RANKS.flatMap((rank) => marksOf(rank, suit))), ...marksOf("joker_colored"), ...marksOf("joker_bw")]) {
    if (drawn.has(mark.cell)) continue;
    drawn.add(mark.cell);
    const to = cellOf(mark.cell);
    canvas.save();
    canvas.translate(to.x - mark.x, to.y - mark.y);
    canvas.drawPath(CK.Path.MakeFromSVGString(mark.d), white);
    canvas.restore();
  }
  return surface.makeImageSnapshot();
}

if (process.argv[1]?.endsWith("lacquer.mjs")) writeFileSync(process.argv[2], drawSheet().encodeToBytes(CK.ImageFormat.PNG, 100));
