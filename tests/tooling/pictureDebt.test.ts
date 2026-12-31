// tests/tooling/pictureDebt.test.ts — a picture drawn larger than it ships is named debt, and its count is review-visible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { debtProblems, dimensionsOf, PICTURE_DEBT, PICTURE_DEBT_COUNT } from "../../tools/suites/browser/pictureDebt.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");

test("the pictures named as debt still ship at least the pixels the measurement found", () => {
  assert.equal(PICTURE_DEBT.length, PICTURE_DEBT_COUNT, "the debt list and its count disagree: entries were dropped or added without naming it");
  const problems = debtProblems(PICTURE_DEBT, (file) => readFileSync(path.join(root, file)));
  assert.deepEqual(problems, []);
});

test("a debt entry whose picture now reaches its wanted size must leave the list", () => {
  const entry = { file: "assets/images/medals/gold.webp", ships: [168, 168] as const, wanted: [168, 168] as const };
  const problems = debtProblems([entry], (file) => readFileSync(path.join(root, file)));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /gold\.webp.*remove/);
});

test("a picture that shrank below its measured size, or vanished, is named", () => {
  const shrank = { file: "assets/images/medals/gold.webp", ships: [999, 999] as const, wanted: [1200, 1200] as const };
  assert.match(debtProblems([shrank], (file) => readFileSync(path.join(root, file)))[0], /gold\.webp.*999/);
  const gone = { file: "assets/images/medals/nope.webp", ships: [1, 1] as const, wanted: [2, 2] as const };
  assert.match(debtProblems([gone], () => { throw new Error("ENOENT"); })[0], /nope\.webp.*missing/);
});

test("dimensions are read from the file, for webp and png alike", () => {
  assert.deepEqual(dimensionsOf(readFileSync(path.join(root, "assets/images/medals/gold.webp"))), [320, 320]);
  assert.deepEqual(dimensionsOf(readFileSync(path.join(root, "assets/images/icon.png"))), [1024, 1024]);
  assert.throws(() => dimensionsOf(Buffer.from("not a picture")), /dimensions/);
});
