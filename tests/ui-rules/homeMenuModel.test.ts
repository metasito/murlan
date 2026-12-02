// tests/ui-rules/homeMenuModel.test.ts — one hero, and never the same way to play twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { homeMenu, type HomeAction } from "../../components/homeMenuModel.ts";

const STATES = [
  { savedGame: false, account: false },
  { savedGame: false, account: true },
  { savedGame: true, account: false },
  { savedGame: true, account: true },
];

const describe = (s: { savedGame: boolean; account: boolean }) =>
  `${s.savedGame ? "a save" : "no save"}, ${s.account ? "signed in" : "signed out"}`;

test("the hero is never also a tile", () => {
  for (const state of STATES) {
    const menu = homeMenu(state);
    assert.ok(
      !menu.tiles.some((t) => t.action === menu.hero),
      `${describe(state)}: ${menu.hero} is offered as the hero and again in the grid`
    );
  }
});

test("every way to play is reachable, exactly once", () => {
  const ways: HomeAction[] = ["offline", "friends", "online", "passAndPlay"];
  for (const state of STATES) {
    const menu = homeMenu(state);
    const offered = [menu.hero, ...menu.tiles.map((t) => t.action)];
    for (const way of ways) {
      assert.equal(
        offered.filter((a) => a === way).length,
        1,
        `${describe(state)}: ${way} is offered ${offered.filter((a) => a === way).length} times`
      );
    }
  }
});

test("resume is the hero only when there is something to resume", () => {
  for (const state of STATES) {
    const menu = homeMenu(state);
    assert.equal(
      menu.hero === "resume",
      state.savedGame,
      `${describe(state)}: the hero is ${menu.hero}`
    );
    assert.ok(
      !menu.tiles.some((t) => t.action === "resume"),
      `${describe(state)}: resume appeared in the grid, where it can never be absent`
    );
  }
});

// The defect being fixed: signed out, these two were dead taps. A locked tile
// stays tappable and sends the player to sign in, so "locked" is only a flag
// the screen turns into a lock glyph and a route to /auth.
test("signed out, the account-only ways are locked and still offered", () => {
  const menu = homeMenu({ savedGame: true, account: false });
  for (const action of ["friends", "online"] as HomeAction[]) {
    const tile = menu.tiles.find((t) => t.action === action);
    assert.ok(tile, `${action} is not offered at all when signed out`);
    assert.equal(tile.locked, true, `${action} is live for a player with no account`);
  }
  assert.equal(
    menu.tiles.find((t) => t.action === "offline")?.locked,
    false,
    "offline play was locked for want of an account it does not need"
  );
});

test("signed in, nothing is locked", () => {
  for (const savedGame of [false, true]) {
    const menu = homeMenu({ savedGame, account: true });
    assert.deepEqual(
      menu.tiles.filter((t) => t.locked).map((t) => t.action),
      [],
      `signed in with ${savedGame ? "a save" : "no save"}: a tile was locked anyway`
    );
  }
});

test("a table still holding a seat outranks every other hero", () => {
  for (const state of STATES) {
    const menu = homeMenu({ ...state, activeRoom: true });
    assert.equal(menu.hero, "returnToTable", describe(state));
    assert.equal(menu.heroNeedsAccount, false, describe(state));
    assert.deepEqual(
      menu.tiles.map((t) => t.action),
      [
        ...(state.savedGame ? ["resume"] : []),
        "offline",
        "friends",
        "online",
        "passAndPlay",
      ],
      `${describe(state)}: returning to a table took a way to play out of the grid`
    );
  }
});

// A save has exactly one entry point, so whatever displaces it as the hero has
// to leave it somewhere, or it is unreachable until the room is gone.
test("a save is reachable whatever else outranks it", () => {
  for (const activeRoom of [false, true]) {
    for (const account of [false, true]) {
      const menu = homeMenu({ savedGame: true, account, activeRoom });
      const offered = [menu.hero, ...menu.tiles.map((t) => t.action)];
      assert.equal(
        offered.filter((a) => a === "resume").length,
        1,
        `activeRoom ${activeRoom}, account ${account}: resume is offered ${offered.filter((a) => a === "resume").length} times`
      );
    }
  }
});

test("returnToTable is never the hero without a room to return to", () => {
  for (const state of STATES) {
    assert.notEqual(homeMenu({ ...state, activeRoom: false }).hero, "returnToTable");
    assert.notEqual(homeMenu(state).hero, "returnToTable");
  }
});

test("the hero states it leads to signing in, and only then", () => {
  assert.equal(homeMenu({ savedGame: false, account: false }).heroNeedsAccount, true);
  assert.equal(homeMenu({ savedGame: false, account: true }).heroNeedsAccount, false);
  // A save is an offline game: resuming it needs no account, so the hero must
  // not ask for one.
  assert.equal(homeMenu({ savedGame: true, account: false }).heroNeedsAccount, false);
});

test("offline with nothing to resume, the bots lead and Online and Friends are tiles that cannot be reached", () => {
  const menu = homeMenu({ savedGame: false, account: true, offline: true });
  assert.equal(menu.hero, "offline");
  assert.deepEqual(menu.tiles.filter((t) => t.unreachable).map((t) => t.action).sort(), ["friends", "online"]);
});

test("offline does not outrank a save, and online nothing is unreachable", () => {
  assert.equal(homeMenu({ savedGame: true, account: true, offline: true }).hero, "resume");
  assert.ok(!homeMenu({ savedGame: false, account: true }).tiles.some((t) => t.unreachable));
});

test("offline, every way that needs the network is unreachable and the rest are not", () => {
  for (const state of STATES) {
    for (const tile of homeMenu({ ...state, offline: true }).tiles) {
      assert.equal(tile.unreachable, tile.action === "friends" || tile.action === "online", `${describe(state)}: ${tile.action}`);
    }
  }
});
