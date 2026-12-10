// Game-level metrics (#2188): each family moves on the event it counts, read off a scrape.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { countRejoin, countSocketClose } from "../../server/shared/metrics.ts";
import { activeGames, userSocketMap } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { scraped } from "../helpers/scrape.ts";

afterEach(() => {
  activeGames.delete("metrics-a");
  activeGames.delete("metrics-b");
  userSocketMap.delete("metrics-user");
});

test("tables_live and sockets_connected follow what this instance holds", async () => {
  const tables = await scraped("tables_live");
  const sockets = await scraped("sockets_connected");
  activeGames.set("metrics-a", onlineTable({ roomId: "metrics-a" }));
  activeGames.set("metrics-b", onlineTable({ roomId: "metrics-b" }));
  userSocketMap.set("metrics-user", "socket-1");
  assert.equal((await scraped("tables_live")) - tables, 2);
  assert.equal((await scraped("sockets_connected")) - sockets, 1);
});

test("a close reason or rejoin code nobody named lands in one bounded bucket, never a new label", async () => {
  const other = await scraped("socket_closes_total", { reason: "other" });
  const named = await scraped("socket_closes_total", { reason: "ping timeout" });
  const serverError = await scraped("rejoins_total", { code: "SERVER_ERROR" });
  countSocketClose("a reason from a newer socket.io");
  countSocketClose("ping timeout");
  countRejoin("constructor");
  assert.equal((await scraped("socket_closes_total", { reason: "other" })) - other, 1);
  assert.equal((await scraped("socket_closes_total", { reason: "ping timeout" })) - named, 1);
  assert.equal((await scraped("rejoins_total", { code: "SERVER_ERROR" })) - serverError, 1);
  assert.equal(await scraped("socket_closes_total", { reason: "a reason from a newer socket.io" }), 0);
});
