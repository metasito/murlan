// tests/ui-rules/keyboardAvoidance.test.ts — a text field must not sit under the soft
// keyboard the player is typing on. No render test can see this: CLAUDE.md's
// rule applies, since react-test-renderer never runs layout and Playwright has
// no soft keyboard. So this is a source scan, in the shape of
// tests/ui-rules/orientation.test.ts.
//
// Trust is derived, not declared: MenuLayout counts as a keyboard-aware
// wrapper only while its own source still carries the props that make it one.
// Hardcoding it as trusted would have passed green on the very file that was
// broken.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { blankComments, jsxTags, sourcesUnder } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Every .tsx under app/ and components/, as [repoRelativePath, source]. */
function screenSources(): [string, string][] {
  return sourcesUnder(repoRoot, ["app", "components"], /\.tsx$/);
}

const MENU_LAYOUT = "components/MenuLayout.tsx";
const ACCOUNT_PAGE = "components/AccountPage.tsx";
const ASK_CARD = "components/AskCard.tsx";
/** Parts that hold a text field and are no screen. */
const FIELD_PARTS = ["components/FormField.tsx", "components/FriendSearch.tsx", "components/parts/TextInput.tsx"];

const openingTags = (src: string) => jsxTags(blankComments(src)).filter((t) => !t.isClose);
const renders = (src: string, name: string) => openingTags(src).some((t) => t.name === name);

/**
 * iOS rides the ScrollView's own keyboard inset; Android needs the component,
 * because edge-to-edge stopped the window resizing under the IME.
 */
function isKeyboardAware(src: string): boolean {
  const insets = openingTags(src).some(
    (t) => /\bautomaticallyAdjustKeyboardInsets\b/.test(t.text) && !/automaticallyAdjustKeyboardInsets=\{false\}/.test(t.text)
  );
  return insets && renders(src, "KeyboardAvoidingView");
}

/** A wrapper a TextInput may sit inside without being covered. */
function trustedWrappers(sources: [string, string][]): string[] {
  const menuLayout = sources.find(([file]) => file === MENU_LAYOUT);
  assert.ok(menuLayout, `expected ${MENU_LAYOUT} to exist`);
  if (!isKeyboardAware(menuLayout[1])) return ["KeyboardAvoidingView"];
  const accountPage = sources.find(([file]) => file === ACCOUNT_PAGE);
  return ["KeyboardAvoidingView", "MenuLayout", "MenuFrame", ...(accountPage && renders(accountPage[1], "MenuLayout") && cardKeepsClear(accountPage[1], sources) ? ["AccountPage"] : [])];
}

/** A page of one card is not moved by its layout: the card itself is laid in what the keyboard leaves, for as long as its place is asked for with rows to type in. */
function cardKeepsClear(src: string, sources: [string, string][]): boolean {
  const layouts = openingTags(src).filter((t) => t.name === "MenuLayout");
  if (!layouts.some((t) => /\bcard=/.test(t.text))) return true;
  const places = sources.find(([file]) => file === ASK_CARD)?.[1] ?? "";
  const asked = /export function useCardPlace[\s\S]*?\n}/.exec(blankComments(places))?.[0] ?? "";
  return /const left = useKeyboardLeaves\(\)/.test(asked) && /left: rows \? left : null/.test(asked) && /useCardPlace\(\{ rows: [^0]/.test(blankComments(src));
}

/** What a TextInput is called where a form puts one: itself, and every part that renders one. */
function textInputs(sources: [string, string][]): string[] {
  const parts = sources.filter(([file]) => FIELD_PARTS.includes(file)).flatMap(([, src]) => src.split(/^export (?=function )/m).slice(1));
  const fields = ["TextInput"];
  // A part can be made of another part, whichever stands first in the file.
  for (let known = 0; known < fields.length; ) {
    known = fields.length;
    for (const part of parts) {
      const [, name] = /^function (\w+)/.exec(part)!;
      if (!fields.includes(name) && fields.some((field) => renders(part, field))) fields.push(name);
    }
  }
  return fields;
}

/**
 * Files rendering a text field, by tag name, so a <TextInputFoo> is not one. Whoever renders
 * a part's field is judged in the part's place.
 */
function filesWithTextInput(sources: [string, string][]): [string, string][] {
  const fields = textInputs(sources);
  return sources.filter(([file, src]) => !FIELD_PARTS.includes(file) && fields.some((field) => renders(src, field)));
}

/** Every component that opens a window of its own round its children: nothing about the screen it is opened from holds in there. */
function modals(sources: [string, string][]): string[] {
  const names = ["Modal"];
  for (let known = 0; known < names.length; ) {
    known = names.length;
    for (const [, src] of sources) {
      if (!/\{children\}/.test(src) || !names.some((name) => renders(src, name))) continue;
      names.push(...exported(src).filter((name) => !names.includes(name)));
    }
  }
  return names;
}

const exported = (src: string) => [...src.matchAll(/^export function (\w+)/gm)].map(([, name]) => name);

/** Those names, and every other one a file gives them on their way out. */
function alsoCalled(names: string[], sources: [string, string][]): string[] {
  const all = [...names];
  for (let known = 0; known < all.length; ) {
    known = all.length;
    for (const [, src] of sources)
      for (const [, list] of blankComments(src).matchAll(/export \{([^}]*)\}/g))
        for (const [, name, as] of list.matchAll(/(\w+) as (\w+)/g)) if (all.includes(name) && !all.includes(as)) all.push(as);
  }
  return all;
}

