import { test } from "node:test";
import assert from "node:assert/strict";
import { greyFilter, iosGrey } from "../../components/table/linkGrey.ts";
import { Colors, Reconnect } from "../../lib/tokens.ts";

type Rgb = readonly [number, number, number];

// Filter Effects 1 § grayscale.
function grayscale([r, g, b]: Rgb, amount: number): Rgb {
  const s = 1 - amount;
  return [
    (0.2126 + 0.7874 * s) * r + (0.7152 - 0.7152 * s) * g + (0.0722 - 0.0722 * s) * b,
    (0.2126 - 0.2126 * s) * r + (0.7152 + 0.2848 * s) * g + (0.0722 - 0.0722 * s) * b,
    (0.2126 - 0.2126 * s) * r + (0.7152 - 0.7152 * s) * g + (0.0722 + 0.9278 * s) * b,
  ];
}

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as Rgb;

test("on iOS the view's grey, then the black scrim at its opacity, is the CSS filter the other platforms draw", () => {
  const g = Reconnect.grey;
  const { filter, darken } = iosGrey(g);
  assert.equal(filter, `grayscale(${g})`, "the view filter is the grayscale half alone");
  const [, grey, brightness] = /^grayscale\((.+)\) brightness\((.+)\)$/.exec(greyFilter(g))!.map(Number);
  for (const input of [[1, 0, 0], [0, 1, 0], [0, 0, 1], hex(Colors.felt), hex(Colors.gold), hex(Colors.action)] as Rgb[]) {
    const [ios, css] = [grayscale(input, g).map((c) => (1 - darken) * c), grayscale(input, grey).map((c) => brightness * c)];
    css.forEach((want, i) => assert.ok(Math.abs(ios[i] - want) <= 0.005, `${input} channel ${i}: ${ios[i]} vs ${want}`));
  }
});

test("below the visible grey iOS draws no filter, so the SwiftUI wrapper comes off", () => {
  assert.equal(iosGrey(0).filter, "none");
  assert.equal(iosGrey(0).darken, 0);
});
