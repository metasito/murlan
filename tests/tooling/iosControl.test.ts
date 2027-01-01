import { test } from "node:test";
import assert from "node:assert/strict";
import { orientationOf, parseCommand, touchArgs, turnFor } from "../../scripts/ios-control.mjs";

const EXPO = { name: "Murlan Royale", ios: { bundleIdentifier: "com.example.game" } };
const parse = (...words: string[]) => parseCommand(words, EXPO);

const png = (width: number, height: number) => {
  const head = Buffer.alloc(24);
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return head;
};

test("a touch lands on the upright panel's point under the one seen on the screen as held", () => {
  const tap = (orientation: string) => touchArgs(parse("tap", "0.25", "0.1"), orientation).slice(-2).map(Number);
  assert.deepEqual(tap("rot0"), [0.25, 0.1]);
  assert.deepEqual(tap("rot90"), [0.1, 0.75]);
  assert.deepEqual(tap("rot180"), [0.75, 0.9]);
  assert.deepEqual(tap("rot270"), [0.9, 0.25]);
});

test("a swipe turns both its ends and keeps its time", () => {
  assert.deepEqual(touchArgs(parse("swipe", "0", "0.5", "1", "0.5", "0.8"), "rot270").slice(2), ["hid", "drag", "--duration", "0.8", "0.50000", "0.00000", "0.50000", "1.00000"]);
});

test("a picture is turned only when it came sideways", () => {
  assert.equal(turnFor(png(1179, 2556), "rot270"), "ROTATE_90");
  assert.equal(turnFor(png(1179, 2556), "rot90"), "ROTATE_270");
  assert.equal(turnFor(png(1179, 2556), "rot0"), null);
  assert.equal(turnFor(png(2556, 1179), "rot270"), null);
});

test("the turn is read from the lit display of the phone's own", () => {
  const displays = [{ external: true, active: true, currentOrientation: "rot90" }, { primary: true, currentOrientation: "rot0" }, { active: true, currentOrientation: "rot270" }];
  assert.equal(orientationOf(JSON.stringify({ displays })), "rot270");
  assert.equal(orientationOf(JSON.stringify({ displays: displays.slice(0, 2) })), "rot0");
  assert.throws(() => orientationOf("{}"), /did not say/);
});

test("a command is refused before it reaches the phone when a word is missing or out of range", () => {
  for (const words of [[], ["fly"], ["tap", "0.5"], ["tap", "600", "0.5"], ["tap", "", "0.5"], ["tap", "x", "0.5"], ["swipe", "0", "0", "1", "1", "60"], ["screenshot"], ["logs", "0"], ["open", "--console"]]) assert.throws(() => parse(...words), words.join(" "));
});

test("open and logs mean this game unless told otherwise", () => {
  assert.deepEqual(parse("open"), { name: "open", bundle: "com.example.game" });
  assert.deepEqual(parse("logs"), { name: "logs", seconds: 10, process: "MurlanRoyale" });
  assert.deepEqual(parse("logs", "5", "SpringBoard"), { name: "logs", seconds: 5, process: "SpringBoard" });
});
