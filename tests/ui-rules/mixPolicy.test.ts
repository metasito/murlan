import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { LANDING_PULSES, MOMENTS, cueFor, isCombo, landingPulsesFor, mix, type Moment, type MomentKind } from "../../lib/device/moments.ts";
import { SOUNDS } from "../../lib/device/soundAssets.ts";

const KINDS: MomentKind[] = [
  "landing", "roundOver", "matchOver", "trickWon", "trickStart", "select", "deselect",
  "reject", "give", "pass", "deal", "exchange", "turn", "clockRunningOut", "reconnected", "seatFill", "roomFull",
];
const tapAt = (tap: string, atMs = 0) => ({ tap, atMs });
const sound = (batch: Moment[], t = 0, played: ReturnType<typeof mix>["played"] = []) => mix(batch, t, played).sound?.id ?? null;
const land = (cards: number, bomb: boolean, mine: boolean): Moment => ({ kind: "landing", cards, bomb, mine });

describe("every moment maps", () => {
  test("MOMENTS holds exactly the design's moments", () => {
    assert.deepEqual(Object.keys(MOMENTS).sort(), [...KINDS].sort());
  });

  test("your single card lands light, any combo of yours medium, with the matching sound and no haptic in the cue", () => {
    assert.deepEqual(cueFor(land(1, false, true)), { sound: "play", bus: "sfx", haptics: [] });
    for (const cards of [2, 3, 5]) {
      const { gain, ...cue } = cueFor(land(cards, false, true));
      assert.deepEqual(cue, { sound: "combo", bus: "sfx", haptics: [] });
      assert.ok(gain! > 0 && gain! <= 1);
    }
    assert.deepEqual(LANDING_PULSES.play, [{ strength: "light", offsetMs: 0 }]);
    assert.deepEqual(LANDING_PULSES.combo, [{ strength: "medium", offsetMs: 0 }]);
  });

  test("a combo lands louder the more cards it has, from 0.85 for a pair to full at five", () => {
    const gains = [2, 3, 4, 5, 8].map((cards) => cueFor(land(cards, false, true)).gain!);
    assert.deepEqual(gains.map((g) => Math.round(g * 100)), [85, 90, 95, 100, 100]);
    assert.equal(mix([land(2, false, true)], 0, []).sound?.gain, gains[0]);
  });

  test("a deal's end reaches the engine, and a withdrawn going-out takes its card with it", () => {
    assert.equal(mix([{ kind: "deal", endsAt: 900 }], 0, []).sound?.endsAt, 900);
    const waiting = mix([{ ...land(1, false, true), goingOut: true } as Moment], 1000, [], 700);
    assert.deepEqual(waiting.sound, { id: "goingOut", bus: "sfx", gain: undefined, under: "goingOutCard", endsAt: undefined });
    assert.deepEqual(mix([{ kind: "trickWon", mine: true }], 1050, waiting.played, 700).withdrawn, ["goingOut", "goingOutCard"]);
  });

  test("someone else's cards land silent in the hand", () => {
    assert.deepEqual(cueFor(land(1, false, false)).haptics, []);
    assert.deepEqual(landingPulsesFor({ cards: 4, bomb: false, mine: false }), []);
    assert.equal(cueFor(land(4, false, false)).sound, "combo");
  });

  test("the sound and the pulse split on the same n > 1 predicate", () => {
    for (const cards of [1, 2, 3, 4, 5]) {
      assert.equal(cueFor(land(cards, false, true)).sound === "combo", isCombo(cards));
      assert.equal(landingPulsesFor({ cards, bomb: false, mine: true })[0].strength === "medium", isCombo(cards));
    }
  });

  test("a bomb from any seat is a sting, rigid on impact, heavy at 194 ms, light at 354 ms", () => {
    for (const mine of [true, false]) {
      assert.deepEqual(cueFor(land(4, true, mine)), { sound: "bomb", bus: "sting", haptics: [] });
      assert.deepEqual(landingPulsesFor({ cards: 4, bomb: true, mine }), [
        { strength: "rigid", offsetMs: 0 },
        { strength: "heavy", offsetMs: 194 },
        { strength: "light", offsetMs: 354 },
      ]);
    }
  });

  test("a hand emptied mid-round has its own sound from any seat, and its own two pulses in the viewer's", () => {
    for (const cards of [1, 3]) {
      for (const mine of [true, false]) {
        assert.deepEqual(cueFor({ ...land(cards, false, mine), goingOut: true } as Moment), { sound: "goingOut", under: "goingOutCard", bus: "sfx", haptics: [] });
      }
      assert.deepEqual(landingPulsesFor({ cards, bomb: false, mine: true, goingOut: true }), [
        { strength: "medium", offsetMs: 0 },
        { strength: "light", offsetMs: 120 },
      ]);
      assert.deepEqual(landingPulsesFor({ cards, bomb: false, mine: false, goingOut: true }), []);
    }
  });

  test("the going-out that closes the round is an ordinary landing, the round's sting being its cue; a bomb outranks going out", () => {
    const closing = { ...land(1, false, true), goingOut: true, closesRound: true } as Moment;
    assert.equal(cueFor(closing).sound, "play");
    assert.deepEqual(landingPulsesFor({ cards: 1, bomb: false, mine: true, goingOut: true, closesRound: true }), LANDING_PULSES.play);
    assert.equal(cueFor({ ...land(4, true, false), goingOut: true } as Moment).sound, "bomb");
    assert.deepEqual(landingPulsesFor({ cards: 4, bomb: true, mine: true, goingOut: true }), LANDING_PULSES.bomb);
  });

  test("a going-out pulse silences a coincident turn tap", () => {
    assert.deepEqual(mix([{ ...land(1, false, true), goingOut: true } as Moment, { kind: "turn" }], 0, []).haptics, []);
  });

  test("a round ends on a notification haptic with its sting; one that is nobody's, or drawn, has its own soft one (D6)", () => {
    assert.deepEqual(cueFor({ kind: "roundOver", outcome: "won" }), { sound: "roundWon", bus: "sting", haptics: [tapAt("success")] });
    assert.deepEqual(cueFor({ kind: "roundOver", outcome: "lost" }), { sound: "roundLost", bus: "sting", haptics: [tapAt("warn")] });
    assert.deepEqual(cueFor({ kind: "roundOver", outcome: "neutral" }), { sound: "roundNeutral", bus: "sting", haptics: [tapAt("light")] });
    assert.deepEqual(cueFor({ kind: "roundOver", outcome: "draw" }), { sound: "roundNeutral", bus: "sting", haptics: [tapAt("light")] });
  });

  test("a match's haptic opens 300 ms ahead of its sting", () => {
    assert.deepEqual(cueFor({ kind: "matchOver", outcome: "won" }), {
      sound: "matchWon", bus: "sting", haptics: [tapAt("medium", -300), tapAt("success")],
    });
    assert.deepEqual(cueFor({ kind: "matchOver", outcome: "lost" }), {
      sound: "matchLost", bus: "sting", haptics: [tapAt("medium", -300), tapAt("warn")],
    });
  });

  test("a drawn match congratulates nobody and consoles nobody: the neutral sting, only the contact's tap", () => {
    for (const outcome of ["draw", "neutral"] as const) {
      assert.deepEqual(cueFor({ kind: "matchOver", outcome }), {
        sound: "roundNeutral", bus: "sting", haptics: [tapAt("medium", -300)],
      });
    }
  });

  test("the hand's own taps, the turn, and the sound-only moments", () => {
    assert.deepEqual(cueFor({ kind: "select" }), { sound: "select", bus: "sfx", haptics: [tapAt("selection")] });
    assert.deepEqual(cueFor({ kind: "deselect" }), { sound: "deselect", bus: "sfx", haptics: [tapAt("selection")] });
    assert.deepEqual(cueFor({ kind: "reject" }), { sound: "reject", bus: "sfx", haptics: [tapAt("rigid")] });
    assert.deepEqual(cueFor({ kind: "give" }), { sound: "play", bus: "sfx", haptics: [tapAt("medium")] });
    assert.deepEqual(cueFor({ kind: "turn" }), { sound: "turn", bus: "sfx", haptics: [tapAt("light")] });
    const soundOnly = { pass: "pass", deal: "deal", trickStart: "trick_start", reconnected: "reconnected", seatFill: "seat_fill", roomFull: "room_full" } as const;
    for (const [kind, id] of Object.entries(soundOnly)) {
      assert.deepEqual(cueFor({ kind } as Moment), { sound: id, bus: "sfx", haptics: [] });
    }
    assert.deepEqual(cueFor({ kind: "exchange" }).haptics, [tapAt("light")]);
    assert.deepEqual(cueFor({ kind: "pass", mine: true }).haptics, [tapAt("light")]);
    assert.deepEqual(cueFor({ kind: "deal", feltMs: [0, 120] }).haptics, [tapAt("light"), tapAt("light", 120)]);
  });

  test("a trick the viewer's side took sounds full and is felt; anyone else's, the same sting quieter", () => {
    assert.deepEqual(cueFor({ kind: "trickWon", mine: true }), { sound: "trick_win", bus: "sfx", haptics: [tapAt("medium")] });
    assert.deepEqual(cueFor({ kind: "trickWon", mine: false }), { sound: "trick_win_theirs", bus: "sfx", haptics: [] });
    assert.equal(SOUNDS.trick_win_theirs.file, SOUNDS.trick_win.file);
    assert.ok(SOUNDS.trick_win_theirs.gain < SOUNDS.trick_win.gain);
  });

  test("the clock running out is felt as well as heard, and never as the auto-pass's warn", () => {
    assert.deepEqual(cueFor({ kind: "clockRunningOut" }), { sound: "clockRunningOut", bus: "sfx", haptics: [tapAt("medium")] });
    assert.deepEqual(cueFor({ kind: "clockRunningOut", leadMs: 2400 }).haptics, [tapAt("medium", -2400)]);
  });
});

