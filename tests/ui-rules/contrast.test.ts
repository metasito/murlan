// WCAG 2.x contrast audit for lib/theme.ts text colors. Palette-wide tokens
// are measured against bg, bgCard and the felt's middle stop. The styles that draw inside the
// table are measured against every stop of every felt by tests/native/tableTextContrast.test.tsx,
// which reads them from the modules' own StyleSheets.
//
// This exists so a future palette edit can't silently regress accessibility —
// see lib/theme.ts "Text colors" section.
//
// Imports lib/tokens — the same palette — not lib/theme, whose Shadow helper pulls
// react-native in; that and the extension — docs/agents/checks.md, "Node's TypeScript loader".
import { Colors, Gradient, FeltGradients, Enamel, Menu, NoticePalette, RoomGround, Selected, TableLook, TablePlain, over } from "../../lib/tokens.ts";
import { contrastRatio, relativeLuminance } from "../../lib/contrast.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { BODY_MIN, LARGE_MIN, resolve } from "../helpers/contrastColours.ts";

test("lib/contrast reads hex pairs either way round, from 1:1 to 21:1", () => {
  assert.equal(relativeLuminance([255, 255, 255]), 1);
  assert.equal(relativeLuminance([0, 0, 0]), 0);
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#FFFFFF", "#000000"), 21);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
  for (const bad of ["#fff", "#ffffff80", "ffffff", "#gggggg", "rgba(0,0,0,1)"]) {
    assert.throws(() => contrastRatio(bad, "#000000"), new RegExp(bad.replace(/[()]/g, "\\$&")));
  }
});

const SURFACES = {
  bg: Colors.bg,
  bgCard: Colors.bgCard,
  felt: Colors.felt,
  panel: Colors.panel,
} as const;

test("the notice palette holds every shape, each with a tone", () => {
  assert.deepEqual(Object.keys(NoticePalette).sort(), ["bar", "chip", "float", "panel", "pill"]);
  for (const tones of Object.values(NoticePalette)) assert.ok(Object.keys(tones).length > 0);
});

for (const [shape, tones] of Object.entries(NoticePalette)) {
  for (const [tone, paint] of Object.entries(
    tones as Record<string, { fill: string; ink: string; strong: string; warn?: string; top?: string; quiet?: string }>
  )) {
    test(`a ${tone} notice ${shape}'s every ink clears body contrast on every felt stop`, () => {
      const inks = Object.entries({ ink: paint.ink, strong: paint.strong, warn: paint.warn, quiet: paint.quiet }).filter(([, ink]) => ink !== undefined);
      for (const [felt, gradient] of Object.entries(FeltGradients)) {
        // A mark with no plate is a seat's, which stands in the room.
        const under = paint.fill === Colors.bgClear ? [TablePlain[felt as keyof typeof TablePlain].room] : gradient;
        for (const stop of under) {
          for (const surface of [paint.fill, paint.top ?? paint.fill].map((fill) => resolve(fill, stop))) {
            for (const [which, ink] of inks as [string, string][]) {
              const ratio = contrastRatio(resolve(ink, surface), surface);
              assert.ok(ratio >= BODY_MIN, `${shape}.${tone}.${which} over ${felt} ${stop} is only ${ratio.toFixed(2)}:1`);
            }
          }
        }
      }
    });
  }
}

function ratioAgainstAllSurfaces(color: string): Record<keyof typeof SURFACES, number> {
  const out = {} as Record<keyof typeof SURFACES, number>;
  for (const [name, bgHex] of Object.entries(SURFACES)) {
    out[name as keyof typeof SURFACES] = contrastRatio(resolve(color, bgHex), bgHex);
  }
  return out;
}

// --- Body text: must hit 4.5:1 on every surface it appears on --------------
// These colors are used for ordinary paragraph/label text throughout the app
// (menus, banners, in-game HUD over the felt), so they must clear the body
// threshold on bg, bgCard, AND felt.

const BODY_TEXT_COLORS: Record<string, string> = {
  white: Colors.white,
  text: Colors.text,
  textSecondary: Colors.textSecondary,
  textMuted: Colors.textMuted,
  gold: Colors.gold,
  goldLight: Colors.goldLight,
  goldLit: Colors.goldLit,
  copper: Colors.copper,
  accentText: Colors.accentText,
  accentTextBright: Colors.accentTextBright,
  headingText: Colors.headingText,
  controlInk: Colors.controlInk,
  loss: Colors.loss,
  success: Colors.success,
};

for (const [name, color] of Object.entries(BODY_TEXT_COLORS)) {
  test(`Colors.${name} passes body text contrast (>=${BODY_MIN}:1) on every surface`, () => {
    const ratios = ratioAgainstAllSurfaces(color);
    for (const [surface, ratio] of Object.entries(ratios)) {
      assert.ok(
        ratio >= BODY_MIN,
        `Colors.${name} vs ${surface} is only ${ratio.toFixed(2)}:1, needs >=${BODY_MIN}:1 for body text`
      );
    }
  });
}

// --- Large-only text: colors known to only clear the large-text bar --------
// These are documented as large-text-safe, not body-text-safe. If one of
// these ever creeps up to BODY_MIN it's a welcome improvement (test still
// passes); if it drops below LARGE_MIN, that's a real regression.

const LARGE_ONLY_TEXT_COLORS: Record<string, string> = {
  goldDark: Colors.goldDark,
  info: Colors.info,
  // A fill: MenuButton's danger variant. It clears 4.5:1 on no surface the app has, so text may only reach
  // for it at >=18pt, or >=14pt bold — which in these units is 19px.
  danger: Colors.danger,
};

