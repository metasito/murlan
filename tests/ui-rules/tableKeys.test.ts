// tests/ui-rules/tableKeys.test.ts — what each key does at the table, wherever focus is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tableKey, type KeyFocus } from "../../components/table/tableKeys.ts";

const press = (key: string, over: Partial<Parameters<typeof tableKey>[0]> = {}) => ({ key, shift: false, modified: false, repeat: false, ...over });
const at = (focus: KeyFocus, over: { chosen?: boolean; onTurn?: boolean } = {}) => ({ focus, chosen: false, onTurn: true, ...over });
const KEYS = ["ArrowLeft", "ArrowRight", " ", "Enter", "Escape", "p", "P"];

test("arrows step through the hand, and Shift moves the focused card", () => {
  assert.deepEqual(tableKey(press("ArrowRight"), at("card")), { kind: "step", by: 1 });
  assert.deepEqual(tableKey(press("ArrowLeft"), at("table")), { kind: "step", by: -1 });
  assert.deepEqual(tableKey(press("ArrowRight", { shift: true }), at("card")), { kind: "arrange", by: 1 });
  assert.equal(tableKey(press("ArrowRight", { shift: true }), at("table")), null);
});

test("Enter plays what is chosen, and with nothing chosen is the card's own toggle", () => {
  assert.deepEqual(tableKey(press("Enter"), at("card", { chosen: true })), { kind: "play" });
  assert.deepEqual(tableKey(press("Enter"), at("table", { chosen: true })), { kind: "play" });
  assert.equal(tableKey(press("Enter"), at("card")), null);
  assert.equal(tableKey(press(" "), at("card", { chosen: true })), null);
});

test("off turn Enter plays nothing, and P is still PASSA's to answer", () => {
  const off = { chosen: true, onTurn: false };
  assert.deepEqual(tableKey(press("Enter"), at("card", off)), { kind: "hold" });
  assert.deepEqual(tableKey(press("p"), at("card", off)), { kind: "pass" });
  assert.deepEqual(tableKey(press("Escape"), at("card", off)), { kind: "clear" });
});

test("P passes from a card alone, and Escape clears from any control", () => {
  assert.deepEqual(tableKey(press("P"), at("card")), { kind: "pass" });
  for (const focus of ["table", "control"] as const) assert.equal(tableKey(press("p"), at(focus)), null, focus);
  for (const focus of ["card", "table", "control"] as const) {
    assert.deepEqual(tableKey(press("Escape"), at(focus, { chosen: true })), { kind: "clear" });
    assert.equal(tableKey(press("Escape"), at(focus)), null);
  }
});

test("a control keeps its own arrows and Enter", () => {
  for (const key of ["ArrowLeft", "ArrowRight", "Enter"]) assert.equal(tableKey(press(key), at("control", { chosen: true })), null);
});

test("a field takes every key, and a browser shortcut is left to the browser", () => {
  for (const key of KEYS) {
    assert.equal(tableKey(press(key), at("field", { chosen: true })), null);
    assert.equal(tableKey(press(key, { modified: true }), at("card", { chosen: true })), null);
  }
});

test("a held key walks the hand and plays nothing twice", () => {
  assert.deepEqual(tableKey(press("ArrowRight", { repeat: true }), at("card")), { kind: "step", by: 1 });
  for (const key of ["Enter", "p"]) assert.equal(tableKey(press(key, { repeat: true }), at("card", { chosen: true })), null);
});
