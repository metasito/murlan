// The web's decoded sharp pictures are held under a byte cap, least recently
// used first out, and one being drawn is never the one let go: letting it go
// is the soft-then-sharp swap coming back on a table already open.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HeldPictures } from "../../lib/sharpHeld.ts";

const MB = 1024 * 1024;
// One screen and the table over it, at a phone's size: the cap sharp.ts asks for.
const CAP = 24 * MB;

test("pictures under the cap all stay held (the played control)", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("whole", "whole", 14 * MB);
  held.hold("stock", "stock", 1 * MB);
  assert.equal(held.size, 2);
  assert.equal(held.bytes, 15 * MB);
  assert.ok(held.has("whole") && held.has("stock"));
});

test("past the cap the least recently used picture goes, until the rest fit", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("verde", "verde", 19 * MB);
  held.hold("blu", "blu", 19 * MB);
  assert.ok(!held.has("verde"), "the first cloth is let go for the second");
  assert.ok(held.has("blu"));
  assert.ok(held.bytes <= CAP);
});

test("six cloths in turn leave only the last of them resident", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  for (const cloth of ["verde", "blu", "bordeaux", "rosso", "notte", "petrolio"]) {
    held.hold(cloth, cloth, 19 * MB);
  }
  assert.equal(held.size, 1);
  assert.ok(held.has("petrolio"));
});

test("a picture asked for again is the most recently used, so another goes first", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("a", "a", 10 * MB);
  held.hold("b", "b", 10 * MB);
  held.touch("a");
  held.hold("c", "c", 10 * MB);
  assert.ok(held.has("a") && held.has("c") && !held.has("b"));
});

test("a picture being drawn is never evicted, however old and however far past the cap", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("table", "table", 19 * MB);
  const undraw = held.draw("table");
  held.hold("blu", "blu", 19 * MB);
  held.hold("rosso", "rosso", 19 * MB);
  assert.ok(held.has("table"), "the drawn table stays");
  assert.ok(held.has("rosso"), "the newest stays");
  assert.ok(!held.has("blu"), "the undrawn one between them goes");
  undraw();
  assert.ok(!held.has("table"), "once nothing draws it, the cap takes it");
  assert.ok(held.bytes <= CAP);
});

test("the whole copy is released once the sharp one stands in its place, even under the cap", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("whole", "whole", 14 * MB);
  const undrawWhole = held.draw("whole");
  held.hold("sharp", "sharp", 19 * MB);
  held.release("whole");
  assert.ok(held.has("whole"), "still drawn, so not released from under the table");
  undrawWhole();
  const undrawSharp = held.draw("sharp");
  held.release("whole");
  assert.ok(!held.has("whole"));
  assert.ok(held.has("sharp"));
  undrawSharp();
});

test("a picture larger than the cap is not evicted by its own arrival, before it can be drawn", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("headLarge", "headLarge", 40 * MB);
  assert.ok(held.has("headLarge"));
  const undraw = held.draw("headLarge");
  assert.ok(held.has("headLarge"), "drawn, it stays past the cap");
  undraw();
  assert.ok(!held.has("headLarge"), "undrawn and alone past the cap, it goes");
});

test("holding a picture already held counts it once and makes it most recently used", () => {
  const held = new HeldPictures<string, string>(() => CAP);
  held.hold("a", "a", 10 * MB);
  held.hold("b", "b", 10 * MB);
  held.hold("a", "a", 10 * MB);
  assert.equal(held.bytes, 20 * MB);
  held.hold("c", "c", 10 * MB);
  assert.ok(held.has("a") && held.has("c") && !held.has("b"));
});
