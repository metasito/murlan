// tests/ui-rules/homeCardField.test.ts — home's composition, in numbers: nothing laid over anything
// else, every target big enough, and a card's way round the hand without a jump.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CARD_TALL,
  cardPose,
  frontAt,
  homeLayout,
  linkTall,
  nameLines,
  nameSize,
  objectRoom,
  panLanding,
  placesBehind,
  roomSeen,
  SIDE_LEAST,
  TITLE_LEADING,
  turnsTo,
  type Box,
} from "../../components/homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";

const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const LYING = [[568, 320], [667, 375], [844, 390], [874, 402], [932, 430], [1180, 820], [1152, 720], [1600, 500], [2560, 1080]] as const;
const UPRIGHT = [[320, 568], [375, 667], [390, 844], [430, 932], [820, 1180]] as const;
const WINDOWS = [
  ...[...LYING, ...UPRIGHT].map(([width, height]) => ({ width, height, insets: NONE })),
  { width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 } },
  { width: 390, height: 844, insets: { top: 47, bottom: 34, left: 0, right: 0 } },
];
const named = WINDOWS.map((window) => ({ name: `${window.width}x${window.height}${window.insets === NONE ? "" : " notched"}`, window, layout: homeLayout(window, window.insets) }));

const cross = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;

test("the logo, the words, the button, the links and the cards stand clear of each other and inside the window", () => {
  for (const { name, window, layout } of named) {
    const { logo, words, action, links, cards } = layout;
    const parts: Record<string, Box> = { logo, words, action, front: cards.front };
    cards.strips.forEach((strip, i) => (parts[`waiting card ${i + 1}`] = strip));
    for (const [part, box] of Object.entries({ ...parts, links })) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= window.width + 0.5 && box.y + box.h <= window.height + 0.5, `${name}: the ${part} leaves the window`);
    }
    const list = Object.entries(parts);
    list.forEach(([a, boxA], i) => {
      for (const [b, boxB] of list.slice(i + 1)) assert.ok(!cross(boxA, boxB), `${name}: the ${a} lies over the ${b}`);
    });
    for (const part of ["logo", "words", "action"]) assert.ok(!cross(parts[part], links), `${name}: the links lie over the ${part}`);
    const tall = layout.landscape ? linkTall(layout.k) : links.h;
    const drawn = links.y + (links.h - tall) / 2;
    assert.ok(drawn - (cards.front.y + cards.front.h) >= 7.99, `${name}: the front card ends ${drawn - (cards.front.y + cards.front.h)} above the links`);
  }
});

test("everything that is pressed is at least a finger wide and tall", () => {
  for (const { name, layout } of named) {
    for (const box of [layout.action, layout.cards.front, ...layout.cards.strips]) {
      assert.ok(box.w >= TOUCH_TARGET_MIN && box.h >= TOUCH_TARGET_MIN, `${name}: ${JSON.stringify(box)}`);
    }
    assert.ok(layout.links.h >= TOUCH_TARGET_MIN, `${name}: the links`);
  }
});

test("lying down, the waiting cards step evenly to the same margin the words keep", () => {
  for (const { name, window, layout } of named.filter((n) => n.layout.landscape)) {
    const { strips, front } = layout.cards;
    const last = strips[strips.length - 1];
    assert.ok(Math.abs(last.x + last.w - (window.width - layout.words.x)) < 0.01, `${name}: the last card's edge`);
    assert.ok(Math.abs(strips[0].x - (front.x + front.w)) < 0.01, `${name}: the first waiting card starts at the front one's edge`);
    assert.equal(new Set(strips.map((strip) => strip.w.toFixed(3))).size, 1, `${name}: the steps differ`);
  }
});

test("lying down, a waiting card's object stands whole in the strip that shows", () => {
  for (const { name, layout } of named.filter((n) => n.layout.landscape)) {
    const { places, arc, strips, w } = layout.cards;
    places.slice(1).forEach(({ side, scale }, i) => {
      const from = 0.5 - strips[i].w / (w * scale);
      assert.ok(side >= SIDE_LEAST, `${name}: card ${i + 1}'s object is ${side.toFixed(3)} over`);
      assert.ok(side - objectRoom(side) / 2 >= from, `${name}: card ${i + 1} stands before its object`);
      assert.equal(cardPose({ places, arc }, i + 1).waiting, 1, `${name}: card ${i + 1} is drawn as the front one`);
    });
  }
});

test("on the design's own window the front card is 231 by 323 and centred at 427, 179", () => {
  const { front } = homeLayout({ width: 844, height: 390 }, NONE).cards;
  const drawn = [front.w, front.h, front.x + front.w / 2, front.y + front.h / 2];
  [231, 323, 427, 179].forEach((design, i) => assert.ok(Math.abs(drawn[i] - design) <= 1, `${drawn[i]} for ${design}`));
});

