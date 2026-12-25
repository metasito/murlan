// `game:state` that goes unacknowledged is sent once more, re-derived from the
// table as it is by then, never replayed from the snapshot that missed.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { dealtTable } from "../helpers/onlineTable.ts";
import { sendGameStateTo } from "../../server/game/gamePersistence.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import type { WireGameState } from "../../shared/protocol.ts";

const ROOM = "state-retry-room";

afterEach(() => activeGames.delete(ROOM));

test("the retry sends the live table, not the state that missed", () => {
  const { rt, missAck, events } = recordingRuntime();
  const sent = dealtTable(ROOM);
  const live = { ...sent, gameState: { ...sent.gameState, passCount: 1 } };
  activeGames.set(ROOM, live);

  missAck("ana");
  sendGameStateTo(rt, "ana", sent);

  const states = events("game:state") as WireGameState[];
  assert.deepEqual(
    states.map((s) => s.passCount),
    [0, 1]
  );
});

test("each state a table sends names its room and is ordered after the last", () => {
  const { rt, events } = recordingRuntime();
  const game = dealtTable(ROOM, { seq: 4 });

  sendGameStateTo(rt, "ana", game);
  sendGameStateTo(rt, "ana", game);

  assert.deepEqual(
    (events("game:state") as WireGameState[]).map(({ roomId, epoch, seq }) => ({ roomId, epoch, seq })),
    [{ roomId: ROOM, epoch: 0, seq: 5 }, { roomId: ROOM, epoch: 0, seq: 6 }]
  );
});

test("a table that ended before the retry sends nothing more", () => {
  const { rt, missAck, events } = recordingRuntime();

  missAck("ana");
  sendGameStateTo(rt, "ana", dealtTable(ROOM));

  assert.equal(events("game:state").length, 1);
});
