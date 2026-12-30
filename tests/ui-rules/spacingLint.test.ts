// tests/ui-rules/spacingLint.test.ts — the design-token lint rules, exercised.
//
// They are correct, and they were watched failing when they were written. That
// is not the same as being pinned: one bad edit to a selector reopens the same
// silent hole with CI green, which is exactly how `marginHorizontal`,
// `marginVertical` and negative literals came to be uncovered the first time.
//
// The selectors here are the ones `eslint.config.js` runs — imported from
// config/eslint/selectors.cjs, which both read. A test that restated them would be a
// copy, and a copy drifts: the same hole, in a new place.
//
// ESLint is driven through its own `Linter` rather than the project config, so
// this loads no Expo config, no plugins and no `node_modules` tree beyond the
// parser. The rule text under test is still the real one.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";

const require = createRequire(import.meta.url);
const selectors = require("../../config/eslint/selectors.cjs") as {
  SCALED_LITERAL: string;
  TIMING_LITERAL: string;
  TOKEN_AS_STRING: string;
  TOKEN_AS_TEMPLATE: string;
  TOUCH_TARGET_LITERAL: string;
  TYPE_LITERAL: string;
};

const linter = new Linter({ configType: "flat" });

/** How many violations of `selector` the real linter finds in `code`. */
function violations(code: string, selector: string): number {
  return linter.verify(code, {
    languageOptions: { parser: tsParser as never },
    rules: { "no-restricted-syntax": ["error", { selector, message: "violation" }] },
  }).length;
}

const flagged = (code: string) => violations(code, selectors.SCALED_LITERAL) > 0;

describe("the bare-number rule covers the whole scale", () => {
  // The two that shipped uncovered, and the shorthand family they belong to.
  // Enumerated rather than generated: a generator built from the same regex the
  // selector uses would agree with a broken selector.
  const SCALED = [
    "padding",
    "paddingTop",
    "paddingBottom",
    "paddingLeft",
    "paddingRight",
    "paddingStart",
    "paddingEnd",
    "paddingVertical",
    "paddingHorizontal",
    "margin",
    "marginTop",
    "marginBottom",
    "marginLeft",
    "marginRight",
    "marginStart",
    "marginEnd",
    "marginVertical",
    "marginHorizontal",
    "gap",
    "rowGap",
    "columnGap",
    "fontSize",
    "borderRadius",
  ];

  for (const prop of SCALED) {
    test(`${prop}: a bare number is refused`, () => {
      assert.ok(flagged(`const s = { ${prop}: 12 };`), `${prop} accepted a bare number`);
    });
  }

  test("a bare number inside a conditional, logical or arithmetic value is refused", () => {
    assert.ok(flagged("const s = { fontSize: isLandscape ? 14 : 18 };"), "a conditional value");
    assert.ok(flagged("const s = { paddingBottom: inset || 12 };"), "a logical value");
    assert.ok(flagged("const s = { paddingBottom: bottomInset + 120 };"), "an arithmetic value");
    assert.ok(flagged("const s = { fontSize: FontSize.xs - 2 };"), "an offset from a token");
    assert.equal(flagged("const s = { fontSize: isLandscape ? FontSize.sm : FontSize.md };"), false);
    assert.equal(flagged("const s = { borderRadius: size / 2 };"), false, "a ratio is not a step");
    assert.ok(flagged("const s = { borderRadius: size / 2 + 4 };"), "an offset beside a ratio");
  });

  test("a negative literal is refused too — it parses as a unary expression", () => {
    // One selector alone leaves half the scale unguarded, which is the whole
    // reason there are two.
    assert.ok(flagged("const s = { marginTop: -8 };"), "a negative margin was accepted");
    assert.ok(flagged("const s = { marginHorizontal: -4 };"));
  });

  test("a decimal is refused", () => {
    assert.ok(flagged("const s = { padding: 2.5 };"));
  });
});