/** Whether each of `names` as `src` renders it is under a wrapper: the nearest round it where that or a modal is, or one anywhere else in the file. */
function covered(src: string, names: string[], trusted: string[], windows: string[]): "yes" | "no" | "modal" {
  const round: string[] = [];
  let answer: "yes" | "no" | "modal" = "yes";
  for (const tag of jsxTags(blankComments(src))) {
    if (tag.isClose) {
      const opened = round.lastIndexOf(tag.name);
      if (opened >= 0) round.length = opened;
      continue;
    }
    if (names.includes(tag.name)) {
      const nearest = round.findLast((name) => trusted.includes(name) || windows.includes(name));
      if (nearest !== undefined && !trusted.includes(nearest)) return "modal";
      if (nearest === undefined && !trusted.some((wrapper) => renders(src, wrapper))) answer = "no";
    }
    if (!tag.selfClose) round.push(tag.name);
  }
  return answer;
}

function uncovered(sources: [string, string][]): string[] {
  const trusted = trustedWrappers(sources);
  const windows = modals(sources).filter((name) => !trusted.includes(name));
  const fields = textInputs(sources);
  // A field in a component of its own is under the wrapper of every screen that renders it.
  const inPlace = ([file, src]: [string, string]) => {
    const names = alsoCalled(exported(src), sources);
    const callers = sources.filter(([other, of]) => other !== file && names.some((name) => renders(of, name)));
    return callers.length > 0 && callers.every(([, of]) => covered(of, names, trusted, windows) === "yes");
  };
  return filesWithTextInput(sources)
    .filter((source) => {
      const here = covered(source[1], fields, trusted, windows);
      return here === "modal" || (here === "no" && !inPlace(source));
    })
    .map(([file]) => file);
}

