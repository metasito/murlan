/**
 * A view made `by` times its size, for a `transform`. Never `{ scale }`, which stretches depth too: iOS takes that for a move in
 * space, and draws a view so scaled inside another at one pixel a point, blurred.
 */
export function evenly(by: number): [{ scaleX: number }, { scaleY: number }] {
  "worklet";
  return [{ scaleX: by }, { scaleY: by }];
}
