// The exchange ceremony window is measured on the server's one clock: the
// broadcast that closes the phase stamps it, and the sanitizer that ends it
// reads it, from the same `now()` the turn clock runs on.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { publishState, sanitizeStateForPlayer } from "../../server/game/gamePersistence.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { exchangeAnnounceMs } from "../../lib/timeline/exchangeTimeline.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { card, state } from "../support/game.ts";

const RETURNED = card("6", "clubs");
const USERS = ["u0", "u1", "u2", "u3"];
const WINNER = 1;
const LOSER = 3;
const BYSTANDER = 0;

function justClosedExchange() {
  const gameState = state({
    lastPlayedBy: -1,
    lastMove: { seq: 1, kind: "giveback", seat: WINNER },
    exchangePhase: { kind: "settled", winnerIdx: WINNER, loserIdx: LOSER, cardFromLoser: card("A", "spades"), cardToLoser: RETURNED },
  });
  return onlineTable({
    roomId: "exchange-clock-room",
    gameState,
    playerMap: Object.fromEntries(USERS.map((u, i) => [i, u])),
  });
}

describe("the exchange ceremony runs on the server clock", () => {
  test("advancing the clock past the ceremony ends it for the table, and the loser keeps the card", (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    const game = justClosedExchange();
    const { rt, events } = recordingRuntime();

    void publishState(rt, game);
    const during = events("game:state")[BYSTANDER] as { exchangePhase?: { cardToLoser?: unknown } };
    assert.deepEqual(during.exchangePhase?.cardToLoser, RETURNED, "inside the window the table is shown the card");

    clock.advance(exchangeAnnounceMs(false) + 1);
    const view = (seat: number) =>
      sanitizeStateForPlayer(game.gameState, USERS[seat]!, game.playerMap).exchangePhase as { cardToLoser?: unknown } | undefined;
    assert.equal(view(BYSTANDER)?.cardToLoser, undefined, "the ceremony is over on the clock the turn runs on");
    assert.deepEqual(view(LOSER)?.cardToLoser, RETURNED, "a participant keeps the card either way");
  });
});
