// Design tokens. No runtime react-native import, so this is loadable outside a
// bundler (tests import it directly). `theme.ts` re-exports everything here and
// adds the platform-aware Shadow.
import type { StyleProp, TextStyle, ViewStyle } from "react-native";

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const channels = hex.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (channels) return { r: +channels[1], g: +channels[2], b: +channels[3] };
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

/**
 * A hex or `rgb()`/`rgba()` colour at the given opacity (replacing any it carries), as the `rgba()` string a View style prop
 * takes. SVG strokes/fills carry their own separate opacity attribute and
 * never need this — it exists for the props that don't.
 */
export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** `top` at `alpha` laid over the opaque `base`, as one opaque hex: the same colour on every backdrop. */
export function over(base: string, top: string, alpha: number): string {
  const b = hexToRgb(base);
  const t = hexToRgb(top);
  const mix = (from: number, to: number) => Math.round(from + (to - from) * alpha).toString(16).padStart(2, "0");
  return `#${mix(b.r, t.r)}${mix(b.g, t.g)}${mix(b.b, t.b)}`.toUpperCase();
}

const GOLD = '#C9A84C';
const PEWTER = '#BFC3C8';
const BRIGHT = '#FFD21E';
const BRIGHT_LIT = '#FFE27A';
const BRIGHT_SIDE = '#B98600';
const ON_BRIGHT = '#0C0C10';
const IVORY = '#F6F2EC';
const INK = '#12131B';
/** The chosen one of several: gold is kept for what to do now. */
const CHOSEN = '#F8F4EA';
const SURFACE = '#1D1F2C';
const SUCCESS = '#4CAF50';
// White words clear body contrast on this; on the menu's own red (`Menu.mark`) they do not.
const DANGER = '#D9281F';
/** What the selected state lays over an opaque surface, and the gold scale's chip step. */
const GOLD_MUTED_ALPHA = 0.15;
const light = (alpha: number) => withAlpha('#FFFFFF', alpha);

// The gold, felt and copper names are the table's alone: every other call site takes a role from `Colors`.
const Palette = {
  bg:           '#0B1030',
  // `bg` at zero alpha, for the clear end of a fade over it. Spelt out rather
  // than 'transparent': a gradient blends its stops non-premultiplied, so a
  // stop of another hue reads as grey at half strength (see `clear`, below).
  bgClear:      'rgba(11,16,48,0)',
  bgCard:       INK,
  bgSurface:    SURFACE,
  bgElevated:   '#2A2D3D',

  felt:         '#0B3B25',
  feltDark:     '#082B1A',

  gold:         GOLD,
  goldLight:    '#E2C06A',
  // The lit end of the gold: what the lamp leaves on a gold surface that is
  // currently the table's own subject — the seat on move, the turn chip, GIOCA.
  goldLit:      '#F3E0A6',
  goldLitDisc:  'rgba(243,224,166,0.7)', // a lit disc's border: the seat on move, a notice's disc
  // A loss that is not an error: the match board's falling rating. Red would read as alarm on the felt.
  copper:       '#E0A47A',
  goldDark:     '#A8832B',
  goldDim:      '#A07830',
  // Gold alpha scale. Pick by role, not by eye.
  goldGhost:  'rgba(201,168,76,0.06)', // wash behind large areas
  goldMuted:  withAlpha(GOLD, GOLD_MUTED_ALPHA), // chips, inactive pills
  goldSoft:   'rgba(201,168,76,0.2)',  // dividers, resting borders
  goldBorder: 'rgba(201,168,76,0.3)',  // card and row edges
  goldStrong: 'rgba(201,168,76,0.5)',  // active/selected, focus rings

  // WCAG ratios are enforced by tests/ui-rules/contrast.test.ts against bg, bgCard and felt.
  white:        '#FFFFFF',
  text:         IVORY,
  textPrimary:  '#FFFFFF',
  textSecondary: withAlpha(IVORY, 0.78),
  textMuted:    withAlpha(IVORY, 0.62),

  // The one green: online, success, verified.
  success:      SUCCESS,
  successMuted: withAlpha(SUCCESS, 0.15),
  // Notices only, never a team.
  info:         '#6b8ef5',
  // Alarm: error state and destructive action. Pick by role, not by eye.
  danger:       DANGER,                       // fills, borders, icons, text at the large-text bar; white on it reads as body text
  dangerDim:    '#FF9089',                    // the same alarm below that bar
  dangerScrim:  withAlpha(DANGER, 0.92),      // the lobby's error banner
  redMuted:     withAlpha(DANGER, 0.15),      // the error box's wash, bordered by dangerDim
  // The lantern mockup's #turn.ok and #turn.bad: the turn pill carrying the connection, and `offline*`
  // also a refusal's float.
  onlineInk:    '#D4ECCE',
  onlineEdge:   'rgba(143,191,138,0.7)',
  onlineDot:    '#8FBF8A',
  offlineInk:   '#FFCFC6',
  offlineEdge:  '#D0574B',
  offlineDot:   '#E0806F',
  // The turn chip in the last seconds of the viewer's own clock.
  ember:        '#FF8A5C',              // border
  emberGlow:    '#FF6E3C',
  emberDot:     '#FF7A45',
  emberLabel:   '#FFD2B8',
  emberCount:   '#FFB08A',

  // Printed-stock face: warm white in the light, cooling toward the edge.
  cardPaper:    '#FDFAF4',
  cardPaperMid: '#FAF7F0',
  cardPaperEdge:'#EAE6DC',
  // Engraved line work on the face — neutral, so it never fights the suit colour.
  cardInk:      '#26323C',
  cardEdge:     'rgba(90,78,52,0.45)',
  // The paper ramp's own shade seen edge-on: a card's lip, and the who-starts tile's.
  cardLip:      '#D6D0BC',

  // Traditional red/black. Suit identity is carried by the pip glyph, so colour
  // is not the only channel. Role: card suit ink, on the card face or anywhere
  // else a suit glyph is drawn.
  spade:        '#1A1A1A',
  heart:        '#C8102E',
  diamond:      '#C8102E',
  club:         '#1A1A1A',
  // The optional four-colour deck's two extra inks (settings.fourColourSuits).
  diamondBlue:  '#0D47A1',
  clubGreen:    '#256B28',

  // What a shadow is cast in. `Shadow.*` (lib/theme.ts) is the same colour
  // pre-applied; this is for the shadows whose radius scales with the card.
  shadow:       '#000000',
  border:       light(0.12),
  borderStrong: light(0.22),
  track:        light(0.12), // an empty progress line
  badgeInk:     '#241A06',                // text on a gold badge
  overlay:      'rgba(4,3,8,0.62)',
  overlayStrong:'rgba(4,6,20,0.9)',

  // Bomb and royal-straight emphasis. Deliberately outside the danger family:
  // these mark a dramatic play, not an error.
  bombText:     '#FF8080',
  bombFill:    'rgba(255,80,80,0.22)',

  podiumGold:   GOLD,
  podiumSilver: PEWTER,
  podiumBronze: '#CD7F32',
};

