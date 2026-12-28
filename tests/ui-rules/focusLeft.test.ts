// tests/ui-rules/focusLeft.test.ts — a page laid behind another keeps no focus; a layer hears focus leave it
// for another control or for no page at all, and hears nothing when focus moves within it, when the window
// loses it, or when a pointer pressed the layer or the knob that opened it, whose own click decides.
// A screen come back to gives focus to what led away from it, and a new one takes it, for the keys alone.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

interface Dom {
  window: Window & typeof globalThis & { close(): void };
}
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => Dom };
const { window } = new JSDOM(
  '<div data-testid="tray"><button id="one">1</button><button id="two">2</button></div><button data-testid="knob" id="knob"><i id="glyph"></i></button><button id="card">7</button>'
);
const { document } = window;
const real = Object.getOwnPropertyDescriptor(globalThis, "document");
Object.defineProperty(globalThis, "document", { value: document, configurable: true });
Object.defineProperty(globalThis, "CSS", { value: { escape: (s: string) => s }, configurable: true });
const { byTestId, focusScreen, leaveHidden, onFocusLeft, rememberFocus } = await import("../../lib/focus.ts");

after(() => {
  if (real) Object.defineProperty(globalThis, "document", real);
  else delete (globalThis as { document?: unknown }).document;
  window.close();
});

const at = (id: string) => document.getElementById(id)!;
const key = () => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab" }));
const press = (id: string) => at(id).dispatchEvent(new window.Event("pointerdown", { bubbles: true }));

let left = 0;
let stop = () => {};
beforeEach(() => {
  stop();
  key();
  at("one").focus();
  left = 0;
  stop = onFocusLeft(byTestId("tray"), byTestId("knob"), () => (left += 1));
});

describe("focus leaving a layer", () => {
  test("within it is not leaving", () => {
    at("two").focus();
    assert.equal(left, 0);
  });

  test("by key, for a card or for the knob, is", () => {
    at("card").focus();
    assert.equal(left, 1);
    at("one").focus();
    at("knob").focus();
    assert.equal(left, 2);
  });

  test("off the page is, and the window losing focus is not", () => {
    at("one").dispatchEvent(new window.FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    assert.equal(document.activeElement, at("one"));
    assert.equal(left, 0);
    at("one").blur();
    assert.equal(left, 1);
  });

  test("by a pointer on a card is, and on the knob or in the layer is left to the click", () => {
    press("glyph");
    at("knob").focus();
    at("one").focus();
    press("two");
    at("one").blur();
    assert.equal(left, 0);
    at("one").focus();
    press("card");
    at("card").focus();
    assert.equal(left, 1);
  });

  test("is heard no more once stopped", () => {
    stop();
    at("card").focus();
    assert.equal(left, 0);
  });
});

test("a control keeps its focus until what holds it is hidden from a screen reader", () => {
  stop();
  leaveHidden();
  assert.equal(document.activeElement, at("one"));
  at("one").parentElement!.setAttribute("aria-hidden", "true");
  leaveHidden();
  assert.equal(document.activeElement, document.body);
});

describe("one screen over another", () => {
  const settled = () => new Promise((done) => setTimeout(done, 5));
  let screen: HTMLElement;
  beforeEach(() => {
    stop();
    screen?.remove();
    screen = document.createElement("div");
    screen.setAttribute("role", "main");
    screen.innerHTML = '<button aria-label="Rules" id="rules"></button><button aria-label="Bots" id="bots"></button>';
    document.body.append(screen);
  });
  const enter = (id: string) => at(id).dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

  test("focus returns to the control that led away, by its name, whatever has that now", async () => {
    enter("bots");
    const back = rememberFocus();
    at("one").blur();
    back();
    await settled();
    assert.equal(document.activeElement, at("bots"));

    const again = rememberFocus();
    (at("bots") as HTMLElement).blur();
    at("bots").setAttribute("aria-label", "Friends");
    at("rules").setAttribute("aria-label", "Bots");
    again();
    await settled();
    assert.equal(document.activeElement, at("rules"));
  });

  test("a focus the player has since moved is left where it is", async () => {
    enter("bots");
    const back = rememberFocus();
    at("rules").focus();
    back();
    await settled();
    assert.equal(document.activeElement, at("rules"));
  });

  test("a screen opened by key takes focus on its first control, and by a pointer takes none", async () => {
    at("one").blur();
    focusScreen();
    await settled();
    assert.equal(document.activeElement, at("rules"));
    at("rules").blur();
    screen.innerHTML = "";
    focusScreen();
    await settled();
    screen.innerHTML = '<button id="late"></button>';
    await new Promise((done) => setTimeout(done, 40));
    assert.equal(document.activeElement, at("late"), "a control that cannot take it at once is asked again");
    at("late").blur();
    press("card");
    focusScreen();
    rememberFocus()();
    await settled();
    assert.equal(document.activeElement, document.body);
  });
});
