import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { PHRASES, REACTIONS } from "../../shared/reactions.ts";
import { GamePhraseSchema, GameReactionSchema, RoomStartSchema } from "../../shared/socketSchemas.ts";
import { getBotPersonality } from "../../lib/game/botPersonalities.ts";
import { MATCH_LENGTHS } from "../../lib/game/gameEngine.ts";

// A client on an older bundle can send a personality id this build no longer
// knows about — a personality removed after that bundle shipped (#904 removed
// "drita"/"ana"; the next removal will name two others). The payload must
// still resolve to the default, the way getBotPersonality already does,
// rather than having the whole room:start message rejected before it gets
// there. "shpresa" never existed as a personality id, so it stands for any
// such id without this test depending on which ones happen to be current.
const UNKNOWN_ID = "shpresa";

test("a reaction is one of the picker's glyphs, never text of the sender's own", () => {
  assert.ok(REACTIONS.length >= 8);
  for (const emoji of REACTIONS) assert.deepEqual(GameReactionSchema.parse({ emoji }), { emoji });
  for (const emoji of ["IDIOTA!!", "x", "", "👍", `${REACTIONS[0]}${REACTIONS[0]}`, `${REACTIONS[0]} `]) {
    assert.equal(GameReactionSchema.safeParse({ emoji }).success, false, JSON.stringify(emoji));
  }
});

test("a phrase is one of the picker's keys, never its words or the sender's own", () => {
  assert.equal(PHRASES.length, 8);
  for (const phrase of PHRASES) assert.deepEqual(GamePhraseSchema.parse({ phrase }), { phrase });
  for (const phrase of ["IDIOTA!!", "Well played!", "", "WELLPLAYED", " wellPlayed", "constructor", "👏", 7, null, ["wellPlayed"]]) {
    assert.equal(GamePhraseSchema.safeParse({ phrase }).success, false, JSON.stringify(phrase));
  }
  assert.deepEqual(GamePhraseSchema.parse({ phrase: "thanks", text: "IDIOTA!!" }), { phrase: "thanks" }, "a sender's extra words travel on");
});

describe("room:start's match length", () => {
  test("takes every length a table may choose", () => {
    for (const matchLength of MATCH_LENGTHS) {
      const parsed = RoomStartSchema.safeParse({ matchLength });
      assert.ok(parsed.success, matchLength);
      assert.equal(parsed.data.matchLength, matchLength);
    }
    assert.ok(MATCH_LENGTHS.includes("short"));
  });

  test("refuses any other length, a bare target included", () => {
    for (const matchLength of ["eleven", "long", "", 11, 21, null]) {
      assert.equal(RoomStartSchema.safeParse({ matchLength }).success, false, String(matchLength));
    }
  });
});

describe("room:start tolerates a bot personality this build no longer knows", () => {
  test("an unrecognized id parses rather than failing the whole payload", () => {
    const parsed = RoomStartSchema.safeParse({ fillWithBots: true, botPersonality: UNKNOWN_ID });
    assert.equal(parsed.success, true, "an unknown personality id must not reject room:start");
  });

  test("that parsed value still resolves to a real personality downstream", () => {
    const parsed = RoomStartSchema.safeParse({ fillWithBots: true, botPersonality: UNKNOWN_ID });
    assert.ok(parsed.success);
    const resolved = getBotPersonality(parsed.data.botPersonality);
    assert.notEqual(resolved.id, UNKNOWN_ID);
  });

  test("a known personality still parses and resolves to itself", () => {
    const parsed = RoomStartSchema.safeParse({ fillWithBots: true, botPersonality: "gent" });
    assert.ok(parsed.success);
    assert.equal(getBotPersonality(parsed.data.botPersonality).id, "gent");
  });

  test("an absent personality still parses as undefined", () => {
    const parsed = RoomStartSchema.safeParse({ fillWithBots: true });
    assert.ok(parsed.success);
    assert.equal(parsed.data.botPersonality, undefined);
  });

  test("an oversized string is still refused — this is a loosened enum, not an open field", () => {
    const parsed = RoomStartSchema.safeParse({ botPersonality: "x".repeat(65) });
    assert.equal(parsed.success, false);
  });
});
