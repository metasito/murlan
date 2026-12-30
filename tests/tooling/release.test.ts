import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { databaseFits, dropRefusal, rollbackRefusal, targetOf } from "../../tools/release/release.mjs";

describe("what a release refuses to do on its own", () => {
  it("reads `backend` as the game, and no other unknown target", () => {
    assert.equal(targetOf("backend"), "game");
    assert.equal(targetOf("db"), "db");
    assert.equal(targetOf("gmae"), null);
    assert.equal(targetOf(undefined), null);
  });

  it("boots on a database only from a baseline the image knows, until launch", () => {
    assert.equal(databaseFits("2", [2], false), true);
    assert.equal(databaseFits("1", [2], false), false);
    // Launched: the server applies newer migrations, and a rollback finds newer ones applied.
    assert.equal(databaseFits("1", [2], true), true);
  });

  it("destroys a database only before launch, and only when told what it holds", () => {
    assert.equal(dropRefusal({ launched: [false, false], accounts: 6, accepted: "6" }), null);
    assert.match(dropRefusal({ launched: [false, false], accounts: 6, accepted: undefined }) ?? "", /--drop-accounts=6/);
    assert.match(dropRefusal({ launched: [false, false], accounts: 7, accepted: "6" }) ?? "", /--drop-accounts=7/);
    assert.match(dropRefusal({ launched: [true, false], accounts: 0, accepted: "0" }) ?? "", /launched/);
  });

  it("does not roll back onto a recreated database or past a stored-match version", () => {
    const at = (version: string) => ({ "murlan.game-schema-version": version });
    assert.equal(rollbackRefusal({ recreated: false, live: at("1"), next: at("1") }), null);
    assert.match(rollbackRefusal({ recreated: true, live: at("1"), next: at("1") }) ?? "", /recreated/);
    assert.match(rollbackRefusal({ recreated: false, live: at("1"), next: at("2") }) ?? "", /drain/);
    assert.match(rollbackRefusal({ recreated: false, live: null, next: at("1") }) ?? "", /no image before/);
  });
});
