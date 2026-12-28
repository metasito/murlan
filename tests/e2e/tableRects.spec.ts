// tests/e2e/tableRects.spec.ts — the table is drawn where `tableRects` says, on the viewports, safe
// areas and languages the pure property test walks. The pure test cannot see flexbox; this is what
// ties the solver to it. The limit, side-seat and online cases are tableRectsLimits.spec.ts, split
// off so neither file is over one shard's budget.
import { test } from "./fixtures";
import { DEAL_SIZE, offlineSave } from "./helpers/offlineSeed";
import { PHONES } from "./helpers/phones";
import { INSETS } from "../helpers/phoneTable";
import { check, open, turnTo } from "./helpers/tableRectsCheck";
import { captureGameState, captureStateById, type CaptureState } from "../../lib/captureStates";
import type { Locale } from "../../shared/i18n";
import { gameTable, TABLETS } from "../helpers/tableScenes";

const VIEWPORTS = [...PHONES, ...TABLETS];
const PHONE_INSETS = Object.entries(INSETS);
const LOCALES: readonly Locale[] = ["it", "en", "sq"];
const STATES: readonly CaptureState[] = ["held", "pile-right", "bomb-landed"].map((id) => captureStateById(id)!);

/** Each viewport takes one state in each language, so the nine pages between them draw every state in every language. */
for (const [i, locale] of LOCALES.entries())
  for (const [c, capture] of STATES.entries()) {
    const drawnOn = VIEWPORTS.map((vp, v) => ({ vp, inset: PHONES.some((p) => p.name === vp.name) ? PHONE_INSETS[(i + v) % PHONE_INSETS.length] : PHONE_INSETS[0], v })).filter(({ v }) => (i + v) % STATES.length === c);
    test(`the table is drawn in the solver's rects: ${locale}, ${capture.id}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const save = offlineSave({ seats: capture.playerCount, hand: DEAL_SIZE[capture.playerCount], turn: capture.turn });
      await page.setViewportSize({ width: drawnOn[0].vp.width, height: drawnOn[0].vp.height });
      await open(page, baseURL!, { ...save, gameState: captureGameState(capture) }, locale, drawnOn[0].inset[1]);
      for (const { vp, inset: [name, insets] } of drawnOn) {
        await turnTo(page, vp, insets);
        await check(page, `${vp.name}, ${name}, ${locale}, ${capture.id}`, vp, insets, locale, gameTable(captureGameState(capture)));
      }
    });
  }