describe("no text field is left under the keyboard", () => {
  test("MenuLayout, which every menu screen with a field routes through, is keyboard-aware", () => {
    const sources = screenSources();
    const menuLayout = sources.find(([file]) => file === MENU_LAYOUT);
    assert.ok(menuLayout, `expected ${MENU_LAYOUT} to exist`);
    assert.ok(
      openingTags(menuLayout[1]).some((t) => /\bautomaticallyAdjustKeyboardInsets\b/.test(t.text)),
      `${MENU_LAYOUT}'s ScrollView must set automaticallyAdjustKeyboardInsets — iOS's leg`
    );
    assert.ok(
      renders(menuLayout[1], "KeyboardAvoidingView"),
      `${MENU_LAYOUT} must wrap its body in KeyboardAvoidingView — Android's leg, since ` +
        `edge-to-edge stopped adjustResize reflowing the window`
    );
    assert.ok(isKeyboardAware(menuLayout[1]), `${MENU_LAYOUT} is not read as keyboard-aware`);
  });

  test("a wrapper named only in a comment covers nothing", () => {
    const layout = (body: string): [string, string] => [MENU_LAYOUT, body];
    const aware = layout("<KeyboardAvoidingView behavior={keyboardBehavior()}><ScrollView automaticallyAdjustKeyboardInsets>{children}</ScrollView></KeyboardAvoidingView>");
    const decoy: [string, string] = ["app/plant.tsx", "// <KeyboardAvoidingView> <MenuLayout>\nexport default () => <View><TextInput value={v} /></View>;"];
    assert.deepEqual(uncovered([aware, decoy]), ["app/plant.tsx"]);

    const layoutDecoy = layout("// automaticallyAdjustKeyboardInsets <KeyboardAvoidingView\n<ScrollView>{children}</ScrollView>");
    const insideLayout: [string, string] = ["app/plant.tsx", "export default () => <MenuLayout><TextInput value={v} /></MenuLayout>;"];
    assert.deepEqual(uncovered([layoutDecoy, insideLayout]), ["app/plant.tsx"]);
    assert.deepEqual(uncovered([aware, insideLayout]), []);

    const account = (body: string): [string, string] => [ACCOUNT_PAGE, `export const AccountPage = () => ${body};`];
    const insideAccount: [string, string] = ["app/plant.tsx", "export default () => <AccountPage><TextInput value={v} /></AccountPage>;"];
    assert.deepEqual(uncovered([aware, account("<View>{children}</View>"), insideAccount]), ["app/plant.tsx"]);
    assert.deepEqual(uncovered([aware, account("<MenuLayout>{children}</MenuLayout>"), insideAccount]), []);
  });

  test("a field out of FormField.tsx is judged where it is rendered", () => {
    const layout: [string, string] = [MENU_LAYOUT, "<KeyboardAvoidingView><ScrollView automaticallyAdjustKeyboardInsets /></KeyboardAvoidingView>"];
    const parts: [string, string] = [FIELD_PARTS[0], "export function Label() {\n  return <Text />;\n}\nexport function Mail() {\n  return <Typed />;\n}\nexport function Typed() {\n  return <TextInput />;\n}\n"];
    const plant = (body: string): [string, string] => ["app/plant.tsx", `export default () => ${body};`];
    assert.deepEqual(uncovered([layout, parts, plant("<View><Mail /></View>")]), ["app/plant.tsx"]);
    assert.deepEqual(uncovered([layout, parts, plant("<MenuLayout><Mail /></MenuLayout>")]), []);
    assert.deepEqual(uncovered([layout, parts, plant("<View><Label /></View>")]), []);
    assert.ok(textInputs(screenSources()).includes("EmailInput"), "FormField.tsx's own field is not found");
  });

  test("a field in a component of its own is judged by every screen that renders it", () => {
    const layout: [string, string] = [MENU_LAYOUT, "<KeyboardAvoidingView><ScrollView automaticallyAdjustKeyboardInsets /></KeyboardAvoidingView>"];
    const search: [string, string] = ["components/Search.tsx", "export function Search() {\n  return <TextInput />;\n}\n"];
    const within: [string, string] = ["app/within.tsx", "export default () => <MenuLayout><Search /></MenuLayout>;"];
    const without: [string, string] = ["app/without.tsx", "export default () => <View><Search /></View>;"];
    assert.deepEqual(uncovered([layout, search, within]), []);
    assert.deepEqual(uncovered([layout, search, within, without]), ["components/Search.tsx"]);
    assert.deepEqual(uncovered([layout, search]), ["components/Search.tsx"]);
    const slot: [string, string] = ["components/slots.tsx", 'export { Search as SearchSlot } from "./Search";'];
    const slotted: [string, string] = ["app/slotted.tsx", "export default () => <View><SearchSlot /></View>;"];
    assert.deepEqual(uncovered([layout, search, within, slot, slotted]), ["components/Search.tsx"]);
  });

  test("a wrapper beside a modal, or round it, covers no field in it", () => {
    const layout: [string, string] = [MENU_LAYOUT, "<KeyboardAvoidingView><ScrollView automaticallyAdjustKeyboardInsets /></KeyboardAvoidingView>"];
    const modal: [string, string] = ["components/AppModal.tsx", "export function AppModal({ children }) {\n  return <Modal>{children}</Modal>;\n}\n"];
    const search: [string, string] = ["components/Search.tsx", "export function Search() {\n  return <TextInput />;\n}\n"];
    const plant = (body: string): [string, string] => ["app/plant.tsx", `export default () => <>${body}</>;`];
    assert.deepEqual(uncovered([layout, modal, plant("<MenuLayout /><AppModal><TextInput /></AppModal>")]), ["app/plant.tsx"]);
    assert.deepEqual(uncovered([layout, modal, plant("<MenuLayout><AppModal><TextInput /></AppModal></MenuLayout>")]), ["app/plant.tsx"]);
    assert.deepEqual(uncovered([layout, modal, plant("<AppModal><KeyboardAvoidingView><TextInput /></KeyboardAvoidingView></AppModal>")]), []);
    assert.deepEqual(uncovered([layout, modal, search, plant("<MenuLayout /><AppModal><Search /></AppModal>")]), ["components/Search.tsx"]);
  });

  test("every screen with a text field renders it inside a keyboard-aware wrapper", () => {
    const offenders = uncovered(screenSources());

    assert.deepEqual(
      offenders,
      [],
      `these render a TextInput with no keyboard-aware wrapper: ${offenders.join(", ")}`
    );
  });

  // Without this, a scanner that silently stops matching passes green having
  // checked nothing at all.
  test("the scan actually found the screens it is meant to be checking", () => {
    const sources = screenSources();
    assert.ok(sources.length > 30, `expected app/ and components/ .tsx files, got ${sources.length}`);

    const withInput = filesWithTextInput(sources).map(([file]) => file);
    assert.ok(
      withInput.length >= 4,
      `expected the screens carrying a text field, got ${withInput.length}: ${withInput.join(", ")}`
    );
  });
});