const PANEL_LIT = '#1C1E2B';

export const Colors = {
  ...Palette,

  // The screen's main action, and what is drawn on it.
  action:       BRIGHT,
  actionLit:    '#FFF0AE',
  actionSide:   BRIGHT_SIDE,
  actionDeep:   '#A37700',
  actionInk:    ON_BRIGHT,
  iconInk:      INK, // two icons drawn a shade off the ink beside them, on the action and on a mark

  // What is chosen or switched on.
  chosen:       CHOSEN,
  chosenInk:    ON_BRIGHT,
  chosenInkQuiet: '#4A4A52',
  chosenInkFaint: withAlpha(ON_BRIGHT, 0.25),
  chosenKnob:   INK,
  knob:         IVORY,      // a slider's
  scrubKnob:    BRIGHT_LIT, // the replay's

  // Anything else that is pressed. A secondary button is only an outline.
  control:      SURFACE,
  controlWash:  light(0.05),
  controlTint:  light(0.12),
  controlTrack: Palette.bgElevated,
  controlInk:   IVORY,
  controlOutline: light(0.5),
  controlOutlinePressed: Palette.white,
  controlEdge:  light(0.18),
  controlEdgeSoft: light(0.12),
  controlEdgePressed: light(0.4),
  focusRing:    BRIGHT,

  // Words, numbers and glyphs on a screen or a panel, never on a control or a chosen fill.
  accentText:   BRIGHT,
  accentTextBright: BRIGHT_LIT,
  headingText:  IVORY,
  loss:         Palette.copper,

  // A solid spot that is neither an action nor a choice: a count, a win, progress.
  mark:         BRIGHT,
  markInk:      ON_BRIGHT,

  fill:         light(0.05),
  fillStrong:   light(0.1),
  edgeFaint:    light(0.08),
  edgeSoft:     light(0.13),
  edge:         light(0.18),
  edgeStrong:   light(0.35),

  dangerInk:    Palette.white,
  dangerSide:   '#8C0F0A',
  dangerFill:   Palette.redMuted,

  panelLit:     PANEL_LIT,
  panel:        INK,
  panelFoot:    '#0D0E15',
  backdropFoot: '#070B24',

  avatar:       '#22318F',
  avatarInk:    IVORY,

  // A card back where no art is drawn: under the art while it loads, and the home screen's cards.
  cardBackLit:  PANEL_LIT,
  cardBack:     INK,
  cardBackInk:  BRIGHT,
  cardBackEdge: BRIGHT_SIDE,
};

export const Pewter = PEWTER;

/** The rounded table's own colours: its top row, seats, keys, and the light that says whose turn it is. */
export const TableLook = {
  ink: '#12131B',
  inkEdge: 'rgba(255,255,255,0.13)',
  ivory: '#F6F2EC',
  onIvory: '#0C0C10',
  gold: '#FFD21E',
  goldSide: '#B98600',
  red: '#EE2A1F',
  /** Words beside the main ones: a pass, the points' target. */
  quiet: '#C9D4F5',
  track: { dark: 'rgba(255,255,255,0.14)', gold: 'rgba(12,12,16,0.2)' },
  /** A key with nothing to play, drawn as an outline. */
  off: { face: '#14151C', side: '#0A0B10', gold: { edge: 'rgba(255,210,30,0.55)', ink: 'rgba(255,210,30,0.72)' }, red: { edge: 'rgba(238,42,31,0.7)', ink: '#F2473D' } },
  keyLip: 'rgba(255,255,255,0.45)',
  medal: { right: ['#2FB39F', '#0C5C52'], top: ['#F2BE55', '#A8701A'], left: ['#EDE6D8', '#A79C88'], rim: '#15161D', edge: '#6D7184' },
  shade: 'rgba(0,2,20,0.35)',
  /** Over the hand while there is nothing to do with it. */
  unlit: 'rgba(0,0,0,0.08)',
  /** What the turn's light is made of, over the cloth's own (scripts/bake-table-light.mjs). */
  lamp: '#FFF1D6',
} as const;

/** The medals a player's figure may stand out of (components/figureModel.ts), each from its lit top to its foot. */
export const FigureMedals = [
  TableLook.medal.right,
  TableLook.medal.top,
  TableLook.medal.left,
  ['#A68BF0', '#4C3399'],
  ['#FF8E72', '#A33A24'],
  ['#7FBDF5', '#23609C'],
] as const;

