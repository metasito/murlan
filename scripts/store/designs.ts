// The store pictures' and the social posters' designs: one moment each, drawn by frame.ts from the game's own art.
import type { Clear, Design, Layer } from "./frame.ts";

const STAGE = { w: 2868, h: 1320 };
const RED = ["#FF7A1E", "#C41C06", "#3A0402"] as const;
const PINK = ["#F0327A", "#A00B49", "#33021A"] as const;
const BLUE = ["#2F6BFF", "#1433C4", "#050C3C"] as const;
const TEAL = ["#14B79B", "#07705F", "#022622"] as const;
const VIOLET = ["#7A3BFF", "#3512A8", "#0D0438"] as const;
const GOLD = "#FFD45E";
const FIRE = "#FF8A2A";

const figure = (name: string) => `assets/images/room/large/${name}.webp`;
const render = (name: string) => `docs/app-store/art/${name}.webp`;
/** Where the words stand: beside the phone, on either side of it. */
const LEFT = { at: [120, 130], w: 1080, h: 1040, turn: -4 } as const;
const RIGHT = { at: [1700, 90], w: 1060, h: 1040, turn: 4 } as const;

/** Suits thrown past the lens, over everything but the words and the phone. */
const near = (at: readonly [number, number], seed: number, clear: Clear): Layer => ({ kind: "pieces", at, from: 500, to: 1700, count: 60, size: [110, 230], seed, blur: 4, clear });
const far = (at: readonly [number, number], seed: number): Layer => ({ kind: "pieces", at, from: 420, to: 1900, count: 64, size: [34, 110], seed, blur: 1.5 });