describe("one keyboard strategy", () => {
  /** Every `behavior={…}` written on a KeyboardAvoidingView, with its file. */
  function behaviours(): { file: string; expression: string }[] {
    const out: { file: string; expression: string }[] = [];
    for (const [file, src] of screenSources()) {
      const opening = jsxTags(blankComments(src)).filter(
        (t) => t.name === "KeyboardAvoidingView" && !t.isClose
      );
      for (const tag of opening) {
        const behavior = /behavior=\{([\s\S]*?)\}\s*(?:\w|\/?>|$)/.exec(tag.text);
        out.push({ file, expression: behavior ? behavior[1].trim() : "" });
      }
    }
    return out;
  }

  test("every KeyboardAvoidingView takes its behaviour from keyboardBehavior", () => {
    const rogue = behaviours().filter(
      (b) => !b.expression.includes("keyboardBehavior") || /["'](padding|height)["']/.test(b.expression)
    );
    assert.deepEqual(
      rogue.map((b) => `${b.file}: behavior={${b.expression}}`),
      [],
      "these pick their own strategy. Two that disagree is how the sign-in screen came to run " +
        "opposite ones at once; call keyboardBehavior() from lib/device/keyboard.ts instead"
    );
  });

  /**
   * A screen inside `MenuLayout` already has one, so a second is two answers to
   * one event — including one inside a `<Modal>`, which moves the screen behind
   * it. Order is not read: the wrapper may be written either side of the layout,
   * and `avoidsKeyboard={false}` is the way to say the modal's is the only one.
   */
  test("no screen renders both MenuLayout and a KeyboardAvoidingView of its own", () => {
    const doubled = screenSources()
      .filter(([file]) => file !== MENU_LAYOUT)
      .filter(([, src]) => {
        const code = blankComments(src);
        if (!/<MenuLayout[\s/>]/.test(code) || !/<KeyboardAvoidingView[\s/>]/.test(code)) return false;
        return !/avoidsKeyboard=\{false\}/.test(code);
      })
      .map(([file]) => file);
    assert.deepEqual(
      doubled,
      [],
      `MenuLayout brings its own; pass avoidsKeyboard={false} if the modal's is the real one: ${doubled.join(", ")}`
    );
  });

  test("a page whose one card holds a field lays that card over the keyboard", () => {
    const sources = screenSources();
    const typed = [ACCOUNT_PAGE, "components/screens/FriendsScreen.tsx"].map((file) => sources.find(([name]) => name === file)!);
    const deaf = typed.map(([file, src]) => [file, src.replace("useCardPlace({ rows", "useCardPlace({ row")] as [string, string]);
    assert.deepEqual(typed.filter(([, src]) => !cardKeepsClear(src, sources)).map(([file]) => file), []);
    assert.equal(deaf.filter(([, src]) => cardKeepsClear(src, sources)).length, 0);
    const known = new Set(typed.map(([file]) => file));
    const others = sources.filter(([file, src]) => !known.has(file) && openingTags(src).some((t) => t.name === "MenuLayout" && /\bcard=/.test(t.text)));
    assert.deepEqual(filesWithTextInput(others).map(([file]) => file), []);
  });

  // The floor: a walk finding nothing, or a tag regex matching nothing, passes
  // both assertions above.
  test("the scan finds the views and the layouts it is judging", () => {
    const found = behaviours();
    assert.ok(found.length >= 3, `only ${found.length} KeyboardAvoidingView(s) found`);
    assert.ok(
      found.every((b) => b.expression.length > 0),
      `a KeyboardAvoidingView with no behaviour was read as compliant: ${JSON.stringify(found)}`
    );
    const layouts = screenSources().filter(([, src]) => /<MenuLayout[\s/>]/.test(src));
    assert.ok(layouts.length >= 5, `only ${layouts.length} screen(s) render MenuLayout`);
  });
});