/** A podium medal's metal, struck round its `podium*` colour: the lit edge, the shade, the bezel's foot and the engraved trophy. */
export const PodiumMetal = {
  gold: { light: '#FFF1BF', mid: Colors.podiumGold, deep: '#8F6A1E', edge: '#6B4C12', ink: '#3A2705' },
  silver: { light: '#FFFFFF', mid: Colors.podiumSilver, deep: '#7F868E', edge: '#565D65', ink: '#22282E' },
  bronze: { light: '#FFD3A3', mid: Colors.podiumBronze, deep: '#7A4216', edge: '#57300F', ink: '#2E1605' },
} as const;

/** A team's colour, the same on every screen. */
export const TeamColor = { A: Colors.mark, B: Pewter } as const;
export type Team = keyof typeof TeamColor;
/** A team ring's stroke, in the unit of whatever draws it. */
export const TEAM_RING = 1.5;

/** The selected state of a chip, a segment or a picker tile: ivory, with ink on it. */
export const Selected = {
  borderWidth: 1,
  borderColor: Colors.chosen,
  backgroundColor: Colors.chosen,
} as const satisfies ViewStyle;

// Black washes for depth and modal backdrops.
export const Scrim = {
  subtle: 'rgba(0,0,0,0.1)',
  soft:   'rgba(0,0,0,0.22)',
  medium: 'rgba(0,0,0,0.35)',
  heavy:  'rgba(0,0,0,0.6)',
  // For a wash animated by opacity: the view's opacity is then the darkness.
  solid:  'rgba(0,0,0,1)',
} as const;

// White lifts on dark surfaces: inner edges, glass highlights.
export const Highlight = {
  faint: 'rgba(255,255,255,0.03)',
  soft:  'rgba(255,255,255,0.06)',
  clear: 'rgba(255,255,255,0.12)',
} as const;

/**
 * One hairline of light along a surface's top edge: the cue that it has a
 * thickness and is facing up. The inset and the tint are the only things a
 * caller varies — a card is inset by a proportion of its own width, a panel by
 * a fixed gutter.
 */
export const TopEdgeLight: ViewStyle = {
  position: "absolute",
  top: 0,
  left: "12%",
  right: "12%",
  height: 1,
  backgroundColor: Highlight.clear,
};

// Card face, lit from the top-left corner. Order is the gradient order.
export const CardFaceGradient = [
  Colors.cardPaper,
  Colors.cardPaperMid,
  Colors.cardPaperEdge,
] as const;

// The Lantern Table mockup's `gloss()`, in design points at reach 1 (components/table/cardGloss.ts).
export const CardGloss = {
  falloff: 440,
  squash: 1.2,
  spot: { radius: 85, color: '#FFF8E8', alpha: 0.3, mid: { at: 0.3, color: '#FFF4DE', alpha: 0.1 } },
  streak: { color: '#FFF6E4', reach: 260, travel: 0.7, width: 0.2, alpha: { floor: 0.05, lit: 0.22 } },
  // The materials mockup's `drawBack` glint, over a back's foil ink only (`foilGlint`).
  foil: { gold: '#FFEEBE', silver: '#E8F0FF', reach: 260, travel: 0.75, width: 0.42, alpha: { edge: 0.1, floor: 0.3, lit: 0.7 } },
} as const;

// A round's outcome on the felt: the mockup's `burstMotes`, `mwin` and `mlose` (#1469).
export const RoundMoment = {
  golds: ['#FFE2A8', '#E9C46A', '#FFF6D8'],
  motes: { won: 46, lost: 20 },
  lostScale: 0.7,
  ringPt: 14,
  speed: [30, 150],
  lifeSec: [0.9, 1.8],
  size: [0.6, 1.8],
  glow: 5,
  // The won round's top card: the card-glow mockup's `.card.hi`.
  litRingPt: 2,
  litGlowPt: 22,
  lostLevel: 0.8,
  lostLevelRate: 5,
  releaseRate: 3,
} as const;

// The turn hand-off: the mockup's `ember` along the rim, and its `.ring` transition, the outgoing
// clock out before the incoming in, at once under reduced motion (#1264).
export const Handoff = {
  emberHead: '#FFF1C8',
  emberTrail: '#FFD27A',
  emberMs: 380,
  headLifeSec: 0.05,
  trailLifeSec: [0.25, 0.4],
  clockOutMs: 100,
  clockInMs: 100,
} as const;

// The bomb's beat after its landing: the mockup's `bombFx` and `flash` (#1263).
export const BombFx = {
  /** White at the impact, the cloth's light round it, and nothing of it past `reach`: shares of the way to the farthest corner. */
  flash: { core: 'rgba(255,255,255,0.9)', bloom: 0.36, bloomAt: 0.2, reach: 0.5 },
  flashMs: 280,
  /** The least between two flashes, for a player light can hurt. */
  flashGapMs: 1000,
  sparks: ['#FFFFFF', '#FFC72C', '#FFF0B8'],
  sparkCount: 26,
  sparkSizes: [0.9, 1.4, 2],
  sparkLifeSec: [0.4, 0.95],
  ember: '#FFC72C',
  pieceCount: 11,
  /** Their radii; one in every `nearEvery` comes up toward the eye, growing by `nearGrow` a second. */
  pieceSizes: [8, 13],
  nearEvery: 4,
  nearGrow: 16,
  pieceLifeSec: [0.8, 1.25],
  emberCount: 18,
  emberLifeSec: [0.7, 1.3],
} as const;

/** One of a bomb's rings, drawn as lines about it, `off` points from its middle: a soft swell to its crest, and the hollow behind. */
export const RingLook = [
  { off: 0, width: 18, col: 'rgba(255,255,255,0.12)' },
  { off: 0, width: 8, col: 'rgba(255,255,255,0.2)' },
  { off: 0, width: 2.5, col: 'rgba(255,255,255,0.4)' },
  { off: -12, width: 10, col: 'rgba(0,0,0,0.16)' },
] as const;

