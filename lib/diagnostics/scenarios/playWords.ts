import { applyMove, createDeck, openingAfter, startRound, type GameState } from "@/lib/game/gameEngine";
import { registerBenchScenario, type BenchContext } from "../bench";
import { momentRow } from "../benchTable";
import { diag } from "../index";

const ROUNDS = 6;
/** Longer than a throw and its word together. */
const WORD_MS = 2600;
const CARD_MS = 1200;
const PASS_MS = 700;

const SEATS = [{ name: "You", type: "human" as const }, { name: "B", type: "human" as const }];
const POINTS = { player_0: 3, player_1: 1 };
const DECK = new Map(createDeck().map((card) => [card.id, card]));

const KINGS = "K_hearts K_spades K_clubs K_diamonds";
const TWOS = "2_hearts 2_spades 2_clubs 2_diamonds";
const SEVEN = "4_spades 5_clubs 6_diamonds 7_hearts 8_spades 9_clubs 10_diamonds";
const EIGHT = "4_hearts 5_spades 6_clubs 7_diamonds 8_hearts 9_spades 10_clubs J_diamonds";
const JOKER = "joker_colored";

const move = (state: GameState, seat: number, what: Parameters<typeof applyMove>[2]): GameState => {
  const result = applyMove(state, seat, what);
  if (!result.ok) throw new Error(`playWords: seat ${seat}'s ${JSON.stringify(what)} is refused: ${result.code}`);
  return result.state;
};

/** A heads-up match on one table, never taken down: each round a bomb, a run of seven, a run of eight and a bomb. */
registerBenchScenario("playWords", async (ctx) => {
  let state: GameState | null = null;
  try {
    for (let round = 0; round < ROUNDS; round++) state = await playRound(ctx, round, state);
  } finally {
    await ctx.showTable(null);
  }
});

async function playRound(ctx: BenchContext, round: number, last: GameState | null): Promise<GameState> {
  const own = `3_spades ${EIGHT} ${KINGS}`;
  const theirs = `${TWOS} ${SEVEN} Q_hearts Q_clubs`;
  // The loser's best card goes to the winner, so the joker is dealt to whoever makes it the winner's.
  const dealt = (last ? [own, `${theirs} ${JOKER}`] : [`${own} ${JOKER}`, theirs]).map((hand) => hand.split(" ").map((id) => DECK.get(id)!));
  let s = startRound(SEATS, "free_for_all", last ? { dealt, opening: openingAfter(last) } : { dealt });
  const show = async (next: GameState, ms: number, fresh = false) => {
    s = next;
    await ctx.showTable(s, POINTS, fresh);
    await ctx.sleep(ms);
  };
  const play = async (name: string, seat: number, ids: string, ms = WORD_MS) => {
    momentRow(name, round, "start");
    await show(move(s, seat, { kind: "play", cardIds: ids.split(" ") }), ms);
    momentRow(name, round, "end");
  };
  const pass = (seat: number) => show(move(s, seat, { kind: "pass" }), PASS_MS);

  diag({ k: "round", t: performance.now(), round, wall: Date.now() });
  await show(s, 5000, last !== null);
  if (last) await show(move(s, 0, { kind: "giveback", cardId: "3_spades" }), 4500);
  else await play("card", 0, "3_spades", CARD_MS);
  await play("bomb 2", 1, TWOS);
  await pass(0);
  await play("run 7", 1, SEVEN);
  await pass(0);
  await play("card", 1, "Q_hearts", CARD_MS);
  await play("card", 0, JOKER, 2000);
  await pass(1);
  await play("run 8", 0, EIGHT);
  await pass(1);
  await play("bomb K", 0, KINGS);
  if (!s.roundOver) throw new Error("playWords: the last bomb did not end the round");
  await ctx.sleep(4500);
  return s;
}
