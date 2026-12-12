import { Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";

export const ICON_DISC = 38;
/** What the banner spends beside its text: border, padding, icon disc, close button (less its negative margin) and the two gaps. */
export const BANNER_CHROME_W = 2 + 2 * Spacing.wide + ICON_DISC + (TOUCH_TARGET_MIN - Spacing.sm) + 2 * Spacing.cosy;
/** The text column a banner needs: the longest title on one line, pinned by tests/tooling/bannerTextFit.test.ts. */
export const BANNER_TEXT_MIN = 132;
export const BANNER_MIN_W = BANNER_CHROME_W + BANNER_TEXT_MIN;
