// tests/ui-rules/homeMenuModel.test.ts — one card in front, one thing the button does, and every way to play on offer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { homeMenu, WAYS_TO_PLAY, type HomeMode } from "../../components/homeMenuModel.ts";

const BOOL = [false, true];
const STATES = BOOL.flatMap((savedGame) =>
  BOOL.flatMap((account) => BOOL.flatMap((activeRoom) => BOOL.flatMap((offline) => BOOL.map((invited) => ({ savedGame, account, activeRoom, offline, invited })))))
);
const CHOICES: (HomeMode | null)[] = [null, ...WAYS_TO_PLAY];
const describe = (state: object) => JSON.stringify(state);
const card = (menu: ReturnType<typeof homeMenu>, mode: HomeMode) => menu.cards.find((c) => c.mode === mode)!;

test("every way to play is offered exactly once, in one order, whatever is in front", () => {
  for (const state of STATES)
    for (const chosen of CHOICES)
      assert.deepEqual(homeMenu({ ...state, chosen }).cards.map((c) => c.mode), [...WAYS_TO_PLAY], describe({ ...state, chosen }));
});

test("the card in front is the one the player chose, unless it cannot be reached", () => {
  for (const state of STATES)
    for (const chosen of WAYS_TO_PLAY) {
      const menu = homeMenu({ ...state, chosen });
      if (!card(menu, chosen).unreachable) assert.equal(menu.front, chosen, describe({ ...state, chosen }));
      assert.equal(card(menu, menu.front).unreachable, false, `${describe({ ...state, chosen })}: a card that cannot be reached is in front`);
    }
});

test("before the player chooses, a held table leads, then an invitation, then a save, then the bots with no network or no account, then Online", () => {
  const lead = (state: object) => homeMenu({ savedGame: false, account: true, ...state });
  assert.equal(lead({ activeRoom: true, savedGame: true, offline: true }).action, "returnToTable");
  assert.equal(lead({ activeRoom: true, invited: true }).action, "returnToTable");
  assert.equal(lead({ invited: true, savedGame: true }).action, "join");
  assert.equal(lead({ savedGame: true, offline: true, invited: true }).action, "resume");
  assert.equal(lead({ offline: true }).action, "offline");
  assert.equal(lead({}).action, "online");
  assert.equal(lead({ account: false }).action, "offline");
  assert.equal(lead({ account: false, unknown: true }).action, "offline");
});

test("resume is the button only on the bots' card and only with something to resume, with a new match beside it", () => {
  for (const state of STATES)
    for (const chosen of CHOICES) {
      const menu = homeMenu({ ...state, chosen });
      assert.equal(menu.action === "resume", menu.front === "offline" && state.savedGame, describe({ ...state, chosen }));
      assert.equal(menu.offersNewMatch, menu.action === "resume", describe({ ...state, chosen }));
    }
});

test("an invitation is the button only on the friends' card, with a room of one's own beside it", () => {
  for (const state of STATES)
    for (const chosen of CHOICES) {
      const menu = homeMenu({ ...state, chosen });
      assert.equal(menu.action === "join", menu.front === "friends" && state.invited && state.account, describe({ ...state, chosen }));
      assert.equal(menu.offersOwnRoom, menu.action === "join", describe({ ...state, chosen }));
    }
});

test("the way back to a table is the button only on Online's card and only with a table to return to", () => {
  for (const state of STATES)
    for (const chosen of CHOICES) {
      const menu = homeMenu({ ...state, chosen });
      assert.equal(menu.action === "returnToTable", menu.front === "online" && state.activeRoom, describe({ ...state, chosen }));
    }
});

test("a save and a held table are each reachable whatever else leads", () => {
  for (const state of STATES) {
    if (state.savedGame) assert.equal(homeMenu({ ...state, chosen: "offline" }).action, "resume", describe(state));
    if (state.activeRoom) assert.equal(homeMenu({ ...state, chosen: "online" }).action, "returnToTable", describe(state));
  }
});

test("signed out, the account-only ways are locked and still offered; signed in, nothing is", () => {
  for (const state of STATES)
    for (const c of homeMenu(state).cards)
      assert.equal(c.locked, !state.account && (c.mode === "friends" || c.mode === "online"), `${describe(state)}: ${c.mode}`);
});

test("nothing is locked while nobody has said who is playing", () => {
  for (const chosen of CHOICES) {
    const menu = homeMenu({ savedGame: false, account: false, unknown: true, chosen });
    assert.equal(menu.cards.some((c) => c.locked) || menu.actionNeedsAccount, false, String(chosen));
  }
});

test("the button says it leads to signing in exactly when its way to play is locked", () => {
  for (const state of STATES)
    for (const chosen of CHOICES) {
      const menu = homeMenu({ ...state, chosen });
      const locked = !state.account && (menu.action === "online" || menu.action === "friends");
      assert.equal(menu.actionNeedsAccount, locked, describe({ ...state, chosen }));
    }
});

test("offline, every way that needs the network is unreachable, but for the way back to a held table", () => {
  for (const state of STATES)
    for (const c of homeMenu(state).cards) {
      const needsNetwork = c.mode === "friends" || (c.mode === "online" && !state.activeRoom);
      assert.equal(c.unreachable, state.offline && needsNetwork, `${describe(state)}: ${c.mode}`);
    }
});
