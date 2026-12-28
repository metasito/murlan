import { PixelRatio } from "react-native";
import { createDeck, applyMove, startRound, type Card, type GameState, type Move } from "@/lib/game/gameEngine";
import { BOT_PERSONALITIES, botSeatNames } from "@/lib/game/botPersonalities";
import { registerBenchScenario, type BenchContext } from "../bench";
import { botTable, driveBots, momentRow, seedRandomness } from "../benchTable";
import { benchHandles, diag } from "../index";
import { probe } from "../probe";

const ROUNDS = 3;
const FLUSH_MS = 250;
const GAP_MS = 700;
const SELECT_MS = 500;
const PLAY_MS = 30000;
const LANDINGS_ONLY = false;
const STEP_MS = 1800;
const SEED = 2093;

const BOTS = BOT_PERSONALITIES.slice(0, 3).map((bot) => bot.id);
const SEATS = [{ name: "You", type: "human" as const }, ...botSeatNames(BOTS).map((name, i) => ({ name, type: "bot" as const, personality: BOTS[i] }))];

const DECK = new Map(createDeck().map((card) => [card.id, card]));
const cards = (ids: string): Card[] => ids.split(" ").map((id) => DECK.get(id)!);

const FULL = [
  "3_spades 4_diamonds 6_clubs 7_diamonds 8_spades 9_hearts K_spades K_hearts K_clubs K_diamonds J_clubs Q_spades A_spades",
  "3_clubs 4_clubs 5_clubs 7_hearts 8_hearts 9_clubs 10_hearts J_diamonds Q_hearts A_clubs A_hearts 2_clubs 2_hearts",
  "3_diamonds 4_hearts 5_diamonds 6_hearts 7_clubs 8_diamonds 9_diamonds 10_clubs J_spades Q_clubs A_diamonds 2_spades joker_colored",
  "3_hearts 4_spades 5_hearts 6_diamonds 7_spades 8_clubs 9_spades 10_diamonds J_hearts Q_diamonds 10_spades 2_diamonds joker_bw",
];
const LAST = ["3_spades", "6_hearts", "7_clubs 8_diamonds", "5_hearts"];
const LEADS = [
  ["straight", "3_spades 4_hearts 5_hearts 6_clubs 7_diamonds"],
  ["pair", "K_hearts K_clubs"],
  ["royal straight", "9_diamonds 10_diamonds J_diamonds Q_diamonds K_diamonds"],
] as const;
const POINTS = { player_0: 3, player_3: 2, player_1: 1, player_2: 0 };

const deal = (hands: string[]): GameState => startRound(SEATS, "free_for_all", { dealt: hands.map(cards) });

const play = (state: GameState, seat: number, ids: string | null): GameState => {
  const move: Move = ids === null ? { kind: "pass" } : { kind: "play", cardIds: ids.split(" ") };
  const result = applyMove(state, seat, move);
  if (!result.ok) throw new Error(`realTable: seat ${seat}'s ${ids ?? "pass"} is refused: ${result.code}`);
  return result.state;
};

registerBenchScenario("realTable", async (ctx) => {
  diag({ k: "screen", t: performance.now(), density: PixelRatio.get() });
  const rounds = Number(ctx.params.rounds ?? ROUNDS);
  const landingsOnly = LANDINGS_ONLY || ctx.params.landings === "1";
  try {
    for (let round = 0; round < rounds; round++) await playRound(ctx, round, landingsOnly);
    await playOn(ctx);
  } finally {
    ctx.frames(false);
    void ctx.armFrames(false);
    await ctx.showTable(null);
  }
});

/** Bots at a player's pace with no frame loop of the bench's own, so what is spent is the table's: the energy window. */
async function playOn(ctx: BenchContext): Promise<void> {
  const ms = Number(ctx.params.play ?? PLAY_MS);
  if (ms <= 0) return;
  const unseed = seedRandomness(SEED);
  try {
    await ctx.showTable(null);
    await ctx.sleep(GAP_MS);
    const table = botTable();
    await ctx.showTable(table);
    await ctx.sleep(5000);
    momentRow("ordinary play", 0, "start");
    const until = performance.now() + ms;
    await driveBots(ctx, table, STEP_MS, undefined, () => performance.now() >= until);
    momentRow("ordinary play", 0, "end");
    await ctx.sleep(FLUSH_MS);
  } finally {
    unseed();
  }
}

