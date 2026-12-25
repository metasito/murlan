// A refusal the owning table decides travels back as a value through the
// router, and the asking socket's `onEvent` is the one place it is told.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { fakeSocket } from "../helpers/fakeSocket.ts";
import { activeGames, socketRoomMap } from "../../server/game/gameRoom.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { registerGameplayHandlers } from "../../server/socket/socketGameplay.ts";
import { __resetRateLimits } from "../../server/socket/socketSafety.ts";
import { payload } from "../../server/shared/payload.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { card, seated, state } from "../support/game.ts";

const ROOM = "routed-refusal-room";

before(() => {
  __resetRateLimits();
});

after(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
  socketRoomMap.delete("s1");
});

test("a pass the owner refuses during the exchange reaches the asking socket once, from onEvent", async () => {
  const { rt, sent: ownerEmits } = recordingRuntime();
  const gameState = state({
    players: seated("A", "B"),
    lastPlayedBy: -1,
    exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades") },
  });
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: { 0: "u1", 1: "u2" }, gameState }));
  const { socket, emitted, send } = fakeSocket("s1", "u1");
  socketRoomMap.set("s1", ROOM);
  registerGameplayHandlers({ rt, socket, userId: "u1" });

  assert.deepEqual(await send("game:pass", { turn: "0" }), { ok: false, code: "EXCHANGE_PENDING" });
  assert.deepEqual(emitted, [{ event: "game:error", payload: payload("EXCHANGE_PENDING") }]);
  assert.deepEqual(ownerEmits.filter((e) => e.event.endsWith(":error")), [], "the owner says nothing itself");
});
