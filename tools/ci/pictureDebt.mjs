/**
 * Pictures drawn larger than they ship, named as debt: `node tools/ci/pictureDebt.mjs` fails when a
 * listed picture shrinks below the pixels the measurement found, vanishes, or reaches the size it
 * wants while still listed. The count below makes any change to the list review-visible; it is
 * not a mechanical shrinking ratchet, since list and count can rise together in one diff. Sizes are the measurement in
 * docs/research/2026-12-25-picture-resolution/REPORT.md (its phones/tablets/1440 column is `wanted`);
 * a picture not listed here is held by that measurement, not by this list, and a new short picture
 * is added here with its measurement in the same change that ships it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

/** @typedef {{ file: string, ships: readonly [number, number], wanted: readonly [number, number] }} PictureDebt */
/** @type {(file: string, ships: [number, number], wanted: [number, number]) => PictureDebt} */
const debt = (file, ships, wanted) => ({ file, ships, wanted });

/** How many pictures the debt names. Paying one off lowers this in the same change; raising it is a review-visible decision. */
export const PICTURE_DEBT_COUNT = 20;

export const PICTURE_DEBT = [
  debt("assets/images/home/room_online.webp", [2532, 1170], [4303, 1989]),
  debt("assets/images/home/room_bots.webp", [2532, 1170], [4303, 1989]),
  debt("assets/images/home/room_friends.webp", [2532, 1170], [4303, 1989]),
  debt("assets/images/home/room_passAndPlay.webp", [2532, 1170], [4303, 1989]),
  debt("assets/images/home/large/room_online.webp", [4096, 1893], [6710, 3101]),
  debt("assets/images/home/large/room_bots.webp", [4096, 1893], [6710, 3101]),
  debt("assets/images/home/large/room_friends.webp", [4096, 1893], [6710, 3101]),
  debt("assets/images/home/large/room_passAndPlay.webp", [4096, 1893], [6710, 3101]),
  debt("assets/images/table/sharp/tall_blu.webp", [1760, 3520], [2860, 5720]),
  debt("assets/images/table/sharp/tall_bordeaux.webp", [1760, 3520], [2860, 5720]),
  debt("assets/images/table/sharp/tall_notte.webp", [1760, 3520], [2860, 5720]),
  debt("assets/images/table/sharp/tall_petrolio.webp", [1760, 3520], [2860, 5720]),
  debt("assets/images/table/sharp/tall_rosso.webp", [1760, 3520], [2860, 5720]),
  debt("assets/images/table/sharp/tall_verde.webp", [1760, 3520], [2860, 5720]),
  debt("assets/images/table/cloth_blu.webp", [2000, 1760], [3200, 2816]),
  debt("assets/images/table/cloth_bordeaux.webp", [2000, 1760], [3200, 2816]),
  debt("assets/images/table/cloth_notte.webp", [2000, 1760], [3200, 2816]),
  debt("assets/images/table/cloth_petrolio.webp", [2000, 1760], [3200, 2816]),
  debt("assets/images/table/cloth_rosso.webp", [2000, 1760], [3200, 2816]),
  debt("assets/images/table/cloth_verde.webp", [2000, 1760], [3200, 2816]),
];

/** A webp or png file's pixel size, from its header alone. @param {Buffer} bytes @returns {[number, number]} */
export function dimensionsOf(bytes) {
  if (bytes.length >= 24 && bytes.toString("ascii", 1, 4) === "PNG") {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const kind = bytes.toString("ascii", 12, 16);
    if (kind === "VP8X") return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
    if (kind === "VP8L") {
      const bits = bytes.readUInt32LE(21);
      return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
    }
    if (kind === "VP8 ") return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  }
  throw new Error("no dimensions in this file's header: it is neither webp nor png");
}

/**
 * Every way the debt list and the files disagree; empty when the debt stands as measured.
 * @param {PictureDebt[]} entries @param {(file: string) => Buffer} read @returns {string[]}
 */
export function debtProblems(entries, read) {
  if (entries.length === 0) return ["the picture debt list is empty: it has stopped looking"];
  const problems = [];
  for (const { file, ships, wanted } of entries) {
    let size;
    try {
      size = dimensionsOf(read(file));
    } catch {
      problems.push(`${file} is missing or unreadable, and the debt list still names it`);
      continue;
    }
    if (size[0] >= wanted[0] && size[1] >= wanted[1]) {
      problems.push(`${file} ships ${size.join("x")}, the ${wanted.join("x")} it wanted: remove it from the debt list`);
    } else if (size[0] < ships[0] || size[1] < ships[1]) {
      problems.push(`${file} ships ${size.join("x")}, under the ${ships.join("x")} the measurement found`);
    }
  }
  return problems;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const problems = debtProblems(PICTURE_DEBT, (file) => readFileSync(path.join(root, file)));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`${PICTURE_DEBT.length} pictures still ship short of the size they are drawn at (docs/research/2026-12-25-picture-resolution/REPORT.md).`);
}
