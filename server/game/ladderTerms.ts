import type { TableRuntime } from "./tableRuntime.ts";
import type { OnlineGameState } from "./gameRoom.ts";
import type { Room } from "../../shared/schema.ts";
import { rankedAmong, standingsOf, type LadderTerms } from "../../lib/game/rating.ts";
import { logger } from "../shared/logger.ts";

type Friends = TableRuntime["store"]["friends"];
type LadderRoom = Pick<Room, "id" | "autoStart" | "joinedByCode" | "gameMode" | "maxPlayers">;

/** A read that fails leaves the match counting for nothing. */
async function termsAt(friends: Friends, room: LadderRoom, seats: () => { people: string[]; bots: number }): Promise<LadderTerms> {
  // A quick match's host may start it early with bots.
  const counts = () => room.autoStart && !room.joinedByCode && room.gameMode === "free_for_all" && seats().bots === 0;
  if (!counts()) return null;
  try {
    const pairs = await friends.pairsAmong(seats().people);
    // Asked again: a seat can go to a bot during the read.
    return counts() ? { friends: pairs } : null;
  } catch (err) {
    logger.error({ err, roomId: room.id }, "The table's friendships could not be read — the match is not ranked");
    return null;
  }
}

/** What the match about to be dealt at `game`'s seats counts for. */
export function ladderTermsOf(rt: TableRuntime, room: LadderRoom, game: OnlineGameState): Promise<LadderTerms> {
  return termsAt(rt.store.friends, room, () => {
    const people = Object.values(game.playerMap);
    return { people, bots: game.gameState.players.length - people.length };
  });
}

/** The accounts the running match counts for, on the terms it was dealt on. */
export function rankedInMatch(game: Pick<OnlineGameState, "ladder" | "playerMap" | "vacatedSeats">): string[] {
  if (!game.ladder) return [];
  const dealtIn = [...Object.values(game.playerMap), ...[...game.vacatedSeats.values()].map((seat) => seat.userId)];
  return rankedAmong(dealtIn, game.ladder.friends);
}

/** What the match ending at `game` is rated on. Everybody gone, whoever held out `last` stayed: one player, or those who went together. */
export function ratedAtEnd(
  game: Pick<OnlineGameState, "ladder" | "playerMap" | "vacatedSeats" | "cumulativeScores">,
  { cutShort, last }: { cutShort: boolean; last?: readonly string[] }
): ReturnType<typeof standingsOf> {
  const seated = Object.values(game.playerMap);
  const here = seated.length === 0 && last !== undefined ? last : seated;
  return standingsOf(game.ladder, {
    here: here.map((userId) => ({ userId, points: game.cumulativeScores[userId] ?? 0 })),
    gone: [...game.vacatedSeats.values()].map((seat) => seat.userId).filter((userId) => !here.includes(userId)),
    cutShort,
  });
}

/** The accounts a match would count for, dealt to the people in the lobby; an open seat may yet bring each a stranger. */
export async function rankedInLobby(friends: Friends, room: LadderRoom, people: string[]): Promise<string[]> {
  const terms = await termsAt(friends, room, () => ({ people, bots: 0 }));
  if (!terms) return [];
  return people.length < room.maxPlayers ? people : rankedAmong(people, terms.friends);
}
