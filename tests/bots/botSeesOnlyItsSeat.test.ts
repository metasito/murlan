// A bot may read its own hand, the table, the played ranks and how many cards each seat holds.
// Every card it cannot see is redealt under it, and its move may not change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseMove } from "../../lib/game/autoMove.ts";
import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import { createDeck, sortHand, type GameState } from "../../lib/game/gameEngine.ts";
import { simulateMatch } from "../../lib/game/simulate.ts";
import { cardKey, mulberry32, sample } from "../support/game.ts";
import { TABLES } from "../differential/trace.ts";

const DECK = createDeck();

/** `state` with every card `seat` cannot place redealt among the other hands, their sizes kept. */
function redealtAround(state: GameState, seat: number, gone: Set<string>, rand: () => number): GameState {
  const mine = new Set(state.players[seat].hand.map((c) => c.id));
  const unseen = sample(DECK.filter((c) => !mine.has(c.id) && !gone.has(c.id)), DECK.length, rand);
  const players = state.players.map((p, i) => (i === seat ? p : { ...p, hand: sortHand(unseen.splice(0, p.hand.length)) }));
  const phase = state.exchangePhase;
  const party = !phase || phase.kind === "twoJokers" || seat === phase.winnerIdx || seat === phase.loserIdx;
  return { ...state, players, exchangePhase: party ? phase : { ...phase, cardFromLoser: sample(DECK, 1, rand)[0] } };
}

for (const { id } of BOT_PERSONALITIES) {
  for (const [table, { seats, gameMode }] of Object.entries(TABLES)) {
    test(`${id} at table ${table} moves the same whatever the hands it cannot see hold`, () => {
      const rand = mulberry32(seats * 1000 + id.length);
      let compared = 0;
      let plays = 0;
      for (let seed = 1; seed <= 6; seed++) {
        let gone = new Set<string>();
        simulateMatch({
          seed,
          players: Array.from({ length: seats }, (_, i) => ({ name: `b${i}`, type: "bot" as const, personality: id })),
          gameMode,
          length: "short",
          botRng: mulberry32,
          onRoundStart: () => { gone = new Set(); },
          onMove: ({ state, seat, move }) => {
            for (let k = 0; k < 3; k++) {
              const redealt = redealtAround(state, seat, gone, rand);
              const chooses = (s: GameState) => chooseMove(s, seat, "bot", mulberry32(k));
              assert.deepEqual(chooses(redealt), chooses(state), `seed ${seed}, seat ${seat}, holding ${cardKey(state.players[seat].hand)}`);
              if (redealt.players.some((p, i) => cardKey(p.hand) !== cardKey(state.players[i].hand))) compared++;
            }
            if (move.move.kind === "play") {
              plays++;
              for (const c of move.move.combo.cards) gone.add(c.id);
            }
          },
        });
      }
      assert.ok(plays > 200, `only ${plays} plays`);
      assert.ok(compared > 600, `only ${compared} positions had their unseen cards changed`);
    });
  }
}