type AfterMoment = (name: string) => Promise<void>;

const stage = (ctx: BenchContext, round: number, after?: AfterMoment) => ({
  moment: async (name: string, framed: boolean, body: () => Promise<void>) => {
    if (framed) ctx.frames(true);
    momentRow(name, round, "start");
    await body();
    momentRow(name, round, "end");
    if (framed) ctx.frames(false);
    await after?.(name);
    await ctx.sleep(FLUSH_MS);
  },
  show: async (state: GameState, ms: number) => {
    await ctx.showTable(state);
    await ctx.sleep(ms);
    return state;
  },
});

/** The plays `playRound` has none of: a straight, a pair and a royal straight, each led by the viewer and passed round. */
export async function playHands(ctx: BenchContext, round: number): Promise<void> {
  const { moment, show } = stage(ctx, round);
  const own = `${LEADS.map(([, ids]) => ids).join(" ")} 2_clubs`;
  const rest = [...DECK.keys()].filter((id) => !own.split(" ").includes(id));
  await ctx.showTable(null);
  await ctx.sleep(GAP_MS);
  let s = await show(deal([own, ...[0, 13, 26].map((from) => rest.slice(from, from + 13).join(" "))]), 4500);
  await ctx.armFrames(true);
  for (const [name, ids] of LEADS) {
    await moment(name, true, async () => void (s = await show(play(s, 0, ids), 2200)));
    for (const seat of [3, 2, 1]) s = await show(play(s, seat, null), 500);
  }
  void ctx.armFrames(false);
}

export async function playRound(ctx: BenchContext, round: number, landingsOnly: boolean, after?: AfterMoment): Promise<void> {
  const { moment, show } = stage(ctx, round, after);

  await ctx.showTable(null);
  await ctx.sleep(GAP_MS);
  let s = deal(FULL);
  await ctx.armFrames(true);
  await moment("deal", true, async () => void (await show(s, 5000)));
  void ctx.armFrames(false);
  if (!landingsOnly) {
    await probe.countRefreshes(false);
    await moment("rest", false, () => ctx.sleep(3000));
    await probe.countRefreshes(true);
  }
  await ctx.armFrames(true);

  await moment("own card", true, async () => {
    benchHandles.cardPress?.("3_spades");
    await ctx.sleep(SELECT_MS);
    s = await show(play(s, 0, "3_spades"), 1500);
  });
  await moment("three bots", true, async () => {
    s = await show(play(s, 3, "5_hearts"), 1600);
    s = await show(play(s, 2, "6_hearts"), 1600);
    s = await show(play(s, 1, "7_hearts"), 1600);
  });
  await moment("bomb", true, async () => void (s = await show(play(s, 0, "K_spades K_hearts K_clubs K_diamonds"), 2500)));
  if (landingsOnly) return;
  for (const seat of [3, 2, 1]) s = await show(play(s, seat, null), 700);
  s = await show(play(s, 0, "9_hearts"), 1600);
  await moment("joker", true, async () => void (s = await show(play(s, 3, "joker_bw"), 2500)));

  void ctx.armFrames(false);
  await ctx.showTable(null);
  await ctx.sleep(GAP_MS);
  s = await show(deal(LAST), 4000);
  s = await show(play(s, 0, "3_spades"), 1600);
  s = await show(play(s, 3, "5_hearts"), 1600);
  s = await show(play(s, 2, null), 700);
  await ctx.armFrames(true);
  await moment("last card to podium", true, async () => {
    s = play(s, 1, "6_hearts");
    if (!s.roundOver) throw new Error("realTable: the last card did not end the round");
    await ctx.showTable(s, POINTS);
    await ctx.sleep(7000);
  });
  await moment("next deal", true, async () => {
    await ctx.showTable(deal(FULL), POINTS, true);
    await ctx.sleep(3000);
  });
  void ctx.armFrames(false);
}
