// The server behind the store pictures: invented accounts, a season's ranking and one table of friends.
import { execFileSync } from "node:child_process";
import net from "node:net";
import { dealOf, reach, type Step } from "../../lib/situation.ts";
import { BOT_PERSONALITIES, botSeatNames } from "../../lib/game/botPersonalities.ts";
import type { Move } from "../../lib/game/gameEngine.ts";
import { seasonKey } from "../../lib/game/rating.ts";
import { encodeOfflineSave } from "../../lib/offlineSave.ts";
import { logger } from "../../server/shared/logger.ts";
import { userRatings } from "../../shared/schema.ts";
import { intent, leaveRooms, reconnectWith, register, sendMove, settled, type RegisteredUser } from "../../tests/helpers/client.ts";
import { befriend } from "../../tests/helpers/friends.ts";
import { redealExactly } from "../../tests/helpers/liveGame.ts";
import { setUpRoom, startGame, type Client } from "../../tests/helpers/table.ts";
import { startTestServer } from "../../tests/helpers/testServer.ts";
import { FRIENDS, FRIENDS_TABLE, VIEWER, type Scene } from "./scenes.ts";

/** Compiled into the pictured build as `EXPO_PUBLIC_DOMAIN`, so the port cannot be chosen at run time. */
export const APP_PORT = 5077;

/** Seven: the smaller phone cuts an eighth row in half. */
const LADDER: readonly (readonly [name: string, rating: number, rounds: number])[] = [
  ["Arta", 1364, 88],
  ["Marco", 1331, 74],
  [VIEWER, 1298, 61],
  ["Drita", 1276, 69],
  ["Luca", 1241, 52],
  ["Elira", 1219, 47],
  ["Sofia", 1187, 40],
];

/** An unfinished offline match standing on `scene`, the empty seats filled by the bots the lobby names. */
export function offlineSaveOf(scene: Scene): string {
  const gameState = reach(scene.situation);
  const bots = BOT_PERSONALITIES.map((p) => p.id);
  const names = [VIEWER, ...botSeatNames(gameState.players.slice(1).map((_, i) => bots[i % bots.length]))];
  return encodeOfflineSave({
    gameState: {
      ...gameState,
      players: gameState.players.map((p, seat) => ({
        ...p,
        name: names[seat],
        ...(seat > 0 && { personality: bots[(seat - 1) % bots.length] }),
      })),
    },
    match: { length: "match", target: 21, scores: {}, rounds: [], over: false, winners: [], isDraw: false },
    dealFirstSeat: 0,
  });
}

const moveOf = (step: Step): Move =>
  "play" in step ? { kind: "play", cardIds: step.play.split(" ") } : "giveback" in step ? { kind: "giveback", cardId: step.giveback } : { kind: "pass" };

/** Names a Postgres and a Redis for `openTable`: the caller's own, or the Docker stack of scripts/dev/dev-stack.mjs. */
export function databaseEnv(root: string): void {
  if (process.env.DATABASE_URL && process.env.REDIS_URL) return;
  const stack = (what: string) => execFileSync(process.execPath, ["scripts/dev/dev-stack.mjs", what], { cwd: root, encoding: "utf8" });
  stack("up");
  for (const line of stack("env").split("\n")) {
    const [, key, value] = /^(?:export )?(DATABASE_URL|REDIS_URL)=["']?([^"'\s]+)/.exec(line) ?? [];
    if (key) process.env[key] = value;
  }
}

export async function openTable() {
  logger.level = "warn";
  const server = await startTestServer();
  const sockets = new Set<net.Socket>();
  const forward = net.createServer((phone) => {
    const up = net.connect(server.port, "127.0.0.1");
    for (const [a, b] of [[phone, up], [up, phone]]) {
      sockets.add(a);
      a.pipe(b);
      a.on("error", () => b.destroy());
      a.on("close", () => sockets.delete(a));
    }
  });
  await new Promise<void>((resolve, reject) => forward.once("error", reject).listen(APP_PORT, "127.0.0.1", resolve));

  const accounts = new Map<string, { user: RegisteredUser; cookie: string }>();
  for (const [name, rating, rounds] of LADDER) {
    const account = await register(server, name);
    accounts.set(name, account);
    await server.db.insert(userRatings).values({ userId: account.user.id, season: seasonKey(new Date()), rating, rounds });
  }
  const viewer = accounts.get(VIEWER)!;
  const friends = FRIENDS.map((name) => accounts.get(name)!);
  for (const friend of friends) await befriend(server, viewer, friend);
  let seated: Client[] = [];
  let roomId = "";

  return {
    viewer: viewer.user,
    /** The viewer's session cookie as the server set it. */
    session(): { name: string; value: string } {
      const [pair] = viewer.cookie.split(";");
      const eq = pair.indexOf("=");
      return { name: pair.slice(0, eq), value: pair.slice(eq + 1) };
    },
    /** Gives up the viewer's chair: signed in with a live game, the app goes back to it from any screen. */
    async leave(): Promise<void> {
      const socket = await reconnectWith(server, viewer.cookie);
      await leaveRooms([socket]);
      socket.close();
    },
    /** Seats the four friends at a new table and leaves the viewer's chair to the phone. */
    async seat(): Promise<string> {
      const opened: Client[] = [];
      // Opened per table: a boot of the next simulator holds this process past a socket's ping deadline.
      for (const { user, cookie } of [viewer, ...friends]) opened.push({ user, cookie, socket: await reconnectWith(server, cookie) });
      for (const { socket } of seated) socket.close();
      seated = opened;
      await leaveRooms(seated.map((c) => c.socket));
      ({ roomId } = await setUpRoom(seated, 4));
      await startGame(seated);
      seated[0].socket.close();
      return roomId;
    },
    /** Deals the friends' hands and plays them into the viewer's turn. */
    async deal(): Promise<void> {
      const { situation } = FRIENDS_TABLE;
      const hands = dealOf(situation).map((hand) => hand.map((card) => card.id));
      if (!redealExactly(server.rt, roomId, hands, { opening: situation.opening })) throw new Error("the friends' table is not live");
      for (const step of situation.moves) {
        const { socket } = seated[step.seat];
        await settled(socket);
        const reply = await sendMove(socket, moveOf(step));
        if (!reply.ok) throw new Error(`seat ${step.seat}'s move is refused: ${JSON.stringify(reply)}`);
      }
    },
    async say(): Promise<void> {
      await intent(seated[2].socket, "game:phrase", { phrase: "goodLuck" });
      await intent(seated[1].socket, "game:reaction", { emoji: "👏" });
    },
    async close(): Promise<void> {
      for (const { socket } of seated) socket.close();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => forward.close(resolve));
      await server.stop();
    },
  };
}

export type StoreTable = Awaited<ReturnType<typeof openTable>>;
