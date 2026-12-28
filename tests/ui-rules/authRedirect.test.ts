import { test } from "node:test";
import assert from "node:assert/strict";
import { authReasonFor, destinationAfterAuth, returnPathFor } from "../../lib/authRedirect.ts";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

test("with no destination, signing in lands on home", () => {
  assert.equal(destinationAfterAuth(undefined), "/");
  assert.equal(destinationAfterAuth(""), "/");
});

test("an in-app absolute path is carried through", () => {
  assert.equal(destinationAfterAuth("/(online)/quickmatch"), "/(online)/quickmatch");
});

test("anything the router could read as somewhere else falls back to home", () => {
  for (const hostile of [
    "//evil.example.com",
    "https://evil.example.com",
    "javascript:alert(1)",
    "(online)/quickmatch",
    "/ok\nx",
  ]) {
    assert.equal(destinationAfterAuth(hostile), "/", hostile);
  }
});

test("an online screen sends sign-in back to itself, its params included", () => {
  assert.equal(returnPathFor(["(online)", "history"], {}), "/(online)/history");
  assert.equal(returnPathFor(["(online)", "index"], {}), "/(online)");
  assert.equal(returnPathFor(["(online)", "replay"], { id: "g 7/x" }), "/(online)/replay?id=g%207%2Fx");
  assert.equal(returnPathFor(["(online)", "friends"], { tab: ["a", "b"] }), "/(online)/friends?tab=a&tab=b");
});

test("a place the destination check refuses sends sign-in home, as before", () => {
  assert.equal(returnPathFor(["", "evil.example.com"], {}), "/");
});

test("a join link keeps its code in view, and every page behind signing in is named by what waits there", () => {
  assert.deepEqual(authReasonFor("/join/abcdef"), { key: "auth.joinCodeKept", params: { code: "ABCDEF" }, room: "friends" });
  assert.deepEqual(authReasonFor("/(online)"), { key: "home.lockedFriends", room: "friends" });
  assert.equal(authReasonFor("/(online)/friends")?.key, "auth.whyFriends");
  assert.equal(authReasonFor("/(online)/leaderboard")?.key, "auth.whyRanking");
  assert.equal(authReasonFor("/(online)/history?page=2")?.key, "auth.whyHistory");
  assert.equal(authReasonFor("/(online)/replay?match=1")?.key, "auth.whyHistory");
  assert.equal(authReasonFor("/(online)/constructor"), null);
  assert.equal(authReasonFor("/(online)/quickmatch"), null);
  assert.equal(authReasonFor(undefined), null);
  assert.equal(authReasonFor("/join/not a code"), null);
});

test("what registering agrees to holds the name of each page once, in every language, so that both can be opened from it", () => {
  for (const [language, locale] of Object.entries({ en, it, sq })) {
    for (const name of [locale["legal.terms"], locale["legal.privacyPolicy"]]) {
      assert.equal(locale["legal.agreeOnRegister"].split(name).length, 2, `${language}: "${name}"`);
    }
    assert.ok(locale["legal.agreeOnRegister"].indexOf(locale["legal.terms"]) < locale["legal.agreeOnRegister"].indexOf(locale["legal.privacyPolicy"]), language);
  }
});