describe("one event sounds one thing", () => {
  test("the research's pile-ups, each as one event", () => {
    assert.equal(sound([{ kind: "turn" }, { kind: "pass" }]), "pass");
    assert.equal(sound([{ kind: "pass" }, { kind: "trickWon", mine: true }]), "trick_win");
    assert.equal(sound([land(1, false, false), { kind: "turn" }]), "play");
  });

  test("a turn 34 ms after the landing that handed it over stays silent", () => {
    const first = mix([land(1, false, false)], 1000, []);
    assert.equal(sound([{ kind: "turn" }], 1034, first.played), null);
  });

  test("a turn well clear of the landing still sounds", () => {
    const first = mix([land(1, false, false)], 1000, []);
    assert.equal(sound([{ kind: "turn" }], 1500, first.played), "turn");
  });

  test("a deal withdraws a turn still waiting 35 ms ahead of it, and yields to one already sounding", () => {
    const waiting = mix([{ kind: "turn" }], 634.5, [], 412);
    const dealt = mix([{ kind: "deal" }], 600, waiting.played, 600);
    assert.equal(dealt.sound?.id, "deal");
    assert.deepEqual(dealt.withdrawn, ["turn"]);
    assert.deepEqual(dealt.played.map((p) => p.id), ["deal"]);
    const sounding = mix([{ kind: "turn" }], 590.5, [], 368);
    assert.equal(mix([{ kind: "deal" }], 600, sounding.played, 600).sound, null);
  });

  test("a landing 50 ms after a select still sounds", () => {
    const tapped = mix([{ kind: "select" }], 1000, []);
    assert.equal(sound([land(1, false, false)], 1050, tapped.played), "play");
  });

  test("a select 30 ms after a landing still sounds", () => {
    const first = mix([land(2, false, false)], 1000, []);
    assert.equal(sound([{ kind: "select" }], 1030, first.played), "select");
  });

  test("the haptic comes from the highest moment that has one, even when a higher one is silent to the hand", () => {
    const out = mix([{ kind: "pass" }, { kind: "trickWon", mine: false }, { kind: "turn" }], 0, []);
    assert.equal(out.sound?.id, "trick_win_theirs");
    assert.deepEqual(out.haptics, [tapAt("light")]);
  });

  test("a landing that pulses silences a coincident turn tap; one that does not, does not", () => {
    assert.deepEqual(mix([land(1, false, true), { kind: "turn" }], 0, []).haptics, []);
    assert.deepEqual(mix([land(4, true, false), { kind: "turn" }], 0, []).haptics, []);
    assert.deepEqual(mix([land(1, false, false), { kind: "turn" }], 0, []).haptics, [tapAt("light")]);
  });
});