/** A won match's pieces, in the opening's own three colours: thrown from the winner's frame, then falling over the whole table. */
export const SuitPieces = {
  thrown: 26,
  falling: 44,
  overSec: 1.1,
  size: [8, 15],
  colours: ['#FFC31F', '#FFFFFF', '#FF4B32'],
} as const;

// A seat down to its last card: the lantern mockup's `.badge.last` (#1259 D4 #4).
export const LastCard = {
  fill: Colors.danger,
  edge: '#FFB3A0',
  ink:  '#FFFFFF',
  glow: '#FF5A46',
} as const;

// The felt's card shadows, in points at card scale 1, blurs as CSS states them. The owner's ruling of
// 2026-11-03 (#1966) overrides the lantern mockup's: cards lie skin to skin, so a card on a card casts
// only `contact`, and on the felt `cast` falls a third of the mockup's (`fall`, `cast.blur`).
export const CardShadow = {
  cast: { blur: 3.5, alpha: 0.5 },
  contact: { y: 0.5, blur: 1 },
  alpha: { face: 0.3, back: 0.35, fan: 0.35 },
  fall: { x: 78, y: 90, drop: 1 },
  lifted: { y: 4, blur: 8, alpha: 0.3 },
  held: { x: -3, y: 1, blur: 7, alpha: 0.34 },
} as const;

// Design gate G1 (#1259 plan 4), tests/e2e/fixtures/card-glow: under a selected hand card and the going-out catch.
export const CardGlow = { color: '#FFD27A', alpha: 0.7, blur: 18 } as const;

// What a table notice paints, by shape and tone (components/table/TableNotice.tsx,
// its one reader).
export const NoticePalette = {
  pill: {
    neutral: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.quiet, strong: TableLook.gold, warn: Colors.dangerDim, dot: { color: TableLook.gold } },
    lit: {
      fill: TableLook.ink,
      edge: TableLook.gold,
      ink: TableLook.gold,
      strong: TableLook.gold,
      warn: Colors.dangerDim,
      glow: { color: TableLook.gold, opacity: 0.28 },
      dot: { color: TableLook.gold, glow: 1 },
    },
    urgent: {
      fill: TableLook.ink,
      edge: Colors.ember,
      ink: Colors.emberLabel,
      strong: Colors.emberCount,
      warn: Colors.emberCount,
      glow: { color: Colors.emberGlow, opacity: 0.5 },
      dot: { color: Colors.emberDot, glow: 1 },
    },
    ok: { fill: TableLook.ink, edge: Colors.onlineEdge, ink: Colors.onlineInk, strong: Colors.onlineInk, dot: { color: Colors.onlineDot } },
    bad: { fill: TableLook.ink, edge: Colors.offlineEdge, ink: Colors.offlineInk, strong: Colors.offlineInk, dot: { color: Colors.offlineDot } },
    solid: { fill: Colors.danger, edge: Colors.danger, ink: Colors.white, strong: Colors.white },
    gold: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.gold, strong: TableLook.gold },
  },
  bar: {
    neutral: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.ivory, strong: TableLook.ivory, warn: TableLook.gold, dot: { color: TableLook.quiet } },
    ok: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: Colors.onlineInk, strong: Colors.onlineInk, dot: { color: Colors.onlineDot } },
    bad: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: Colors.offlineInk, strong: Colors.offlineInk, dot: { color: Colors.offlineDot } },
    quiet: { fill: 'rgba(12,13,20,0.62)', edge: Colors.bgClear, ink: '#E8ECFF', strong: '#E8ECFF' },
  },
  chip: {
    neutral: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.quiet, strong: TableLook.quiet },
    lit: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.gold, strong: TableLook.gold },
  },
  float: {
    neutral: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.quiet, strong: TableLook.gold },
    bad: { fill: TableLook.ink, edge: Colors.offlineEdge, ink: Colors.offlineInk, strong: Colors.offlineInk, dot: { color: Colors.offlineDot } },
  },
  panel: {
    neutral: { fill: TableLook.ink, edge: TableLook.inkEdge, ink: TableLook.ivory, strong: TableLook.gold, quiet: TableLook.quiet, hairline: 'rgba(243,224,166,0.1)' },
  },
} as const;

/**
 * The gradients, together, so a drifted copy is visible as one.
 */
export const Gradient = {
  menuButtonPressed: [Colors.action, Colors.actionSide, Colors.actionDeep],
  menuCard: [Colors.panelLit, Colors.panel, Colors.panelFoot],
} as const;

/** A button face while a finger is down, by variant: the menu's flat buttons and the match board's keys. */
export const PressedFace = {
  primary: { backgroundColor: Colors.actionSide },
  secondary: { backgroundColor: Colors.controlTint, borderColor: Colors.controlOutlinePressed },
  ghost: { backgroundColor: Colors.fill },
} as const;


// Table colours, from the surface directly under the lamp out to the edge of its reach. Order is
// the falloff order: the first stop is the surface lit and the last is the surface barely lit.
//
// Every alternate is at or below the green's luminance at every stop, so the
// contrast ratios tests/ui-rules/contrast.test.ts pins against `Colors.felt` are a
// floor for all of them — pinned by tests/ui-rules/cosmetics.test.ts.
export const FeltGradients = {
  verde:    ['#2E9F62', '#23854F', '#186B41', '#0F4E31', '#093320'],
  blu:      ['#2F55DE', '#2444C4', '#1B35A2', '#13267A', '#0C1A56'],
  bordeaux: ['#9A3A5E', '#80304E', '#66263F', '#4C1C2F', '#331320'],
  rosso:    ['#CC4426', '#A93319', '#882611', '#641A0B', '#411006'],
  notte:    ['#566878', '#475765', '#394652', '#2B353F', '#1E252C'],
  petrolio: ['#219482', '#197A6B', '#125F53', '#0B473E', '#062D28'],
} as const;

