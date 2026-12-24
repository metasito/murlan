// The table's one float, as the game moves under it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { nextFloat, raised, refusalMs, refuses, saysPass, type FloatInput } from "../../components/table/floatModel.ts";

const LABELS = { passed: "PASSED", autoPass: "AUTO-PASS" };
const quiet: FloatInput = { withdrawn: false };

describe("nextFloat", () => {
  test("pass, then the auto-pass notice, then a withdrawal: one float re-titled, then silenced", () => {
    const passed = nextFloat(null, { ...quiet, viewerPassed: true }, LABELS);
    assert.deepEqual(passed, { id: 1, kind: "pass", text: "PASSED", live: true });

    const auto = nextFloat(passed, { ...quiet, autoPassed: true }, LABELS);
    assert.deepEqual(auto, { id: 1, kind: "autoPass", text: "AUTO-PASS", live: true });

    const withdrawn = nextFloat(auto, { withdrawn: true, withdrew: true }, LABELS);
    assert.deepEqual(withdrawn, { id: 1, kind: "autoPass", text: "AUTO-PASS", live: false });
  });

  test("a pass that closed the trick stands where the winner is named until it is over; any other float does not", () => {
    const closing = nextFloat(null, { ...quiet, viewerPassed: true, closedTrick: true }, LABELS);
    const auto = nextFloat(closing, { ...quiet, autoPassed: true }, LABELS);
    assert.deepEqual([closing, auto].map(saysPass), [true, true]);
    assert.equal(saysPass({ ...auto!, over: true }), false);
    assert.equal(saysPass(nextFloat(null, { ...quiet, viewerPassed: true }, LABELS)), false);
    assert.equal(saysPass(raised(null, "toast", "Nope")), false);
    assert.equal(saysPass(null), false);
  });

  test("a float reads as a sentence of its own, though a refusal's words are written to sit inside one", () => {
    assert.equal(raised(null, "reject", "devi rispondere con lo stesso tipo di combinazione, oppure passare").text, "Devi rispondere con lo stesso tipo di combinazione, oppure passare");
    assert.equal(raised(null, "toast", "është radha jote").text, "Është radha jote");
  });

  test("a note keeps its own first letter: it may open with a player's name", () => {
    assert.equal(raised(null, "note", "ana_92 left the match.").text, "ana_92 left the match.");
  });

  test("nothing changing returns the float standing, by identity", () => {
    const standing = raised(null, "pass", "PASSED");
    assert.equal(nextFloat(standing, quiet, LABELS), standing);
    assert.equal(nextFloat(null, quiet, LABELS), null);
  });

  test("a move that is not the viewer's pass silences a live float without replacing it", () => {
    const standing = raised(null, "toast", "Nope");
    assert.deepEqual(nextFloat(standing, { ...quiet, viewerPassed: false }, LABELS), { ...standing, live: false });
  });

  test("a refusal is over with the next move, and is read for its length between 1.2 and 4 seconds", () => {
    const standing = raised(null, "reject", "Nope");
    assert.deepEqual([standing, nextFloat(standing, { ...quiet, viewerPassed: false }, LABELS), null].map(refuses), [true, false, false]);
    assert.deepEqual(["", "x".repeat(20), "x".repeat(200)].map(refusalMs), [1200, 2400, 4000]);
  });

  test("an auto-pass notice re-titles only a live pass", () => {
    const toast = raised(null, "toast", "Nope");
    assert.equal(nextFloat(toast, { ...quiet, autoPassed: true }, LABELS), toast);
    const silenced = { ...raised(null, "pass", "PASSED"), live: false };
    assert.equal(nextFloat(silenced, { ...quiet, autoPassed: true }, LABELS), silenced);
  });

  test("an error raises a toast; its clearing silences only a toast", () => {
    const toast = nextFloat(null, { ...quiet, error: { text: "Nope" } }, LABELS);
    assert.deepEqual(toast, { id: 1, kind: "toast", text: "Nope", live: true });
    assert.deepEqual(nextFloat(toast, { ...quiet, error: null }, LABELS), { ...toast, live: false });
    const pass = raised(toast, "pass", "PASSED");
    assert.equal(nextFloat(pass, { ...quiet, error: null }, LABELS), pass);
  });

  test("a float raised while the table is withdrawn is born silent", () => {
    assert.equal(nextFloat(null, { withdrawn: true, viewerPassed: true }, LABELS)?.live, false);
    assert.equal(nextFloat(null, { withdrawn: true, error: { text: "Nope" } }, LABELS)?.live, false);
  });

  test("a pass and an error in one commit: the error is the float, a new life after the pass", () => {
    const both = nextFloat(null, { ...quiet, viewerPassed: true, error: { text: "Nope" } }, LABELS);
    assert.deepEqual(both, { id: 2, kind: "toast", text: "Nope", live: true });
  });

  test("a notification for the table is a note of its own, replacing the float standing, held as long as it says", () => {
    const pass = raised(null, "pass", "PASSED");
    const note = { type: "game_info", title: "While you were away", hold: 4000 } as const;
    assert.deepEqual(nextFloat(pass, { ...quiet, note: { ...note, text: "+3 match points" } }, LABELS), {
      id: 2,
      kind: "note",
      text: "+3 match points",
      live: true,
      note,
    });
  });
});
