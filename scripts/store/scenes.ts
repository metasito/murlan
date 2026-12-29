// The three tables the store pictures are taken at, each a deal and its moves played through the engine.
import type { Situation } from "../../lib/situation.ts";

/** The seat on the phone; the other three play into its turn. */
export const VIEWER = "Ana";
export const FRIENDS = ["Marco", "Drita", "Elira"] as const;

const exchange = (winnerSeat: number, loserSeat: number) => ({ kind: "exchange", winnerSeat, loserSeat }) as const;

export interface Scene {
  situation: Situation;
  /** What the viewer has raised and is about to play. */
  raised: readonly string[];
}

export const TABLE: Scene = {
  situation: {
    name: "store-table",
    seats: 4,
    mode: "free_for_all",
    opening: exchange(2, 3),
    holding: {
      0: "5_hearts 6_clubs 8_spades 10_clubs 10_spades J_hearts Q_hearts Q_diamonds K_spades K_hearts A_spades A_diamonds 2_hearts joker_bw",
      1: "9_hearts 9_spades",
      2: "3_clubs 7_spades 7_clubs",
      3: "joker_colored 4_hearts 4_diamonds",
    },
    moves: [{ seat: 2, giveback: "3_clubs" }, { seat: 3, play: "4_hearts 4_diamonds" }, { seat: 2, play: "7_spades 7_clubs" }, { seat: 1, play: "9_hearts 9_spades" }],
  },
  raised: ["Q_hearts", "Q_diamonds"],
};

export const BOMB: Scene = {
  situation: {
    name: "store-bomb",
    seats: 3,
    mode: "free_for_all",
    opening: exchange(2, 1),
    holding: {
      0: "3_hearts 4_spades 5_clubs 7_hearts 7_spades 8_hearts 9_spades 10_hearts 10_diamonds 10_clubs 10_spades J_diamonds Q_clubs K_diamonds A_hearts 2_clubs 2_spades joker_bw",
      1: "joker_colored 5_hearts 6_hearts 7_diamonds 8_clubs 9_diamonds",
      2: "3_clubs",
    },
    moves: [{ seat: 2, giveback: "3_clubs" }, { seat: 1, play: "5_hearts 6_hearts 7_diamonds 8_clubs 9_diamonds" }],
  },
  raised: ["10_hearts", "10_diamonds", "10_clubs", "10_spades"],
};

export const FRIENDS_TABLE: Scene = {
  situation: {
    name: "store-friends",
    seats: 4,
    mode: "free_for_all",
    opening: exchange(2, 3),
    holding: {
      0: "4_clubs 6_spades 7_hearts 9_clubs 10_hearts J_diamonds Q_spades K_hearts K_diamonds K_clubs A_clubs 2_diamonds 2_spades joker_bw",
      1: "J_clubs J_hearts J_spades",
      2: "3_clubs 8_hearts 8_spades 8_diamonds",
      3: "joker_colored 5_hearts 5_diamonds 5_clubs",
    },
    moves: [
      { seat: 2, giveback: "3_clubs" },
      { seat: 3, play: "5_hearts 5_diamonds 5_clubs" },
      { seat: 2, play: "8_hearts 8_spades 8_diamonds" },
      { seat: 1, play: "J_clubs J_hearts J_spades" },
    ],
  },
  raised: ["K_hearts", "K_diamonds", "K_clubs"],
};

/** What the tutorial's straight step asks for. */
export const TUTORIAL_STRAIGHT = ["5_clubs", "6_diamonds", "7_clubs", "8_diamonds", "9_spades"];