/** Per felt: its room and its cloth in the flat, under the table's picture while it loads, and the dust a card raises off it, which is also the tint of its light. */
export const TablePlain = {
  verde:    { room: '#1C513A', cloth: '#1E6241', dust: '#C4E8CE' },
  blu:      { room: '#1D2779', cloth: '#2038A5', dust: '#C6D4FA' },
  bordeaux: { room: '#5D1E31', cloth: '#81223E', dust: '#F0CCD4' },
  rosso:    { room: '#6C1F1B', cloth: '#9A2B1E', dust: '#F6D2BE' },
  notte:    { room: '#212940', cloth: '#37455B', dust: '#CCD6E8' },
  petrolio: { room: '#1B453C', cloth: '#1E6354', dust: '#BFE9DF' },
} as const satisfies Record<keyof typeof FeltGradients, { room: string; cloth: string; dust: string }>;

/** The default felt. Anything not themed by the player's choice uses this. */
export const FeltGradient = FeltGradients.verde;

/** Card backs: one drawing, near black, each in its own tint from the middle to the edge, with its line in its ink. */
export const CardBacks = {
  smeraldo:   { field: ['#26453A', '#0A1611'], ink: '#FFC72C' },
  oro:        { field: ['#4A3D24', '#181208'], ink: '#FFC72C' },
  rubino:     { field: ['#4D222E', '#190A0F'], ink: '#FFC72C' },
  zaffiro:    { field: ['#263459', '#0A0F20'], ink: Pewter },
  inchiostro: { field: ['#303342', '#0F1016'], ink: '#FFC72C' },
} as const;

// Ordered by value, and only the order says so: nothing in slim, snug, cosy,
// wide or roomy tells a reader which of them is the wider step.
export const Spacing = {
  xxs: 2,
  xs: 4,
  slim: 6,
  sm: 8,
  snug: 10,
  cosy: 12,
  wide: 14,
  md: 16,
  roomy: 20,
  lg: 24,
  xl: 32,
  xxl: 40,
  xxxl: 48,
};

// iOS HIG's 44pt floor for a touch target. react-native-web reads `hitSlop`
// on nothing but the legacy Touchable, so on the shipped platform a control's
// own box is the whole target.
export const TOUCH_TARGET_MIN = 44;

/** Every menu screen's header, its hairline included: the back target and nothing more. */
export const SCREEN_HEADER_H = TOUCH_TARGET_MIN + 1;

// How long a press lasts before it is a hold. react-native-gesture-handler's
// own default, the number the thumb has learned elsewhere: shorter starts
// catching the slow taps of someone deciding which card to play.
export const LONG_PRESS_MS = 500;

/**
 * How dim a control goes while it is held, and while it is refusing.
 *
 * Two values, not a range: a press is feedback and a disabled control is a
 * statement, and a scale with a step between them invites a third.
 */
export const Opacity = {
  pressed: 0.8,
  disabled: 0.4,
};

/** A Pressable's `style` that dims it to `Opacity.pressed` while held; the press feedback of a control with no face of its own. */
export const pressDim =
  (...base: StyleProp<ViewStyle>[]) =>
  ({ pressed }: { pressed: boolean }): StyleProp<ViewStyle> => [...base, pressed && { opacity: Opacity.pressed }];

/** The home menu's and the opening's own colours. */
export const Menu = {
  night:      Colors.backdropFoot,
  words:      '#FFFFFF',
  line:       'rgba(255,255,255,0.88)',
  shade:      '#040308',
  action:     Colors.action,
  actionLit:  Colors.actionLit,
  actionSide: Colors.actionSide,
  actionInk:  Colors.actionInk,
  outline:    'rgba(255,255,255,0.55)',
  outlineSoft:'rgba(255,255,255,0.1)',
  mark:       '#EE2A1F',
  /** Each way to play's room without its picture, from its lit corner to its dark one. */
  room: {
    online:      ['#2334AB', '#12217F'],
    friends:     ['#9D224C', '#721232'],
    offline:     ['#A62D21', '#771A12'],
    passAndPlay: ['#1F6758', '#0F493C'],
  },
  /** How much of `shade` lies over a room behind a screen's words. */
  quiet: 0.35,
  /** What a screen's room looks like along its lower edge, for a list to fade into. */
  foot: { online: '#101B5F', friends: '#551028', offline: '#561410', passAndPlay: '#0E372F' },
  /** What a control not chosen, or a field to write in, sinks into: the room or the panel under it, darker. */
  well: 'rgba(0,0,0,0.28)',
  wellEdge: 'rgba(255,255,255,0.16)',
  /** A panel on each room: its hue at an eighth of the light, and a little of the room through it. */
  surface: {
    online:      'rgba(12,17,50,0.88)',
    friends:     'rgba(50,12,24,0.88)',
    offline:     'rgba(50,15,12,0.88)',
    passAndPlay: 'rgba(12,49,41,0.88)',
  },
  /** A dialog's own card on each room: a step lighter than a panel, and whole, so nothing it covers is read through it. */
  dialog: { online: '#111845', friends: '#451024', offline: '#451510', passAndPlay: '#0F4238' },
  /** `well` over that card, as one colour, for a list to fade into. */
  dialogWell: { online: '#0C1132', friends: '#320C1A', offline: '#320F0C', passAndPlay: '#0B3028' },
  /** A waiting card's panel, top and foot, and the brighter one set into it. */
  panel: {
    online:      { back: '#07134F', lit: ['#3E74FF', '#1436BE'] },
    friends:     { back: '#3E0524', lit: ['#FF5AA6', '#AF1259'] },
    offline:     { back: '#470D02', lit: ['#FF9638', '#CC4209'] },
    passAndPlay: { back: '#022F2B', lit: ['#2AD3BE', '#06796D'] },
  },
} as const;

