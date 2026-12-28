import { Reconnect } from "../../lib/tokens.ts";

export const GREY_VISIBLE = 0.01;

export function greyFilter(g: number): string {
  "worklet";
  return g > GREY_VISIBLE ? `grayscale(${g}) brightness(${1 - Reconnect.darken * g})` : "none";
}

/**
 * `greyFilter(g)` split for iOS, where `brightness()` is a multiply-blended sublayer: `grayscale(g)`
 * as the view filter, and the brightness factor as one black scrim at opacity `darken·g`.
 */
export function iosGrey(g: number): { filter: string; darken: number } {
  "worklet";
  return { filter: g > GREY_VISIBLE ? `grayscale(${g})` : "none", darken: Reconnect.darken * g };
}