/** By the ids of shots.ts and captions.json. */
export const PICTURES: Record<string, Design> = {
  "1-table": {
    stage: STAGE,
    ground: BLUE,
    light: [1950, 500],
    words: LEFT,
    layers: [
      { kind: "rays", at: [1960, 520], r: 2000, colour: "#7FB0FF", seed: 4 },
      { kind: "glow", at: [1960, 420], r: 950, colour: "#6FA2FF" },
      far([1960, 520], 11),
      { kind: "card", face: "queen_of_hearts", at: [1450, 385], h: 560, turn: "rotate(-34deg)" },
      { kind: "card", face: "king_of_spades", at: [1690, 300], h: 580, turn: "rotate(-17deg)" },
      { kind: "card", face: "ace_of_hearts", at: [1955, 270], h: 590 },
      { kind: "card", face: "2_of_spades", at: [2220, 300], h: 580, turn: "rotate(17deg)" },
      { kind: "card", face: "joker_colored", at: [2465, 385], h: 580, turn: "rotate(33deg)" },
      { kind: "screen", at: [1965, 860], w: 1620, turn: "perspective(3200px) rotateY(-11deg) rotateX(8deg) rotate(2deg)" },
      near([1960, 560], 3, [[60, 140, 1300, 1120], [1260, 40, 2760, 1240]]),
    ],
  },
  "2-bots": {
    stage: STAGE,
    ground: RED,
    light: [1990, 500],
    words: LEFT,
    layers: [
      { kind: "rays", at: [1990, 470], r: 2100, colour: "#FFC24A", seed: 7 },
      { kind: "glow", at: [1990, 470], r: 1300, colour: FIRE },
      far([1990, 470], 8),
      { kind: "boom", at: [1990, 440], r: 660, seed: 5 },
      { kind: "ring", at: [1990, 470], r: 1180, flat: 0.62, turn: "rotate(-6deg)" },
      { kind: "sparks", at: [1990, 440], from: 420, to: 1150, count: 70, seed: 9 },
      { kind: "screen", at: [1990, 900], w: 1520, turn: "perspective(3000px) rotateX(14deg) rotate(-2deg)" },
      { kind: "card", face: "10_of_clubs", at: [1690, 322], h: 440, turn: "rotate(-27deg)" },
      { kind: "card", face: "10_of_diamonds", at: [1890, 238], h: 455, turn: "rotate(-9deg)" },
      { kind: "card", face: "10_of_hearts", at: [2092, 238], h: 455, turn: "rotate(9deg)" },
      { kind: "card", face: "10_of_spades", at: [2292, 322], h: 440, turn: "rotate(27deg)" },
      { kind: "lift", from: [0.822, 0.735, 0.113, 0.235], at: [2630, 1140], w: 275, turn: "rotate(3deg)", round: 70 },
      { kind: "art", file: render("bomb"), at: [1130, 1160], h: 310, turn: "rotate(-14deg)" },
      near([1990, 560], 21, [[60, 160, 1300, 1080], [1040, 0, 2868, 1320]]),
    ],
  },
  "3-friends": {
    stage: STAGE,
    ground: PINK,
    light: [880, 500],
    words: RIGHT,
    layers: [
      { kind: "rays", at: [880, 560], r: 2100, colour: "#FF9CC4", seed: 12 },
      { kind: "glow", at: [880, 440], r: 950, colour: "#FF7FB2" },
      far([880, 520], 5),
      { kind: "art", file: figure("person_cone"), at: [350, 370], h: 720, turn: "rotate(-15deg)", look: "glad" },
      { kind: "art", file: figure("person_nightcap"), at: [1420, 370], h: 720, turn: "rotate(15deg)", look: "glad" },
      { kind: "art", file: figure("person_topper"), at: [880, 350], h: 780, look: "proud" },
      { kind: "screen", at: [880, 880], w: 1580, turn: "perspective(3000px) rotateX(9deg) rotate(-2deg)" },
      near([880, 560], 6, [[0, 0, 1700, 1250], [1640, 0, 2868, 1260]]),
    ],
  },
  "4-formats": {
    stage: STAGE,
    ground: TEAL,
    light: [1990, 460],
    words: LEFT,
    layers: [
      { kind: "rays", at: [1990, 480], r: 2100, colour: "#7FFFE2", seed: 15 },
      { kind: "glow", at: [1990, 420], r: 900, colour: "#4FE8CB" },
      far([1990, 480], 4),
      { kind: "sparks", at: [1990, 330], from: 60, to: 330, count: 34, seed: 9 },
      { kind: "art", file: figure("bot_horns"), at: [1530, 350], h: 760, turn: "rotate(-8deg)", look: "cross" },
      { kind: "art", file: figure("bot_nightcap"), at: [2450, 345], h: 760, turn: "rotate(8deg)", look: "hard" },
      { kind: "screen", at: [1990, 890], w: 1580, turn: "perspective(3000px) rotateX(9deg) rotate(2deg)" },
      { kind: "lift", from: [0.0725, 0.796, 0.238, 0.131], at: [1405, 1160], w: 560, turn: "rotate(2deg)", round: 44, ringed: true },
      near([1990, 560], 14, [[60, 100, 1300, 1150], [1200, 40, 2790, 1320]]),
    ],
  },
  "5-tutorial": {
    stage: STAGE,
    ground: BLUE,
    light: [880, 460],
    words: RIGHT,
    layers: [
      { kind: "rays", at: [880, 620], r: 2100, colour: "#8FB8FF", seed: 18 },
      { kind: "glow", at: [880, 380], r: 950, colour: "#6FA2FF" },
      far([880, 520], 19),
      { kind: "screen", at: [880, 880], w: 1580, turn: "perspective(3000px) rotateX(9deg) rotate(-2deg)" },
      { kind: "card", face: "5_of_clubs", at: [385, 292], h: 370, turn: "rotate(-24deg)" },
      { kind: "card", face: "6_of_diamonds", at: [625, 222], h: 380, turn: "rotate(-12deg)" },
      { kind: "card", face: "7_of_clubs", at: [880, 200], h: 380 },
      { kind: "card", face: "8_of_diamonds", at: [1135, 222], h: 380, turn: "rotate(12deg)" },
      { kind: "card", face: "9_of_spades", at: [1375, 292], h: 370, turn: "rotate(24deg)" },
      near([880, 560], 25, [[0, 0, 1700, 1250], [1640, 0, 2868, 1260]]),
    ],
  },
  "6-ranking": {
    stage: STAGE,
    ground: VIOLET,
    light: [1990, 400],
    words: LEFT,
    layers: [
      { kind: "rays", at: [1990, 330], r: 2100, colour: GOLD, seed: 23 },
      { kind: "glow", at: [1990, 330], r: 950, colour: "#FFB93A" },
      far([1990, 400], 31),
      { kind: "sparks", at: [1990, 330], from: 380, to: 950, count: 44, seed: 2 },
      { kind: "screen", at: [1990, 890], w: 1580, turn: "perspective(3000px) rotateX(9deg) rotate(-2deg)" },
      { kind: "art", file: render("crown"), at: [1960, 300], h: 580, turn: "rotate(-7deg)", lit: true },
      near([1990, 500], 33, [[60, 240, 1300, 1120], [1230, 40, 2790, 1250]]),
    ],
  },
};