/** What every object on a screen is made of (components/parts), each lit from above. */
export const Enamel = {
  slab:  { lit: '#24252B', foot: '#141519', lip: '#5A5B66', edge: '#2B2C33', side: '#060608', ink: '#FFFFFF' },
  track: { lit: '#0B0B0E', foot: '#15161A', under: 'rgba(255,255,255,0.16)', ink: 'rgba(255,255,255,0.78)' },
  ivory: { lit: '#FFFFFF', foot: '#EDE7DF', side: '#A8A199', ink: '#0C0C10' },
  gold:  { face: Colors.action, side: Colors.actionSide, lip: Colors.actionLit, ink: Colors.actionInk },
  red:   { face: Colors.danger, side: '#8F120B', lip: '#FFB9B0', ink: '#FFFFFF' },
  off:   { face: '#24252B', side: '#0A0B10', lip: '#3A3B44', ink: 'rgba(255,255,255,0.55)' },
  /** A key that has nothing to do yet and still answers: dark, its words in its own colour. */
  goldOff: { face: '#24252B', side: '#0A0B10', lip: '#3A3B44', ink: 'rgba(255,210,30,0.78)' },
  redOff:  { face: '#24252B', side: '#0A0B10', lip: '#3A3B44', ink: '#FF6A5E' },
  /** A figure's eyes: a bot's light through its visor, a person's are ink. */
  eyes:  { bot: '#FFF1D6', person: '#17171C' },
} as const;

/** The inside of each way to play's card, from its light to its far corner: what stands under its picture. */
export const RoomGround = {
  online:      ['#2350EE', '#08207E'],
  friends:     ['#D4215F', '#6A0631'],
  offline:     ['#C62A07', '#5E0B01'],
  passAndPlay: ['#0E8872', '#05483D'],
} as const;

/**
 * Which band a view paints in.
 *
 * Named because sibling order is not a statement: web and Android paint in
 * tree order and iOS does not, so anything sharing a stacking context says
 * where it sits or finds out on a device (#209). Every band is a role, so two
 * views at the same number are deliberately peers.
 */
export const Layer = {
  felt: 0,
  /** A seat's hand, held up before its own figure. */
  seatHand: 1,
  table: 2,
  /** The lamp's level over one hand, seat or pile card, face or back, and a face's lip, as the mockup's `#shade` over `#lit`. */
  levelShade: 3,
  /** Dust, sparks and rings off the cloth: out from under the cards, before the table in the tree at its own layer. */
  particles: 2,
  moment: 10,
  /** A won match's suit pieces: over the room the match ends in, under the board that stands in it. */
  matchPieces: 11,
  matchBoard: 12,
  rail: 20,
  /** Darkens the table and its HUD on iOS while the viewer's link is held, where `brightness()` cannot: over the rail, under every hint. */
  greyScrim: 25,
  hint: 30,
  /** A bomb's flash: over the table, its hand and its keys, for as long as it lasts. */
  flash: 35,
  /**
   * The turn countdown, and nothing else. A layer that holds the table covers
   * the cards and the buttons on purpose, but a clock the seat is being charged
   * for is not something a hold may take away — so it sits above every such
   * layer and below the banner band, which is news about the app rather than
   * about this turn.
   */
  clock: 40,
  band: 50,
  sheet: 60,
  held: 100,
  overlay: 300,
  banner: 9999,
  /** Above an ordinary banner: the connection itself is the news. */
  alert: 10000,
  /** Nothing may cover this: the app has stopped and is saying so. */
  blocking: 10001,
};

// The game table is built from fixed boxes — CARD_W/CARD_H, TOP_BAR_H, the
// avatar discs — and React Native scales `fontSize` by the OS text setting
// (up to ~3.1x on iOS) while leaving `width`, `height` and `lineHeight` alone.
// Capping degrades; `allowFontScaling={false}` would refuse. The menus scroll
// and stay fully scalable.
export const TABLE_FONT_SCALE_MAX = 1.2;

export const Radius = {
  sm: 8, md: 12, key: 14, lg: 20, xl: 32, full: 9999,
};

export const FontSize = {
  xs: 12, sm: 14, md: 15, lg: 18, xl: 22, xxl: 28, hero: 36,
};

// Ionicons strokes are 1/16 of the glyph, so the four sizes are the four stroke weights (#2243 option A).
export const IconSize = { s: 14, m: 18, l: 24, xl: 40 } as const;
export type IconStep = keyof typeof IconSize;
// Illustrations the owner kept off the scale (#2243); the guard `icon-size-scale` accepts only these and IconSize.
export const IconOversized = { replay: 28, globe: 56, globeSmall: 34 } as const;

// Weight comes from fontFamily, never fontWeight: the app bundles static font files,
// so iOS would otherwise synthesise the weight. Loaded faces are in app/_layout.tsx.
const Face = {
  tableText:  'SpecialGothic_Text',
  tableSmall: 'SpecialGothic_Small',
  tableBold:  'SpecialGothic_Name',
} as const;

/** `Face`'s own names are the table's alone, like the palette's gold. */
export const Font = {
  ...Face,
  display:    'SpecialGothic_Title',
  title:      Face.tableBold,
  name:       Face.tableSmall,
  text:       Face.tableText,
  textStrong: Face.tableText,
  small:      Face.tableBold,
} as const;

/** Letter spacing in points. */
export const Tracking = {
  /** Caps on the felt, as a share of the font size, and a title: every word is set at its face's own spacing. */
  caps: 0,
  title: 0,
  /** A room code, which is read out letter by letter. */
  code: 3,
  /** A card's rank: two glyphs drawn together read as one number. */
  rank: -0.5,
} as const;

