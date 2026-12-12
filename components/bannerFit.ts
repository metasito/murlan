import { FontSize, Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { awayMessage } from "../lib/awaySummary.ts";
import { SUPPORTED_LOCALES, pluralKey, translate, type Locale } from "../shared/i18n.ts";
import { TEXT_METRICS } from "./table/textMetrics.generated.ts";

export const ICON_DISC = 38;
/** The banner's distance from each window edge where nothing places it. */
export const BANNER_SIDE = Spacing.sm + 4;
/** The banner's own box, as `NotificationBanner` styles it. */
export const BANNER_BOX = { borderWidth: 1, paddingHorizontal: Spacing.wide, gap: Spacing.cosy } as const;
/** The close button pulls this far into the banner's padding. */
export const CLOSE_MARGIN_RIGHT = -Spacing.sm;
/** What the banner spends beside its text: border, padding, icon disc, close button and the gaps either side of the text. */
export const BANNER_CHROME_W =
  2 * BANNER_BOX.borderWidth + 2 * BANNER_BOX.paddingHorizontal + ICON_DISC + TOUCH_TARGET_MIN + CLOSE_MARGIN_RIGHT + 2 * BANNER_BOX.gap;

const face = TEXT_METRICS.faces.regular;
const advances = face.advances as Record<string, number>;
/** The title's face at its size. The message is set in a narrower face at a smaller size, so it stands in for it. */
const width = (text: string) => [...text].reduce((sum, ch) => sum + (advances[ch] ?? face.widestGlyph), 0) * (FontSize.md / face.upem);

/** Lines a greedy wrap sets `text` in, in `room` points. */
function wrapLines(text: string, room: number): number {
  let count = 1;
  let used = 0;
  for (const word of text.split(" ")) {
    const w = width(word);
    const next = used === 0 ? w : used + width(" ") + w;
    if (used === 0 || next <= room) used = next;
    else {
      count += 1;
      used = w;
    }
  }
  return count;
}

/** The longest summary a seat can come back to: every part present, at their widest counts. */
const LONGEST_AWAY = { points: 999, cards: 99, rounds: 99 };

function awayCopy(locale: Locale) {
  const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate(locale, key, params);
  const tn = (base: string, count: number) => t(pluralKey(base, count), { count });
  return { title: t("onlineGame.awayTitle"), message: awayMessage(LONGEST_AWAY, t, tn) };
}

/** Whether the away notice sets its title on one line and its message in the two the banner allows, in `room` points of text. */
export function awayFits(locale: Locale, room: number): boolean {
  const { title, message } = awayCopy(locale);
  return width(title) <= room && wrapLines(message, room) <= 2;
}

/** The narrowest text column that holds the away notice in every locale. */
export const BANNER_TEXT_MIN = (() => {
  let room = 0;
  while (!SUPPORTED_LOCALES.every((locale) => awayFits(locale, room))) room += 1;
  return room;
})();
export const BANNER_MIN_W = BANNER_CHROME_W + BANNER_TEXT_MIN;