/** Tokens never drawn as text on the felt or a panel, so those surfaces do not apply. */
const NOT_ON_FELT = new Set(["danger"]);

for (const [name, color] of Object.entries(LARGE_ONLY_TEXT_COLORS)) {
  test(`Colors.${name} clears large-text contrast (>=${LARGE_MIN}:1) on every surface`, () => {
    const ratios = ratioAgainstAllSurfaces(color);
    for (const [surface, ratio] of Object.entries(ratios)) {
      if ((surface === "felt" || surface === "panel") && NOT_ON_FELT.has(name)) continue;
      assert.ok(
        ratio >= LARGE_MIN,
        `Colors.${name} vs ${surface} is only ${ratio.toFixed(2)}:1, needs >=${LARGE_MIN}:1 even for large text`
      );
    }
  });
}

// --- The specific regression this test file exists to catch ----------------

test("Colors.dangerDim (move-rejection text) no longer fails contrast", () => {
  const ratios = ratioAgainstAllSurfaces(Colors.dangerDim);
  assert.ok(ratios.bg >= BODY_MIN, `dangerDim vs bg: ${ratios.bg.toFixed(2)}:1`);
  assert.ok(ratios.bgCard >= BODY_MIN, `dangerDim vs bgCard: ${ratios.bgCard.toFixed(2)}:1`);
  assert.ok(ratios.felt >= LARGE_MIN, `dangerDim vs felt: ${ratios.felt.toFixed(2)}:1`);
});

test("Colors.textMuted clears body text contrast on felt (the previously-failing surface)", () => {
  const ratio = contrastRatio(resolve(Colors.textMuted, Colors.felt), Colors.felt);
  assert.ok(ratio >= BODY_MIN, `textMuted vs felt: ${ratio.toFixed(2)}:1`);
});

// --- Each ink on the flat fill it is drawn on ------------------------------

for (const [name, ink, fill] of [
  ["actionInk on action", Colors.actionInk, Colors.action],
  ["chosenInk on Selected", Colors.chosenInk, Selected.backgroundColor],
  ["chosenInkQuiet on Selected", Colors.chosenInkQuiet, Selected.backgroundColor],
  ["controlInk on control", Colors.controlInk, Colors.control],
  ["markInk on mark", Colors.markInk, Colors.mark],
  ["avatarInk on avatar", Colors.avatarInk, Colors.avatar],
] as const) {
  test(`${name} clears body text contrast`, () => {
    const ratio = contrastRatio(ink, fill);
    assert.ok(ratio >= BODY_MIN, `${name}: ${ratio.toFixed(2)}:1`);
  });
}

test("Colors.dangerInk on Colors.danger clears body text contrast (button labels at every size)", () => {
  // components/MenuButton.tsx renders dangerInk in Font.title on a Colors.danger fill, down to
  // FontSize.md at size sm, under the 19px bold large-text bar.
  const ratio = contrastRatio(Colors.dangerInk, Colors.danger);
  assert.ok(ratio >= BODY_MIN, `dangerInk vs danger: ${ratio.toFixed(2)}:1`);
});

// --- The table's keys (components/table/actions.tsx) --
// The label shrinks under the large-text bar on a small phone, so body contrast applies throughout.
test("the keys' labels clear body text contrast on their faces", () => {
  for (const [what, ink, face] of [
    ["Gioca", TableLook.ink, TableLook.gold],
    ["Passa", Colors.white, Colors.danger],
    ["a key with nothing to play", over(TableLook.off.face, TableLook.gold, 0.72), TableLook.off.face],
  ] as const) {
    const ratio = contrastRatio(ink, face);
    assert.ok(ratio >= BODY_MIN, `${what}: ${ratio.toFixed(2)}:1`);
  }
});

// components/MenuButton.tsx's own primary label — the reference the two above
// are held to. The menu's button is one flat colour; the rest are the match board's pressed key.
const MENU_BUTTON_GRADIENT_STOPS = [
  ...new Set([Colors.action, ...Gradient.menuButtonPressed]),
];

for (const stop of MENU_BUTTON_GRADIENT_STOPS) {
  test(`MenuButton's primary label (Colors.actionInk) clears body text contrast on gradient stop ${stop}`, () => {
    const ratio = contrastRatio(Colors.actionInk, stop);
    assert.ok(ratio >= BODY_MIN, `actionInk vs ${stop}: ${ratio.toFixed(2)}:1`);
  });
}

// --- Words on a room and on the panels that stand in it (components/RoomBackdrop.tsx, components/Panel.tsx) --

const ROOMS = Object.keys(RoomGround) as (keyof typeof RoomGround)[];
const ROOM_WORDS = { text: Colors.text, textSecondary: Colors.textSecondary, textMuted: Colors.textMuted, accentText: Colors.accentText };

for (const room of ROOMS) {
  const lit = over(RoomGround[room][0], Menu.shade, Menu.quiet);
  for (const [on, surface] of Object.entries({ room: lit, foot: Menu.foot[room], panel: resolve(Enamel.ground, lit) })) {
    test(`words clear body contrast on ${room}'s ${on}`, () => {
      for (const [name, ink] of Object.entries(ROOM_WORDS)) {
        const ratio = contrastRatio(resolve(ink, surface), surface);
        assert.ok(ratio >= BODY_MIN, `${name} vs ${surface} is only ${ratio.toFixed(2)}:1`);
      }
    });
  }
}