export const Type = {
  display:    { fontFamily: Font.display,      fontSize: FontSize.hero, color: Colors.text },
  title:      { fontFamily: Font.display,      fontSize: FontSize.xxl,  color: Colors.text },
  heading:    { fontFamily: Font.display,      fontSize: FontSize.xl,   color: Colors.text },
  subheading: { fontFamily: Font.name,       fontSize: FontSize.md,   color: Colors.textSecondary },
  body:       { fontFamily: Font.text,       fontSize: FontSize.sm,   color: Colors.textSecondary },
  bodyStrong: { fontFamily: Font.textStrong, fontSize: FontSize.sm,   color: Colors.text },
  label:      { fontFamily: Font.name,       fontSize: FontSize.sm,   color: Colors.textSecondary },
  caption:    { fontFamily: Font.text,       fontSize: FontSize.xs,   color: Colors.textMuted },
  sectionLabel: { fontFamily: Font.name, fontSize: FontSize.sm, color: Colors.headingText },
  /** A felt key and a match-board button. The table sets the size and `Tracking.caps` against its scale. */
  key:        { fontFamily: Font.title,      textTransform: 'uppercase' },
} as const satisfies Record<string, TextStyle>;


/**
 * The game's sense of weight, and the scale that expresses it.
 *
 * **A card has weight, but never keeps you waiting for it.** Decided by the
 * owner against three moving alternatives (#126): a small load before it
 * leaves, 260ms of travel, and a settle on arrival with no visible bounce.
 * Weighted (380ms, spring overshoot) bought a bomb its sense of occasion by
 * taxing all thirteen singles in a hand; Crisp made the table read as a
 * utility rather than the cinematic one #98 chose.
 *
 * Every step is named for the role it plays, never for its number — a step
 * that exists because some component wanted 240ms is not a scale, which is
 * the trap #52 identified. Each carries its reduced form here, so a sweep
 * cannot invent one per call site.
 */
export const Motion = {
  duration: {
    /** A state registering, too short to read as movement — a chip toggling, a glyph swapping. */
    flash: 90,
    /** The answer to a finger: a press state, a selection lifting. */
    tap: 120,
    /** A notice's pill or panel arriving or leaving (D2, #1259). */
    notice: 160,
    /** Something moving a short way inside its own container. */
    shift: 200,
    /** Something crossing the table — the card in flight. The whole feel hangs on this one. */
    travel: 260,
    /** Something settling back after a beat: longer than the throw, so it outlasts the card's own landing. */
    shake: 360,
    /** Something arriving that was not there: a banner, an overlay, a hand dealt in. */
    reveal: 600,
    /** An ambient loop, and how long a moment holds before it releases. */
    dwell: 1200,
  },
  /**
   * What each step becomes when the player asked for less motion.
   *
   * Not "off": travel is what goes, and the state change stays legible. A card
   * that flew cross-fades in place instead. `null` means the step is already
   * short enough to leave alone.
   */
  reduced: {
    flash: null,
    tap: null,
    /** Fade in place: `noticeRise` drops the travel. */
    notice: null,
    /** Cross-fade in place, no travel. */
    shift: 0,
    /** Cross-fade in place, no travel. */
    travel: 0,
    shake: 0,
    /** Fade only. */
    reveal: 200,
    /** Hold at rest; do not loop. */
    dwell: null,
    /** A mark's fade is already in place: `noticeRise` drops the travel. */
    mark: null as { enter: number; exit: number } | null,
  },
  /**
   * A spring when the player caused it and is still touching it — picked up,
   * dragged, released; its arrival has to answer the finger, and a duration
   * cannot. A duration for everything the table does on its own, which must be
   * predictable and must line up with its neighbours; springs drift apart
   * under load.
   */
  /** Reanimated's own mass is 4, which would leave every one of these ringing at half its damping: each states 1. */
  spring: {
    settle:   { mass: 1, damping: 10, stiffness: 200 },
    gentle:   { mass: 1, damping: 10, stiffness: 180 },
    /** The home menu's hand, turned from one way to play to the next. */
    turn:     { mass: 1, damping: 22.6, stiffness: 200 },
    entrance: { mass: 1, damping: 12, stiffness: 200 },
    reveal:   { mass: 1, damping: 8,  stiffness: 150 },
    // Direct manipulation: the object must arrive under the finger with no
    // visible wobble, which means critical damping — damping = 2·sqrt(stiffness)
    // at unit mass. Anything below that overshoots and rings under the finger.
    pickup:   { mass: 1, damping: 37, stiffness: 340 },
    // Something dropped onto a surface: fast approach, one small bounce. A
    // damping ratio near 0.65 overshoots about 7% once; the second bounce is
    // half a percent, which is to say invisible.
    land:     { mass: 1, damping: 21, stiffness: 260 },
    /** The ivory key on its way along its track: no wobble. */
    key:      { mass: 1, damping: 32, stiffness: 260 },
    /** A pressed thing coming back up. */
    release:  { mass: 1, damping: 24, stiffness: 520 },
    /** A portrait dealt to its place, or making room for another. */
    dealt:    { mass: 1, damping: 22, stiffness: 210 },
  },
  // Gap between consecutive items in a run that should read as one gesture
  // (a hand being dealt) rather than as simultaneous appearance.
  stagger: {
    deal: 42,
  },
  /** The lantern mockup's `dealRun`: the first card's lead, each opponent slot's gap, the felt's breath, the tail past the last round. */
  deal: { lead: 40, seat: 10, tail: 320 },
  /** The lantern mockup's `play()` (ADR-0008): per card, and between cards; catch-up is its reconnect replay. */
  throw: { card: 380, stagger: 45, catchUpCard: 200, catchUpStagger: 20 },
  /**
   * The same throw on a native table, where the 380 ms ease-out cube spends two thirds of its travel in the first
   * third of its time and a phone's first play reads as a snap (device feel unmeasured). The web keeps `throw`: the
   * mockup parity specs hold it. Reduced motion never flies, so it has no reduced form here.
   */
  nativeThrow: { card: 480, stagger: 60 },
  /** The exchange's legs, giver → pile → receiver, and the holds between them: the owner's "Through the pile" (tests/e2e/fixtures/exchange-legs, PLAN). */
  exchange: { beat: 344, lift: 500, fly: 1000, tuck: 1000, highlight: 1500, giveWait: 420, read: 900, descend: 500 },
  /** A notice's mark or float fading in and out. */
  mark: { enter: 100, exit: 100 },
  /** The beaten play knocked aside by the one that beats it, and the one before it gone from under them; at once under reduced motion. */
  beaten: 220,
  /** What a landing sets off (components/impact.ts): the carved suit's light, the dust, and a bomb's: the cloth dark under its fall, its rings of light, and its word from its lead to its end. */
  landing: { breath: 500, bombLight: 620, wave: { ms: 760, apart: 130 }, dark: { peak: 0.46, clears: 240 }, word: { lead: 40, in: 60, stamp: 120, out: 170, end: 1290 } },
  /** The turn's light on its way to the next seat, with the ring and the bar; at once under reduced motion. */
  turnLight: 280,
  /** The hand growing into its turn: the mockup's `.12s`. Off the ladder, a tap's length that travels; at once under reduced motion. */
  handResize: 120,
  /** The hand closing the gap a played card leaves. Off the ladder, a beat longer than travel so the eye follows it; at once under reduced motion. */
  refan: 320,
} as const;

