// tests/ui-rules/copyHarmonise.test.ts — the copy findings of the 2026-12-01 Impeccable review, held in every locale.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

const CATALOGUES = { en, it, sq } as Record<"en" | "it" | "sq", Record<string, string>>;
const NAMES = ["en", "it", "sq"] as const;

describe("copy findings hold in every locale", () => {
  for (const name of NAMES) {
    const c = CATALOGUES[name];

    test(`${name}: the match header names the target in points and nothing else`, () => {
      assert.match(c["scorePill.race"], /\{\{target\}\}/);
      assert.match(c["scorePill.race"], /(?:points|punti|pikë)$/);
    });

    test(`${name}: both quit dialogs ask the same question`, () => {
      assert.equal(c["offlineGame.quitConfirmTitle"], c["onlineGame.quitConfirmTitle"]);
      assert.match(c["offlineGame.quitConfirmTitle"], /\?$/);
    });

    test(`${name}: an empty table is not set off by dashes`, () => {
      assert.doesNotMatch(c["gameShared.emptyTable"], /[–—-]/);
    });

    test(`${name}: the profile verify card talks of verifying, not of recovery`, () => {
      assert.doesNotMatch(c["profile.verifyEmailBody"], /recover|recuper|rikuper|rivendos|reset/i);
    });

    test(`${name}: the check-email body is two lines`, () => {
      assert.equal(c["auth.checkEmailBody"].split("\n").length, 2);
    });

    test(`${name}: history speaks of rounds throughout`, () => {
      for (const key of ["history.cardTitle", "history.emptyTitle", "history.emptyBody"]) {
        assert.doesNotMatch(c[key], /\b(?:matches|match|partit[ae]|ndeshj\p{L}*)\b/iu, key);
      }
    });

    test(`${name}: the sign-in header is the profile, not an account`, () => {
      assert.ok(!("auth.headerTitle" in c));
    });
  }

  test("a mode has one label: no short twin, one quit-dialog title key", () => {
    for (const c of Object.values(CATALOGUES)) {
      assert.ok(!("term.mode.teamsShort" in c) && !("term.mode.freeForAllShort" in c));
      assert.ok(!("offlineGame.quitConfirmTitle" in c));
    }
    assert.equal(it["term.mode.teams"], "Squadre");
  });

  test("the start announcements set their dash as an en dash in every locale", () => {
    for (const c of Object.values(CATALOGUES)) {
      for (const key of ["startReasonCard", "startReasonLostRound", "startReasonWonNoExchange"]) {
        assert.match(c[`gameShared.${key}`], / – /, key);
      }
    }
  });

  test("sq season label avoids a genitive the month cannot take", () => {
    assert.equal(sq["ladder.seasonOfMonth"], "Sezoni: {{month}}");
  });
});