describe("the bare-number rule refuses nothing it should not", () => {
  // The floor. Every assertion above still passes if the selector matched
  // everything, and a rule that fires on `flex: 1` would be turned off within
  // a day — after which none of it is enforced at all.
  const ALLOWED: [string, string][] = [
    ["a token", "const s = { padding: Spacing.md };"],
    ["zero", "const s = { padding: 0 };"],
    ["a named constant", "const s = { padding: CARD_GAP };"],
    ["a property that is not on a scale", "const s = { flex: 1 };"],
    ["a width", "const s = { width: 260 };"],
    ["a height", "const s = { height: 44 };"],
    ["a z-index", "const s = { zIndex: 110 };"],
    ["an opacity", "const s = { opacity: 1 };"],
    ["a number that is not in a style object", "const timeout = 12;"],
  ];

  for (const [label, code] of ALLOWED) {
    test(`${label} is accepted`, () => {
      assert.ok(!flagged(code), `${label} was refused: ${code}`);
    });
  }
});

describe("a design token written as a string", () => {
  const asString = (code: string) => violations(code, selectors.TOKEN_AS_STRING) > 0;
  const asTemplate = (code: string) => violations(code, selectors.TOKEN_AS_TEMPLATE) > 0;

  test("is refused — it type-checks and renders as nothing", () => {
    assert.ok(asString('const s = { color: "Colors.success" };'));
    assert.ok(asString('const s = { color: "Spacing.md" };'));
  });

  test("is refused in a template literal too", () => {
    assert.ok(asTemplate("const s = { color: `Colors.gold` };"));
  });

  test("the token referenced properly is accepted", () => {
    assert.ok(!asString("const s = { color: Colors.success };"));
    assert.ok(!asTemplate("const s = { color: Colors.success };"));
  });

  test("an unrelated string is accepted", () => {
    assert.ok(!asString('const s = { color: "red" };'));
    assert.ok(!asString('const label = "Colors are nice";'));
  });
});

describe("44 in a size property is the touch floor, written as a number", () => {
  const touch = (code: string) => violations(code, selectors.TOUCH_TARGET_LITERAL) > 0;

  for (const prop of ["minHeight", "minWidth", "height", "width"]) {
    test(`${prop}: 44 is refused`, () => {
      assert.ok(touch(`const s = { ${prop}: 44 };`));
    });
  }

  test("the token itself is accepted", () => {
    assert.ok(!touch("const s = { minHeight: TOUCH_TARGET_MIN };"));
  });

  // Each of these is a real style in this repo, and none of them is a touch target.
  test("a size that is not the floor is accepted", () => {
    assert.ok(!touch("const s = { minWidth: 0 };"), "the flex truncation idiom");
    assert.ok(!touch("const s = { minWidth: 28 };"), "a badge");
    assert.ok(!touch("const s = { minHeight: 120 };"), "a text area");
    assert.ok(!touch("const s = { minHeight: 52 };"), "MenuButton's md step");
  });

  // The rule sees a style object, never who wears it, so it cannot tell a control from a
  // trophy badge that happens to be 44 across. The escape is the one the design system
  // already allows for the scaled literals, and it makes the distinction say itself.
  test("a decorative box takes a named constant", () => {
    assert.ok(!touch("const TROPHY_D = 44; const s = { width: TROPHY_D };"));
  });

  test("44 outside a size property is accepted", () => {
    assert.ok(!touch("const s = { lineHeight: 44 };"));
    assert.ok(!touch("export const TOUCH_TARGET_MIN = 44;"));
    assert.ok(!touch("const n = 44;"));
  });
});