/** The viewer's own drop: the lantern mockup's `reconnect` chapter, `grayTo` and `net()` (#1268). */
export const Reconnect = {
  grey: 0.85,
  /** Brightness falls by this much of the grey: `brightness(1 − 0.25g)`. */
  darken: 0.25,
  greyIn: 300,
  greyOut: 400,
  pillAfter: 500,
  back: 1300,
  /**
   * Still down this long, the table gives up and offers Riprova. A socket.io drop is noticed up to
   * a ping timeout late, and the server holds the seat for 60 s (docs/DISCONNECT-POLICY.md), so a
   * longer wait leaves Riprova only a seat already taken over.
   */
  giveUp: 15_000,
  lamp: 0.55,
  lampRate: 1,
} as const;

/** A round ending on the table, in ms from the landing that ends it: the lantern mockup's `payoff` (#1266). */
export const RoundEnding = {
  open: 700,
  openFor: 240,
  gain: 900,
  gainStep: 120,
  popFor: 180,
  countFor: 500,
  rerank: 1500,
  rerankFor: 300,
  close: 2150,
  closeFor: 250,
  glowFor: 900,
  pileFadeFor: 150,
  deal: 2500,
} as const;

/** A match ending on the table, in ms from the landing that ends it, whose last play is read for half a second first. */
export const MatchEnding = {
  room: 500,
  roomFor: 260,
  frame: 500,
  frameFor: 450,
  /** How far what drops in or is dealt goes past its place: `Motion.spring.dealt`'s. */
  over: 1.25,
  title: 760,
  titleFor: 200,
  /** A win's moulded words are stamped down once the frame has landed. */
  stamp: 990,
  row: 660,
  rowStep: 50,
  rowFor: 280,
  gain: 760,
  gainStep: 60,
  countFor: 350,
  actions: 940,
  actionsFor: 180,
  /** The winner's one hop, and the glint that crosses their frame with it. */
  cheer: 1130,
  cheerFor: 560,
} as const;

/**
 * How long `step` runs for this player.
 *
 * A `null` reduced form is a step with nothing to shorten — a flash is over
 * before it registers as movement, and a loop gives up its repeat rather than
 * its duration — so the step's own length stands. Every other ladder step takes
 * the answer `Motion.reduced` already wrote down, which is the point: a call site
 * that decides for itself is how "reduced" came to mean a 200ms fade in one
 * screen and an instant jump in the next. `beaten`, `turnLight`, `handResize` and `refan`, the steps off the ladder,
 * have their reduced form (0) written here; `Motion.reduced` holds the ladder steps and `mark`.
 */
export function motionMs(step: keyof typeof Motion.duration | "beaten" | "turnLight" | "handResize" | "refan", reduceMotion: boolean): number {
  if (step === "beaten" || step === "turnLight" || step === "handResize" || step === "refan") return reduceMotion ? 0 : Motion[step];
  if (!reduceMotion) return Motion.duration[step];
  return Motion.reduced[step] ?? Motion.duration[step];
}

/**
 * How long something stays on screen to be read. Not motion, and deliberately
 * not a `Motion` step: this is set by how many words there are and what the
 * player has to do about them, so folding a reading budget in beside a 90ms
 * flash would put two unrelated decisions on one scale.
 */
export const Reading = {
  /** A banner that is only news — it is read, and then it is gone. */
  notice: 4000,
  /** An invitation, which is acted on rather than read, so it outlasts its own sentence. */
  invite: 6000,
} as const;

/**
 * Stillness: a beat where nothing moves at all, inserted into a chain that is
 * already running. `Reading` is the precedent — a duration the app spends not
 * animating — and the reason these are not `Motion` steps: `motionMs()` and
 * `Motion.reduced` shorten travel, and there is no travel here to shorten.
 *
 * Counted in frames rather than taken off the `Motion` scale, because that is
 * the unit the effect is described and felt in.
 */
export const Hold = {
  /** From a flight's end to the hand-off — the lantern mockup's gap (index.html:612, :614). */
  land: 175,
  /** From the landing that ends a round to its sting (the lantern mockup's `mwin`/`mlose`). */
  sting: 300,
  /** A face shown to be read before it moves on: the exchange's rest on the pile (the fixture's PLAN.rest). */
  reveal: 1500,
  /** A notice's mark or float, between its fade in and out: the lantern mockup's `passSeat` and `passYou`. */
  mark: 1000,
} as const;

/** How late a sound may still start and be heard as on time; later, it is dropped. */
export const LATE_SOUND_MS = 45;

