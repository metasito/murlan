// server/socket/socketOutbox.ts — the table runtime's presence port over the presence store; its
// output port is `delivery.ts`.
import type { Presence } from "../game/tableRuntime.ts";
import { logger } from "../shared/logger.ts";
import { socketRoomMap, userSocketMap } from "../game/gameRoom.ts";
import { locate as locateInStore, shownOnline as shownInStore, type Located } from "../store/presence.ts";
import { instanceId } from "../store/redis.ts";
import { peerUp } from "./socketAdapter.ts";

type Locate = (userIds: readonly string[], opts?: { tables?: boolean }) => Promise<Map<string, Located>>;
type Shown = (userIds: readonly string[]) => Promise<Set<string>>;

interface Connection {
  connected: true | null;
  atTable: boolean;
}

/** Answers from this instance's own sockets first: a store that cannot answer must not unseat them. */
export function storePresence(locate: Locate = locateInStore, shown: Shown = shownInStore, up: typeof peerUp = peerUp): Presence {
  /**
   * The one answer to whether each of `userIds` is connected, and seated at `roomId`; absent when not
   * connected. Presence liveness outlives a killed peer by up to INSTANCE_TTL_MS, so an entry on a
   * peer not confirmed up is null, never read as gone: one between subscriptions is still live.
   * Rejects when the store does.
   */
  async function connectedAt(userIds: readonly string[], roomId?: string): Promise<Map<string, Connection>> {
    const where = await locate(userIds, { tables: roomId !== undefined });
    const peers = [...new Set([...where.values()].map((l) => l.instance))].filter((i) => i !== instanceId);
    const confirmed = await Promise.all(
      peers.map((instance) =>
        up(instance).catch((err: unknown) => {
          logger.warn({ err, instance }, "Could not read whether a peer is connected to the cluster");
          return false;
        })
      )
    );
    const upPeers = new Set(peers.filter((_, i) => confirmed[i]));
    const seated = (room: string | null | undefined) => roomId !== undefined && room === roomId;
    const at = new Map<string, Connection>();
    for (const [userId, l] of where) {
      at.set(userId, { connected: l.instance === instanceId || upPeers.has(l.instance) ? true : null, atTable: seated(l.table) });
    }
    for (const userId of userIds) {
      const socket = userSocketMap.get(userId);
      if (socket) at.set(userId, { connected: true, atTable: seated(socketRoomMap.get(socket)) || at.get(userId)?.atTable === true });
    }
    return at;
  }

  return {
    async isOnline(userId) {
      if (userSocketMap.has(userId)) return true;
      try {
        const at = (await connectedAt([userId])).get(userId);
        return at ? at.connected : false;
      } catch (err) {
        logger.warn({ err, userId }, "Presence unreachable; treating as offline");
        return false;
      }
    },

    async isAtTable(userId, roomId) {
      const local = userSocketMap.get(userId);
      if (local && socketRoomMap.get(local) === roomId) return true;
      try {
        const at = (await connectedAt([userId], roomId)).get(userId);
        return at?.atTable ? at.connected : false;
      } catch (err) {
        logger.warn({ err, userId, roomId }, "Presence unreachable; treating as away");
        return false;
      }
    },

    async tablePresence(roomId, userIds) {
      try {
        const at = [...(await connectedAt(userIds, roomId))];
        return {
          online: new Map(at.map(([userId, c]) => [userId, c.connected])),
          atTable: new Map(at.flatMap(([userId, c]) => (c.atTable ? [[userId, c.connected]] : []))),
        };
      } catch (err) {
        logger.warn({ err, roomId }, "Presence unreachable");
        return null;
      }
    },

    async onlineAmong(userIds) {
      try {
        const at = await connectedAt(userIds);
        return [...at.values()].every((c) => c.connected) ? new Set(at.keys()) : null;
      } catch (err) {
        logger.warn({ err }, "Presence unreachable");
        return null;
      }
    },

    async shownAmong(userIds) {
      const here = userIds.filter((id) => userSocketMap.has(id));
      if (here.length === userIds.length) return new Set(here);
      try {
        return new Set([...here, ...(await shown(userIds))]);
      } catch (err) {
        // A friend elsewhere shown offline is the smaller wrong.
        logger.warn({ err }, "Presence did not answer; only this instance's accounts are shown online");
        return new Set(here);
      }
    },
  };
}
