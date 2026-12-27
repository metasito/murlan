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
export const PICTURE_DEBT_COUNT = 70;

export const PICTURE_DEBT = [
  debt("assets/images/room/person_horns.webp", [312, 421], [765, 1033]),
  debt("assets/images/room/person_crown.webp", [312, 421], [568, 766]),
  debt("assets/images/room/bot_crown.webp", [312, 421], [568, 766]),
  debt("assets/images/room/bot_nightcap.webp", [312, 421], [568, 766]),
  debt("assets/images/room/bot_cone.webp", [312, 421], [568, 766]),
  debt("assets/images/room/person_nightcap.webp", [312, 421], [452, 610]),
  debt("assets/images/room/person_topper.webp", [312, 421], [452, 610]),
  debt("assets/images/room/person_cone.webp", [312, 421], [452, 610]),
  debt("assets/images/room/frame.webp", [420, 576], [800, 1096]),
  debt("assets/images/home/front_online.webp", [605, 829], [1006, 1378]),
  debt("assets/images/home/front_bots.webp", [605, 829], [1006, 1378]),
  debt("assets/images/home/front_friends.webp", [605, 829], [890, 1219]),
  debt("assets/images/home/front_passAndPlay.webp", [605, 829], [890, 1219]),
  debt("assets/images/home/wait_friends.webp", [605, 829], [890, 1219]),
  debt("assets/images/home/wait_passAndPlay.webp", [605, 829], [890, 1219]),
  debt("assets/images/home/wait_online.webp", [605, 829], [789, 1081]),
  debt("assets/images/home/wait_bots.webp", [605, 829], [789, 1081]),
  debt("assets/images/home/object_online.webp", [475, 436], [789, 724]),
  debt("assets/images/home/object_bots.webp", [543, 745], [797, 1093]),
  debt("assets/images/home/opening.webp", [926, 1149], [1630, 2023]),
  debt("assets/images/home/room_online.webp", [2532, 1170], [6710, 3101]),
  debt("assets/images/home/room_bots.webp", [2532, 1170], [6710, 3101]),
  debt("assets/images/home/room_friends.webp", [2532, 1170], [6710, 3101]),
  debt("assets/images/home/room_passAndPlay.webp", [2532, 1170], [6710, 3101]),
  debt("assets/images/table/bust_right.webp", [300, 348], [489, 568]),
  debt("assets/images/table/bot_cone.webp", [300, 348], [487, 565]),
  debt("assets/images/medals/gold.webp", [168, 168], [238, 238]),
  debt("assets/images/room/suit_club.webp", [168, 168], [232, 232]),
  debt("assets/images/room/suit_diamond.webp", [168, 168], [232, 232]),
  debt("assets/images/room/suit_heart.webp", [168, 168], [232, 232]),
  debt("assets/images/room/suit_spade.webp", [168, 168], [232, 232]),
  debt("assets/images/room/bots_mid.webp", [1950, 1344], [2995, 2064]),
  debt("assets/images/room/bots_tall.webp", [1170, 2527], [2064, 4458]),
  debt("assets/images/room/bots_wide.webp", [2532, 1208], [3203, 1529]),
  debt("assets/images/room/friends_mid.webp", [1950, 1344], [2995, 2064]),
  debt("assets/images/room/friends_tall.webp", [1170, 2527], [2064, 4458]),
  debt("assets/images/room/friends_wide.webp", [2532, 1208], [3203, 1529]),
  debt("assets/images/room/online_mid.webp", [1950, 1344], [2995, 2064]),
  debt("assets/images/room/online_tall.webp", [1170, 2527], [2064, 4458]),
  debt("assets/images/room/online_wide.webp", [2532, 1208], [3203, 1529]),
  debt("assets/images/room/passAndPlay_mid.webp", [1950, 1344], [2995, 2064]),
  debt("assets/images/room/passAndPlay_tall.webp", [1170, 2527], [2064, 4458]),
  debt("assets/images/room/passAndPlay_wide.webp", [2532, 1208], [3203, 1529]),
  debt("assets/images/table/bomb_en.webp", [325, 156], [508, 244]),
  debt("assets/images/table/bomb_it.webp", [400, 156], [626, 244]),
  debt("assets/images/table/bomb_sq.webp", [512, 156], [801, 244]),
  debt("assets/images/table/bot_topper.webp", [300, 348], [487, 565]),
  debt("assets/images/table/bust_left.webp", [300, 348], [489, 568]),
  debt("assets/images/table/bust_top.webp", [300, 348], [489, 568]),
  debt("assets/images/table/royal_en.webp", [862, 156], [1348, 244]),
  debt("assets/images/table/royal_it.webp", [655, 156], [1024, 244]),
  debt("assets/images/table/royal_sq.webp", [981, 156], [1534, 244]),
  debt("assets/images/table/run_7.webp", [130, 156], [203, 244]),
  debt("assets/images/table/run_8.webp", [145, 156], [227, 244]),
  debt("assets/images/table/run_9.webp", [146, 156], [228, 244]),
  debt("assets/images/table/run_en10.webp", [949, 156], [1484, 244]),
  debt("assets/images/table/run_en11.webp", [910, 156], [1423, 244]),
  debt("assets/images/table/run_en12.webp", [936, 156], [1464, 244]),
  debt("assets/images/table/run_en13.webp", [939, 156], [1469, 244]),
  debt("assets/images/table/run_it10.webp", [682, 156], [1067, 244]),
  debt("assets/images/table/run_it11.webp", [642, 156], [1004, 244]),
  debt("assets/images/table/run_it12.webp", [670, 156], [1048, 244]),
  debt("assets/images/table/run_it13.webp", [673, 156], [1053, 244]),
  debt("assets/images/table/run_sq10.webp", [748, 156], [1170, 244]),
  debt("assets/images/table/run_sq11.webp", [713, 156], [1115, 244]),
  debt("assets/images/table/run_sq12.webp", [737, 156], [1153, 244]),
  debt("assets/images/table/run_sq13.webp", [739, 156], [1156, 244]),
  debt("assets/images/table/won_en.webp", [546, 160], [682, 200]),
  debt("assets/images/table/won_it.webp", [583, 160], [729, 200]),
  debt("assets/images/table/won_sq.webp", [408, 160], [510, 200]),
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
