import { packPersistedState, type PersistedMatch, type PersistedSeats } from "../../shared/persistedEnvelope.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";
import { midRound, seated } from "../support/game.ts";

export const NO_SEATS: PersistedSeats = { vacatedSeats: [], releasedSeats: [], weakSeats: [], abandonedSeats: [], endMatchVotes: [] };

/** The `active_games` row of Ana, `p0`, and Besi, `p1`, in the first round of a match. */
export const duelRow = (state: Partial<GameState> = {}, match: Partial<PersistedMatch> = {}, seats = NO_SEATS) =>
  packPersistedState(
    midRound({ players: seated("Ana", "Besi"), ...state }),
    {},
    0,
    "AAAAAA",
    {
      playerMap: { 0: "ana", 1: "besi" },
      scores: {},
      gameMode: "free_for_all",
      matchLength: "match",
      matchTarget: 21,
      maxPlayers: 2,
      roundsPlayed: 0,
      endedByVote: false,
      matchOver: false,
      ladder: null,
      rematchVotes: [],
      ...match,
    },
    seats
  );
