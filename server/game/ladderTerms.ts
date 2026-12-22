import type { TableRuntime } from "./tableRuntime.ts";
import type { OnlineGameState } from "./gameRoom.ts";
import type { Room } from "../../shared/schema.ts";
import { countsForLadder, type LadderTerms } from "../../lib/game/rating.ts";
import { logger } from "../shared/logger.ts";

/** What the match about to be dealt at `game`'s seats counts for. A read that fails leaves it counting for nothing. */
export async function ladderTermsOf(
  rt: TableRuntime,
  room: Pick<Room, "autoStart" | "gameMode">,
  game: OnlineGameState
): Promise<LadderTerms> {
  const counts = () =>
    countsForLadder({
      matchmade: room.autoStart,
      gameMode: room.gameMode,
      bots: game.gameState.players.length - Object.keys(game.playerMap).length,
    });
  if (!counts()) return null;
  try {
    const friends = await rt.store.friends.pairsAmong(Object.values(game.playerMap));
    // Asked again: a seat can go to a bot during the read.
    return counts() ? { friends } : null;
  } catch (err) {
    logger.error({ err, roomId: game.roomId }, "The table's friendships could not be read — the match is not ranked");
    return null;
  }
}