describe("a bare millisecond is refused wherever Reanimated takes one", () => {
  const timed = (code: string) => violations(code, selectors.TIMING_LITERAL) > 0;

  test("the object form — withTiming's config", () => {
    assert.ok(timed("withTiming(1, { duration: 320 });"));
    assert.ok(timed("const r = { delay: 80, duration: 1250 };"));
  });

  // The half the first version of this rule could not see: a layout-animation
  // builder takes its milliseconds as a call argument, so `FadeIn.duration(280)`
  // survived a migration that swept every object property in the same file.
  test("the builder form — a layout animation's own call", () => {
    assert.ok(timed("const e = FadeIn.duration(280);"));
    assert.ok(timed("const e = FadeOut.duration(200).delay(80);"));
  });

  test("a Motion step is accepted in either form", () => {
    assert.ok(!timed("withTiming(1, { duration: Motion.duration.travel });"));
    assert.ok(!timed("const e = FadeIn.duration(Motion.duration.reveal);"));
  });

  test("a named constant is accepted — that is the escape for what is not motion", () => {
    assert.ok(!timed("const s = { duration: Reading.notice };"));
    assert.ok(!timed("const s = { delay: LEAD_MS + i * PHASE_MS };"));
  });

  test("zero is accepted, and so is a duration that is not a timing", () => {
    assert.ok(!timed("withTiming(1, { duration: 0 });"));
    assert.ok(!timed("const meta = { title: 'x' };"));
  });

  test("a particle's life in seconds, bare or drawn from a range", () => {
    assert.ok(timed("out.push({ x, life: 0.05, col });"));
    assert.ok(timed("out.push({ x, life: 2, col });"));
    assert.ok(timed("out.push({ x, life: R(0.25, 0.4), col });"));
    assert.ok(!timed("out.push({ x, life: R(...Dust.moteLifeSec), col });"));
    assert.ok(!timed("out.push({ x, life: Handoff.clockInMs, col });"));
    assert.ok(!timed("const P = { x: 0, life: 6 } as const;"));
  });
});

describe("a face or a tracking comes from Font and Tracking", () => {
  const typeFlagged = (code: string) => violations(code, selectors.TYPE_LITERAL) > 0;

  for (const code of [
    `const s = { fontFamily: "SpecialGothic_Name" };`,
    `const s = { fontFamily: 'SpecialGothic_Text' };`,
    `const s = { letterSpacing: 0.5 };`,
    `const s = { letterSpacing: 1 };`,
    `const s = { letterSpacing: -0.2 };`,
    `const s = { "fontFamily": "SpecialGothic_Text" };`,
    `const s = { "letterSpacing": 1 };`,
    "const s = { fontFamily: `SpecialGothic_Name` };",
    `const s = { letterSpacing: big ? 1 : Tracking.title };`,
    `const s = { letterSpacing: big ? Tracking.title : -0.2 };`,
    `const s = { fontFamily: bold ? "SpecialGothic_Name" : Font.text };`,
  ]) {
    test(`flags ${code}`, () => assert.ok(typeFlagged(code)));
  }

  for (const code of [
    `const s = { fontFamily: Font.title };`,
    `const s = { letterSpacing: Tracking.title };`,
    `const s = { letterSpacing: FontSize.sm * Tracking.caps * u };`,
    `const Font = { inter: "SpecialGothic_Text" };`,
    `const s = { letterSpacing: big ? Tracking.title : Tracking.caps };`,
    `const s = { letterSpacing: -Tracking.title };`,
  ]) {
    test(`passes ${code}`, () => assert.ok(!typeFlagged(code)));
  }
});

describe("the selectors under test are the ones that ship", () => {
  // Without this the suite could pass against selectors nobody runs.
  test("eslint.config.js uses each of them by reference", () => {
    const config = require("../../eslint.config.js") as {
      rules?: Record<string, unknown>;
    }[];
    const restricted = config
      .flatMap((block) => {
        const rule = block.rules?.["no-restricted-syntax"];
        return Array.isArray(rule) ? rule.slice(1) : [];
      })
      .filter((entry): entry is { selector: string } => typeof entry === "object" && entry !== null);

    const shipped = restricted.map((entry) => entry.selector);
    for (const name of [
      "SCALED_LITERAL",
      "TIMING_LITERAL",
      "TOKEN_AS_STRING",
      "TOKEN_AS_TEMPLATE",
      "TOUCH_TARGET_LITERAL",
      "TYPE_LITERAL",
    ] as const) {
      assert.ok(
        shipped.includes(selectors[name]),
        `${name} is not among the selectors eslint.config.js enforces`
      );
    }
  });
});