const PAD_STAGE = { w: 2752, h: 2064 };
const PAD_WORDS = { left: { at: [90, 470], w: 960, h: 1130, turn: -4 }, right: { at: [1720, 430], w: 940, h: 1130, turn: 4 } } as const;
/** The art that stands beside the phone's foot, where the taller tablet's is. */
const AT_PAD_FOOT: Record<string, readonly [number, number]> = { [render("bomb")]: [800, 1800] };

/** The same moment on a 4:3 stage: a tablet, taller than the phone, with the art still over its head. */
export function onPad(design: Design): Design {
  const right = design.words === RIGHT;
  const middle = right ? 890 : 1850;
  const words = right ? PAD_WORDS.right : PAD_WORDS.left;
  const phone = design.layers.find((layer) => layer.kind === "screen")!;
  const moved = ([x, y]: readonly [number, number]) => [x - phone.at[0] + middle, y + 260] as const;
  const clear: Clear = [[words.at[0] - 40, 400, words.at[0] + words.w + 60, 1680], [middle - 830, 160, middle + 830, 1990]];
  const layers = design.layers.flatMap((layer): Layer[] => {
    // A tablet's own controls are large enough to read, so nothing is lifted out of it.
    if (layer.kind === "lift") return [];
    if (layer.kind === "screen") return [{ ...layer, at: [middle, 1330], w: 1600, round: 0.045 }];
    if (layer.kind === "art" && layer.file in AT_PAD_FOOT) return [{ ...layer, at: AT_PAD_FOOT[layer.file], h: layer.h * 1.3 }];
    if (layer.kind === "pieces" && layer.clear) return [{ ...layer, at: moved(layer.at), clear }];
    return [{ ...layer, at: moved(layer.at) }];
  });
  return { ...design, stage: PAD_STAGE, light: moved(design.light), words, layers };
}

const STORY = { w: 1080, h: 1920 };
const SQUARE = { w: 1080, h: 1080 };
type Shape = "story" | "square";

/** The line under a story's logo. */
const TAGLINE: Clear = [[280, 1735, 800, 1870]];

const tens = (y: number, h: number, step: number): Layer[] =>
  (["10_of_clubs", "10_of_diamonds", "10_of_hearts", "10_of_spades"] as const).map((face, i) => {
    const off = i - 1.5;
    return { kind: "card", face, at: [540 + off * step, y + off * off * step * 0.2], h, turn: `rotate(${off * 15}deg)` };
  });

