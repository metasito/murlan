// tests/tooling/refusalFit.test.ts — why a move was refused is read whole where it is said, in every
// locale and window: its words, wrapped at the widths the served font gives them, end inside
// `TableLayout.refusal`. tableRects.test.ts holds that room clear of all else on the table.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadFont, shapeRun } from "../../scripts/build-text-metrics.mjs";
import { SUPPORTED_LOCALES, translate } from "../../shared/i18n.ts";
import { noticeBox } from "../../components/table/noticeModel.ts";
import { PLATE_BORDER } from "../../components/table/noticeWidth.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { PLAY_SPOKEN_KEYS } from "../../lib/table/playRefusal.ts";
import { INSETS } from "../helpers/tableMatrix.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { face, font } = await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Small.woff2")));
const em = (text: string) => shapeRun(font, text, false).reduce((sum, g) => sum + (g.advance ?? 0), 0) / face.upem;
const SPACE = em("a a") - 2 * em("a");
/** What snapping each glyph to a pixel may add to a line. */
const SNAPPED = 1.02;

const WINDOWS = [[568, 320], [640, 360], [667, 375], [740, 360], [844, 390], [932, 430], [1024, 768], [1112, 834], [1180, 820], [1440, 900]] as const;
const KEYS = [...Object.values(PLAY_SPOKEN_KEYS), "gameTable.passLeadHint", "gameTable.playA11ySpokenYouAreDone", "gameTable.playA11ySpokenNotYourTurn"] as const;
/** Windows whose room beside the top seat is too small over the widest pile: a phone 320 tall with a strip on either side. */
const SHORT = ["568x320 62/21/62", "568x320 24/48/0/48"];

test("a refusal's words end inside the room they are said in", () => {
  const over: string[] = [];
  const short = new Set<string>();
  for (const [width, height] of WINDOWS)
    for (const [inset, insets] of Object.entries(INSETS)) {
      const { scale, refusal } = tableLayout({ width, height, insets });
      for (const [where, room] of Object.entries(refusal)) {
        const box = noticeBox("rejectFloat", scale, room.w);
        const inside = Math.min(room.w, box.maxWidth!) - 2 * (box.padX + PLATE_BORDER) - box.dot - box.gap;
        for (const locale of SUPPORTED_LOCALES)
          for (const key of KEYS) {
            const words = translate(locale, key, { card: translate(locale, "cards.nameFormat", { rank: "10", suit: "♦" }) }).split(" ");
            const wide = (word: string) => (em(word) * box.fontSize + word.length * box.tracking) * SNAPPED;
            let [lines, x] = [1, 0];
            for (const word of words) {
              const next = x === 0 ? wide(word) : x + SPACE * box.fontSize + wide(word);
              if (next > inside && x > 0) [lines, x] = [lines + 1, wide(word)];
              else x = next;
              assert.ok(wide(word) <= inside, `"${word}" is wider than its line at ${width}x${height} ${inset}`);
            }
            const h = Math.max(box.minHeight ?? 0, lines * box.lineHeight! + 2 * (box.padY + PLATE_BORDER));
            const at = `${width}x${height} ${inset}`;
            if (lines <= box.lines && h <= room.h) continue;
            if (SHORT.includes(at) && where === "under" && lines <= box.lines) short.add(at);
            else over.push(`${at} ${locale} ${where}: ${lines} lines, ${h.toFixed(1)} of ${room.h.toFixed(1)}: ${words.join(" ")}`);
          }
      }
    }
  assert.deepEqual(over, []);
  assert.deepEqual([...short].sort(), [...SHORT].sort(), "one of these fits by now: take it out");
});