test("a card turned all the way round stands in the last place, and no step of the way jumps", () => {
  for (const { name, layout } of named) {
    const { places, arc, w } = layout.cards;
    const at = (u: number) => cardPose({ places, arc }, u);
    const { depth: _back, ...home } = at(3);
    const { depth: _round, ...round } = at(-1);
    for (const key of Object.keys(home) as (keyof typeof home)[]) assert.ok(Math.abs(home[key] - round[key]) < 1e-6, `${name}: ${key} jumps from ${round[key]} to ${home[key]}`);
    const STEP = 0.01;
    for (let u = -1; u < 3; u += STEP) {
      const [a, b] = [at(u), at(u + STEP)];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < w * 0.08, `${name}: the card jumps at ${u.toFixed(2)}`);
    }
  }
});

test("only the front card is undimmed and unnamed, and each card behind it paints lower", () => {
  const { places, arc } = homeLayout({ width: 844, height: 390 }, NONE).cards;
  const poses = [0, 1, 2, 3].map((u) => cardPose({ places, arc }, u));
  assert.deepEqual([poses[0].dim, poses[0].name, poses[0].waiting], [0, 0, 0]);
  for (const pose of poses.slice(1)) assert.deepEqual([pose.dim > 0, pose.name, pose.waiting], [true, 1, 1]);
  assert.deepEqual(poses.map((pose) => -pose.depth), [0, 1, 2, 3]);
});

test("the hand turns without end either way, by the nearer way round", () => {
  for (let turn = -9; turn <= 9; turn++) {
    assert.equal(placesBehind(frontAt(turn), turn), 0, `turn ${turn}`);
    for (let index = 0; index < 4; index++) {
      const by = turnsTo(index, turn);
      assert.ok(Math.abs(by) <= 2, `turn ${turn} to card ${index} goes ${by}`);
      assert.equal(frontAt(turn + by), index);
    }
  }
});

test("a pan lands where its flick aims, past no unreachable card, and a cancelled pan lands where it started", () => {
  const open = [false, false, false, false];
  assert.equal(panLanding({ turn: 0.4, aim: 0, speed: 0, blocked: open, canceled: false }), 0);
  assert.equal(panLanding({ turn: 0.4, aim: 0, speed: 3, blocked: open, canceled: false }), 1);
  assert.equal(panLanding({ turn: 0.4, aim: 0, speed: 3, blocked: [false, true, false, false], canceled: false }), 2);
  assert.equal(panLanding({ turn: 0.9, aim: 0, speed: 9, blocked: open, canceled: true }), 0);
  assert.equal(panLanding({ turn: -0.9, aim: 4, speed: -9, blocked: open, canceled: true }), 4);
});

test("a room comes in as its card does: two neighbours cross, wherever they stand in the order, and nothing shows between them", () => {
  for (let turn = -5; turn <= 5; turn += 0.05) {
    const seen = [0, 1, 2, 3].map((index) => roomSeen(index, turn));
    // What a layer leaves uncovered is what those under it show.
    const shown = seen.map((own, i) => seen.slice(i + 1).reduce((left, over) => left * (1 - over), own));
    const share = (index: number) => Math.max(0, 1 - Math.abs(placesBehind(index, turn)));
    shown.forEach((part, index) => assert.ok(Math.abs(part - share(index)) < 1e-6, `turn ${turn}, room ${index}: ${part}, not ${share(index)}`));
  }
});

test("a control under the title keeps its distance from the title and from the button below", () => {
  for (const { name, layout } of named) {
    const { words, action } = layout;
    assert.ok(words.under >= 10, `${name}: ${words.under} under the title`);
    const foot = words.y + words.title * TITLE_LEADING + words.under + TOUCH_TARGET_MIN;
    assert.ok(action.y - foot >= 11.99, `${name}: ${action.y - foot} above the button`);
  }
});

test("a name of a longer word is set smaller, and never larger than the design's size", () => {
  const { name } = homeLayout({ width: 844, height: 390 }, NONE).cards;
  assert.equal(nameSize(["Bot"], name), name.size);
  assert.ok(nameSize(["Con", "moltissimi"], name) < name.size);
});

test("a name takes another line where the least letters would not stand on the ones it has", () => {
  const on = (width: number, height: number, words: string) => nameLines(words, homeLayout({ width, height }, NONE).cards).join("/");
  assert.equal(on(844, 390, "Pass and play"), "Pass/and play");
  assert.equal(on(568, 320, "Pass and play"), "Pass/and/play");
  assert.equal(on(568, 320, "Passa e gioca"), "Passa/e gioca");
  assert.equal(on(390, 844, "Kalo dhe luaj"), "Kalo dhe luaj");
  assert.equal(on(320, 568, "Kalo dhe luaj"), "Kalo/dhe luaj");
});

test("a card keeps the proportions its pictures were drawn at", () => {
  for (const { name, layout } of named) assert.ok(Math.abs(layout.cards.front.h / layout.cards.front.w - CARD_TALL) < 1e-9, name);
});
