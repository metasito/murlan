// tests/tooling/bannerTextFit.test.ts — the notification banner stands beside the across seat only
// where that leaves its text room, and otherwise where it always stood.
//
// The longest copy a banner carries is the away summary: its title on one line, its message (every
// part present, built by the app's own `awayMessage`) in the two lines the banner allows. Measured
// in `TEXT_METRICS`; `components/bannerFit.ts` says how.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tableLayout } from "../../components/tableLayout.ts";
import { bannerPlace } from "../../components/tableFrame.ts";
import { BANNER_CHROME_W, BANNER_MIN_W, BANNER_TEXT_MIN, awayFits } from "../../components/bannerFit.ts";
import { SUPPORTED_LOCALES } from "../../shared/i18n.ts";
import { PHONES } from "../e2e/helpers/phones.ts";

for (const phone of PHONES) {
  test(`${phone.name}: the banner is beside the across seat only where its text fits there`, () => {
    const layout = tableLayout({ width: phone.width, height: phone.height, insets: { top: 0, left: 47, right: 34, bottom: 0 } });
    const place = bannerPlace(layout, 0, BANNER_MIN_W);
    const room = phone.width - layout.bannerBeside.left - layout.bannerBeside.right - BANNER_CHROME_W;
    if (place.left === undefined) {
      assert.deepEqual(place, { top: layout.chipsBottom }, "not beside, so where it always stood");
      assert.ok(!SUPPORTED_LOCALES.every((locale) => awayFits(locale, room)), `beside would have held the text in ${room} points`);
    } else {
      assert.deepEqual(place, { top: layout.chipsBottom, ...layout.bannerBeside });
      for (const locale of SUPPORTED_LOCALES) assert.ok(awayFits(locale, room), `${locale}: the away notice does not fit ${Math.floor(room)} points`);
      assert.ok(room >= BANNER_TEXT_MIN);
    }
  });
}
