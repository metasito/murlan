// tests/tooling/bannerTextFit.test.ts — the notification banner's text column holds its words on
// every phone the layout suite runs on, in every locale.
//
// Beside the across seat the banner is as wide as the table leaves it (`bannerPlace`), and on a
// small phone that is little: the icon and the close button take their share first. The away
// summary is the longest copy a banner carries. Its title is one line; its message is two.
// Measured in the face the title is set in, `TEXT_METRICS.faces.regular`; the message is set in
// a narrower face at a smaller size, so the same face at the title's size stands in for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TEXT_METRICS } from "../../components/table/textMetrics.generated.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { bannerPlace } from "../../components/tableFrame.ts";
import { BANNER_CHROME_W, BANNER_MIN_W, BANNER_TEXT_MIN } from "../../components/bannerFit.ts";
import { FontSize } from "../../lib/tokens.ts";
import { SUPPORTED_LOCALES, catalogs } from "../../shared/i18n.ts";
import { PHONES } from "../e2e/helpers/phones.ts";

const face = TEXT_METRICS.faces.regular;
const advances = face.advances as Record<string, number>;
const width = (text: string) =>
  [...text].reduce((sum, ch) => sum + (advances[ch] ?? face.widestGlyph), 0) * (FontSize.md / face.upem);

/** Lines a greedy wrap sets `text` in, in `room` points. */
function lines(text: string, room: number): number {
  let count = 1;
  let used = 0;
  for (const word of text.split(" ")) {
    const w = width(word);
    const next = used === 0 ? w : used + width(" ") + w;
    if (next <= room || used === 0) used = next;
    else {
      count += 1;
      used = w;
    }
  }
  return count;
}

const copy = (locale: (typeof SUPPORTED_LOCALES)[number]) => {
  const c = catalogs[locale];
  const parts = [
    c["onlineGame.awayPoints"].replace("{{points}}", "999"),
    c["onlineGame.awayCards_other"].replace("{{count}}", "99"),
    c["onlineGame.awayRounds_other"].replace("{{count}}", "99"),
  ];
  const message = parts.reduce((a, b) => (width(b) > width(a) ? b : a));
  return { title: c["onlineGame.awayTitle"], message };
};

for (const phone of PHONES) {
  test(`${phone.name}: the banner's text column holds the away title on a line and its message in two`, () => {
    const layout = tableLayout({ width: phone.width, height: phone.height, insets: { top: 0, left: 47, right: 34, bottom: 0 } });
    const place = bannerPlace(layout, 0, BANNER_MIN_W);
    const room = phone.width - place.left! - place.right! - BANNER_CHROME_W;
    assert.ok(room >= BANNER_TEXT_MIN, `${room} points of text column, under the ${BANNER_TEXT_MIN} the banner asks for`);
    for (const locale of SUPPORTED_LOCALES) {
      const { title, message } = copy(locale);
      assert.ok(width(title) <= BANNER_TEXT_MIN, `${locale}: "${title}" is ${Math.ceil(width(title))} wide, over the ${BANNER_TEXT_MIN} a banner asks for`);
      assert.ok(width(title) <= room, `${locale}: "${title}" is ${Math.ceil(width(title))} wide in ${Math.floor(room)}`);
      assert.ok(lines(message, room) <= 2, `${locale}: "${message}" wraps to ${lines(message, room)} lines in ${Math.floor(room)}`);
    }
  });
}
