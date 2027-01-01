// tests/ui-rules/renameCopy.test.ts — the ways a rename can fail read as different sentences.
//
// Copy that distinguishes nothing looks exactly like copy that works: every
// path shows *a* message, every locale has *a* string, and the player is told
// "something went wrong" every time. So the assertion is that the sentences
// differ from each other, in every language, rather than that each exists.
// That the screen shows the server's one: tests/native/profileForm.test.tsx.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { SUPPORTED_LOCALES, catalogs, type Locale } from "../../shared/i18n.ts";

/** Every distinct thing a player can be told about a refused rename. */
const FAILURE_KEYS = [
  // Codes the server emits.
  "server.USERNAME_TOO_SHORT",
  "server.USERNAME_TOO_LONG",
  "server.USERNAME_INVALID_CHARS",
  "server.USERNAME_NOT_ALLOWED",
  "server.USERNAME_TAKEN",
  "server.RENAME_RATE_LIMITED",
  // …and the one for a failure that was not the server answering at all.
  "profile.renameFailed",
] as const;

describe("a refused rename says which refusal it was", () => {
  test("every failure has a sentence in every locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const key of FAILURE_KEYS) {
        const value = catalogs[locale as Locale][key];
        assert.ok(value, `${locale} is missing ${key}`);
        assert.ok(value.trim().length > 0, `${locale}'s ${key} is blank`);
      }
    }
  });

  test("no two of them are the same sentence, in any locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const seen = new Map<string, string>();
      for (const key of FAILURE_KEYS) {
        const value = catalogs[locale as Locale][key];
        const first = seen.get(value);
        assert.equal(
          first,
          undefined,
          `${locale}: ${key} and ${first} are the same sentence, so the player cannot tell them apart`
        );
        seen.set(value, key);
      }
    }
  });

  // A number hardcoded into the copy drifts the moment the rule moves.
  test("every sentence with a bound interpolates it rather than naming it", () => {
    const bounds = {
      "server.USERNAME_TOO_SHORT": ["min"],
      "server.USERNAME_TOO_LONG": ["max"],
      "server.PASSWORD_TOO_SHORT": ["min"],
      "server.PASSWORD_TOO_LONG": ["max"],
      "auth.usernameRule": ["min", "max"],
      "auth.passwordRule": ["min"],
    } as const;
    for (const locale of SUPPORTED_LOCALES) {
      for (const [key, names] of Object.entries(bounds) as [keyof typeof bounds, readonly string[]][]) {
        const sentence = catalogs[locale as Locale][key];
        for (const name of names) assert.ok(sentence.includes(`{{${name}}}`), `${locale}'s ${key} names no ${name}`);
        assert.ok(!/\d/.test(sentence), `${locale}'s ${key} hardcodes a bound`);
      }
    }
  });
});