/** For social posts and stories, from the game's own art alone. By the ids of docs/app-store/posters/captions.json. */
export const POSTERS: Record<string, Record<Shape, Design>> = {
  bomb: {
    story: {
      stage: STORY,
      ground: RED,
      light: [540, 1010],
      words: { at: [540, 215], w: 940, h: 560, turn: -4, middle: true },
      logo: { at: [540, 1690], w: 320, foot: true },
      layers: [
        { kind: "rays", at: [540, 1080], r: 1500, colour: "#FFC24A", seed: 7 },
        { kind: "glow", at: [540, 1080], r: 900, colour: FIRE },
        { kind: "pieces", at: [540, 1080], from: 380, to: 1300, count: 70, size: [30, 100], seed: 3, blur: 1.5, clear: TAGLINE },
        { kind: "boom", at: [540, 1080], r: 470, seed: 5 },
        { kind: "sparks", at: [540, 1080], from: 330, to: 900, count: 70, seed: 9, clear: TAGLINE },
        ...tens(1000, 430, 185),
        { kind: "art", file: render("bomb"), at: [540, 1265], h: 510, turn: "rotate(-8deg)" },
        { kind: "art", file: render("shock"), at: [180, 1430], h: 240, turn: "rotate(-10deg)" },
        { kind: "art", file: render("laugh"), at: [905, 1420], h: 260, turn: "rotate(10deg)" },
      ],
    },
    square: {
      stage: SQUARE,
      ground: RED,
      light: [540, 700],
      words: { at: [540, 30], w: 860, h: 480, turn: -3, middle: true },
      logo: { at: [160, 965], w: 230 },
      layers: [
        { kind: "rays", at: [540, 740], r: 1100, colour: "#FFC24A", seed: 7 },
        { kind: "glow", at: [540, 740], r: 700, colour: FIRE },
        { kind: "pieces", at: [540, 640], from: 300, to: 900, count: 46, size: [26, 80], seed: 3, blur: 1.5 },
        { kind: "boom", at: [540, 760], r: 380, seed: 5 },
        { kind: "sparks", at: [540, 740], from: 300, to: 620, count: 50, seed: 9 },
        ...tens(690, 380, 150),
        { kind: "art", file: render("bomb"), at: [560, 890], h: 400, turn: "rotate(-8deg)" },
        { kind: "art", file: render("shock"), at: [930, 940], h: 210, turn: "rotate(8deg)" },
      ],
    },
  },
  crown: {
    story: {
      stage: STORY,
      ground: VIOLET,
      light: [540, 1000],
      words: { at: [540, 200], w: 920, h: 520, turn: -4, middle: true },
      logo: { at: [540, 1715], w: 300, foot: true },
      layers: [
        { kind: "rays", at: [540, 1000], r: 1500, colour: GOLD, seed: 23 },
        { kind: "glow", at: [540, 1000], r: 720, colour: "#FFB93A" },
        { kind: "pieces", at: [540, 1000], from: 380, to: 1300, count: 80, size: [30, 100], seed: 4, blur: 1.5, clear: TAGLINE },
        { kind: "sparks", at: [540, 1000], from: 380, to: 900, count: 44, seed: 2, clear: TAGLINE },
        { kind: "art", file: figure("person_nightcap"), at: [225, 1325], h: 480, turn: "rotate(-9deg)", look: "glad" },
        { kind: "art", file: figure("person_cone"), at: [855, 1325], h: 480, turn: "rotate(9deg)", look: "glad" },
        { kind: "art", file: figure("person_topper"), at: [540, 1295], h: 530, look: "proud" },
        { kind: "art", file: render("crown"), at: [540, 930], h: 335, turn: "rotate(-7deg)", lit: true },
      ],
    },
    square: {
      stage: SQUARE,
      ground: VIOLET,
      light: [540, 700],
      words: { at: [540, 30], w: 820, h: 460, turn: -3, middle: true },
      logo: { at: [160, 965], w: 230 },
      layers: [
        { kind: "rays", at: [540, 740], r: 1100, colour: GOLD, seed: 23 },
        { kind: "glow", at: [540, 740], r: 560, colour: "#FFB93A" },
        { kind: "pieces", at: [540, 640], from: 300, to: 900, count: 54, size: [26, 80], seed: 4, blur: 1.5 },
        { kind: "sparks", at: [540, 740], from: 330, to: 620, count: 40, seed: 2 },
        { kind: "art", file: render("crown"), at: [560, 770], h: 480, turn: "rotate(-7deg)", lit: true },
      ],
    },
  },
  rival: {
    story: {
      stage: STORY,
      ground: BLUE,
      light: [540, 1050],
      words: { at: [540, 215], w: 940, h: 620, turn: -4, middle: true },
      logo: { at: [540, 1715], w: 300, foot: true },
      layers: [
        { kind: "rays", at: [540, 1150], r: 1500, colour: "#7FB0FF", seed: 4 },
        { kind: "glow", at: [540, 1050], r: 750, colour: "#6FA2FF" },
        { kind: "pieces", at: [540, 1080], from: 420, to: 1300, count: 60, size: [30, 100], seed: 6, blur: 1.5, clear: TAGLINE },
        { kind: "art", file: figure("bot_nightcap"), at: [540, 1150], h: 820, look: "hard" },
        { kind: "card", face: "ace_of_spades", at: [355, 1475], h: 305, turn: "rotate(-24deg)" },
        { kind: "card", face: "2_of_hearts", at: [478, 1440], h: 305, turn: "rotate(-8deg)" },
        { kind: "card", face: "joker_bw", at: [605, 1440], h: 305, turn: "rotate(8deg)" },
        { kind: "card", face: "joker_colored", at: [728, 1475], h: 305, turn: "rotate(24deg)" },
      ],
    },
    square: {
      stage: SQUARE,
      ground: BLUE,
      light: [760, 560],
      words: { at: [50, 60], w: 540, h: 760, turn: -4 },
      logo: { at: [160, 965], w: 230 },
      layers: [
        { kind: "rays", at: [770, 600], r: 1100, colour: "#7FB0FF", seed: 4 },
        { kind: "glow", at: [770, 520], r: 520, colour: "#6FA2FF" },
        { kind: "pieces", at: [640, 560], from: 300, to: 900, count: 46, size: [26, 80], seed: 6, blur: 1.5 },
        { kind: "art", file: figure("bot_nightcap"), at: [790, 520], h: 960, look: "hard" },
        { kind: "card", face: "2_of_hearts", at: [640, 900], h: 330, turn: "rotate(-18deg)" },
        { kind: "card", face: "joker_bw", at: [775, 860], h: 330 },
        { kind: "card", face: "joker_colored", at: [910, 900], h: 330, turn: "rotate(18deg)" },
      ],
    },
  },
};
