// expo-splash-screen draws the splash image at a fixed `imageWidth` (100 pt by default, app.json
// sets none), so 300 px covers @3x; 512 px is the committed size and 640 px the ceiling (#31).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SPLASH = "assets/images/splash-icon.png";
const MAX_WIDTH = 640;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RGB = 2;

/** Width, height and colour type, read from the IHDR chunk that must open every PNG. */
function pngHeader(bytes: Buffer): { width: number; height: number; colourType: number } {
  assert.ok(bytes.subarray(0, 8).equals(PNG_SIGNATURE), "not a PNG: the signature is missing");
  assert.equal(bytes.toString("latin1", 12, 16), "IHDR", "the first chunk is not IHDR");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colourType: bytes[25]! };
}

test(`the splash image is no wider than ${MAX_WIDTH} px, square, and opaque RGB`, () => {
  const { width, height, colourType } = pngHeader(readFileSync(SPLASH));
  assert.ok(width > 0, "the header reads a zero width");
  assert.ok(width <= MAX_WIDTH, `${SPLASH} is ${width} px wide; the splash draws it at 100 pt, so ${MAX_WIDTH} px is the ceiling`);
  assert.equal(height, width, "the splash image is no longer square");
  assert.equal(colourType, RGB, "the splash image must stay opaque RGB so it matches the #031008 background");
});

test("the header reader refuses a file that is not a PNG", () => {
  assert.throws(() => pngHeader(Buffer.from("GIF89a, not a png at all")), /signature/);
});
