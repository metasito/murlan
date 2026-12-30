// server/socket/friendships.ts — every friendship action: the store write, and
// whoever has to hear about it. Routes and socket handlers only translate the
// result into a status code or an ack.
import { friendStore, type AddFriendRefusal } from "../store/friendStore.ts";
import { userStore } from "../store/userStore.ts";
import { roomStore } from "../store/roomStore.ts";
import { friendRequestRow, friendRow } from "../store/friendRows.ts";
import type { FriendRequestAccepted, FriendRequestIncoming } from "../../shared/http.ts";
import { logger } from "../shared/logger.ts";
import { notifiableAmong, notifyUser } from "./push.ts";
import { announceRoom, emitToUser, isOnline, isShownOnline } from "./socketRegistry.ts";
import { confirmedThere } from "../game/presenceAnswer.ts";
import { bumpSocial, claimInvitePush, isHidden } from "../store/presence.ts";
import { track } from "../shared/inFlight.ts";

export interface FriendshipDeps {
  friendStore: Pick<
    typeof friendStore,
    | "addFriend"
    | "acceptFriend"
    | "declineFriendRequest"
    | "cancelFriendRequest"
    | "declineGameInvite"
    | "removeFriend"
    | "areFriends"
    | "recordGameInvite"
    | "counterparts"
    | "block"
    | "unblock"
    | "blockedBetween"
  >;
  userStore: Pick<typeof userStore, "getUser" | "getUserByUsername">;
  roomStore: Pick<typeof roomStore, "getRoomByCode" | "getRoomPlayers">;
  emitToUser: typeof emitToUser;
  isShownOnline: (userId: string) => Promise<boolean>;
  /** Strict: an account shown online while its instance leaves has no socket to show an invite on. */
  isOnline: (userId: string) => Promise<boolean | null>;
  announceRoomChanged: (roomId: string) => Promise<void>;
  notifyUser: typeof notifyUser;
  notifiableAmong: typeof notifiableAmong;
  isHidden: typeof isHidden;
  claimInvitePush: typeof claimInvitePush;
  /** Marks each account's friend and invite lists as changed (`server/store/presence.ts`). */
  bumpSocial: (userIds: readonly string[]) => void;
}

type Refused<C extends string> = { ok: false; code: C };

/** An ack the client branches on and never renders, so it has no server.* key. */
type InviteOutcome = "INVITE_SHOWN" | "INVITE_WAITING";

export type InviteRefusal = "NOT_FRIENDS" | "ROOM_NOT_FOUND" | "NOT_IN_ROOM";

/**
 * What each refusal is called to a player. The same three answers whether the
 * store's own checks refused or the constraint did, so a request losing a race
 * reads exactly as one arriving second.
 */
const ADD_FRIEND_REFUSAL = {
  already_friends: "ALREADY_FRIENDS",
  already_sent: "FRIEND_REQUEST_ALREADY_SENT",
  incoming_pending: "FRIEND_REQUEST_INCOMING_PENDING",
} as const satisfies Record<AddFriendRefusal, string>;

export type FriendRequestRefusal =
  | "USER_NOT_FOUND"
  | "CANNOT_ADD_SELF"
  | (typeof ADD_FRIEND_REFUSAL)[AddFriendRefusal];

export type BlockRefusal = "USER_NOT_FOUND" | "CANNOT_BLOCK_SELF";

export function createFriendships(deps: FriendshipDeps) {
  const notFound = { ok: false, code: "FRIEND_REQUEST_NOT_FOUND" } as const;

  function tellStatus(
    userId: string,
    friendIds: readonly string[],
    status: { online: true } | { online: false; lastSeen: string }
  ) {
    for (const friendId of friendIds) {
      deps.emitToUser(friendId, "friend:status", { userId, ...status });
    }
  }

  /**
   * Whether `viewerId` may not see `otherId` at all. A block either way hides the pair from each
   * other, and is answered as a player not existing, so a blocked player cannot tell.
   */
  function hidden(viewerId: string, otherId: string): Promise<boolean> {
    return deps.friendStore.blockedBetween(viewerId, otherId);
  }

  /** An invite rides the friendship, so ending one frees the seats the other held. */
  async function remove(userId: string, friendUserId: string): Promise<{ ok: true }> {
    const roomIds = await deps.friendStore.removeFriend(userId, friendUserId);
    deps.bumpSocial([userId, friendUserId]);
    for (const roomId of roomIds) await deps.announceRoomChanged(roomId);
    return { ok: true };
  }

  return {
    tellStatus,
    hidden,
    remove,

    /**
     * Who to tell once this account's row changes (a rename) or goes (a deletion, read before
     * the delete). Never rejects: an empty answer only costs those clients their next refetch.
     */
    async shownTo(userId: string): Promise<string[]> {
      return deps.friendStore.counterparts(userId).catch((err: unknown) => {
        logger.warn({ err, userId }, "Could not read who lists this account");
        return [];
      });
    },

    /** Their friend and invite lists show an account that changed. */
    changedFor(userIds: readonly string[]): void {
      deps.bumpSocial(userIds);
    },

    async request(
      fromId: string,
      username: string
    ): Promise<{ ok: true; username: string } | Refused<FriendRequestRefusal>> {
      const friend = await deps.userStore.getUserByUsername(username);
      if (!friend) return { ok: false, code: "USER_NOT_FOUND" };
      if (friend.id === fromId) return { ok: false, code: "CANNOT_ADD_SELF" };
      const [unseen, sender] = await Promise.all([hidden(fromId, friend.id), deps.userStore.getUser(fromId)]);
      if (unseen) return { ok: false, code: "USER_NOT_FOUND" };

      const result = await deps.friendStore.addFriend(fromId, friend.id);
      if (!result.ok) return { ok: false, code: ADD_FRIEND_REFUSAL[result.reason] };
      deps.bumpSocial([fromId, friend.id]);

      // The row travels with the announcement: the recipient's cache holds the
      // request on the frame the banner goes up, rather than seconds later when
      // the fetch the invalidation started comes back.
      deps.emitToUser(friend.id, "friend:request_incoming", {
        from: sender?.username ?? "Qualcuno",
        request: sender && result.request ? friendRequestRow(result.request, sender) : undefined,
      } satisfies FriendRequestIncoming);

      logger.info({ fromUserId: fromId, toUserId: friend.id }, "Friend request sent");
      return { ok: true, username: friend.username };
    },

    async accept(id: string, accepterId: string): Promise<{ ok: true } | typeof notFound> {
      // Scoped to the recipient: the sender must not be able to accept their
      // own request by id (IDOR).
      const result = await deps.friendStore.acceptFriend(id, accepterId);
      if (!result) return notFound;
      const { requesterId } = result;
      deps.bumpSocial([requesterId, accepterId]);
      const [accepter, accepterShown, requesterShown, notifiable] = await Promise.all([
        deps.userStore.getUser(accepterId),
        deps.isShownOnline(accepterId),
        deps.isShownOnline(requesterId),
        deps.notifiableAmong([accepterId]),
      ]);

      deps.emitToUser(requesterId, "friend:request_accepted", {
        by: accepter?.username ?? "Qualcuno",
        friend: accepter ? { ...friendRow(accepter), notifiable: notifiable.has(accepterId) } : undefined,
      } satisfies FriendRequestAccepted);

      if (accepterShown) tellStatus(accepterId, [requesterId], { online: true });
      if (requesterShown) tellStatus(requesterId, [accepterId], { online: true });
      return { ok: true };
    },

    async declineRequest(id: string, recipientId: string): Promise<{ ok: true } | typeof notFound> {
      // Only the recipient can decline (IDOR: any user could destroy any
      // pending request by id).
      const senderId = await deps.friendStore.declineFriendRequest(id, recipientId);
      if (senderId === null) return notFound;
      deps.bumpSocial([senderId, recipientId]);
      return { ok: true };
    },

    async cancelRequest(id: string, senderId: string): Promise<{ ok: true } | typeof notFound> {
      const recipientId = await deps.friendStore.cancelFriendRequest(id, senderId);
      if (recipientId === null) return notFound;
      deps.bumpSocial([senderId, recipientId]);
      return { ok: true };
    },

    /** Declines a game invite, and tells the room whose seat it held. */
    async decline(inviteeId: string, roomCode: string): Promise<{ ok: true }> {
      // Deliberately unguarded: a decline that did not happen must reach the
      // caller as a failure, not as an ok with the invite still standing.
      const declined = await deps.friendStore.declineGameInvite(inviteeId, roomCode);
      if (!declined) return { ok: true };
      deps.bumpSocial([inviteeId, declined.inviterId]);
      await deps.announceRoomChanged(declined.roomId);
      return { ok: true };
    },

    /**
     * Written before the friendship goes, so a request racing the block finds it standing. Ending
     * the friendship also clears pending requests and invites either way, and tells both lists.
     */
    async block(blockerId: string, blockedId: string): Promise<{ ok: true } | Refused<BlockRefusal>> {
      if (blockerId === blockedId) return { ok: false, code: "CANNOT_BLOCK_SELF" };
      if (!(await deps.userStore.getUser(blockedId))) return { ok: false, code: "USER_NOT_FOUND" };
      await deps.friendStore.block(blockerId, blockedId);
      await remove(blockerId, blockedId);
      logger.info({ blockerId, blockedId }, "Player blocked");
      return { ok: true };
    },

    async unblock(blockerId: string, blockedId: string): Promise<{ ok: true }> {
      await deps.friendStore.unblock(blockerId, blockedId);
      return { ok: true };
    },

    async invite(
      fromId: string,
      friendUserId: string,
      roomCode: string
    ): Promise<{ ok: true; code: InviteOutcome } | Refused<InviteRefusal>> {
      // Only accepted friends may invite each other — an invite is otherwise
      // an unauthenticated broadcast primitive that would let any user spam
      // any userId.
      const [areFriends, room] = await Promise.all([
        deps.friendStore.areFriends(fromId, friendUserId),
        deps.roomStore.getRoomByCode(roomCode.toUpperCase()),
      ]);
      if (!areFriends) return { ok: false, code: "NOT_FRIENDS" };
      if (!room || room.status !== "waiting") return { ok: false, code: "ROOM_NOT_FOUND" };

      // The code comes from the client, and the client is not what decides
      // whether the sender is at that table. Without this, naming any waiting
      // room's code would invite a friend into a stranger's room.
      const host = (await deps.roomStore.getRoomPlayers(room.id)).find((p) => p.userId === fromId);
      if (!host) return { ok: false, code: "NOT_IN_ROOM" };

      // Written before it is announced. The emit and the push are both ways
      // of saying "look now"; the row is what makes the invite exist, and it
      // is the only one of the three that survives the friend being away.
      await deps.friendStore.recordGameInvite(room.id, fromId, friendUserId);
      deps.bumpSocial([fromId, friendUserId]);

      // The row is what holds the seat, so the room has to be told the moment
      // it exists — otherwise the seat waiting for this friend reads as an
      // empty one until something else happens to broadcast.
      await deps.announceRoomChanged(room.id);

      // The roster's name, not the handshake's: a rename in between would send the
      // name a stranger may have registered since.
      const { username } = host.user;
      const friendIsHere = confirmedThere(await deps.isOnline(friendUserId));
      // A backgrounded app is connected but not looking: it is told both ways.
      const looking = friendIsHere && !(await deps.isHidden(friendUserId));
      if (friendIsHere) deps.emitToUser(friendUserId, "friend:invite", { from: username, roomCode });
      if (!looking && (await deps.claimInvitePush(friendUserId, room.id))) {
        // Not awaited: the invite must not be held up by a push, and the row
        // above already means a failed push costs nothing.
        void track(deps.notifyUser(friendUserId, {
          title: "Murlan Royale",
          code: "FRIEND_INVITE",
          params: { username },
          data: { roomCode },
        }));
      }
      // Not "delivered or lost" — the invite is written down either way, so
      // what the host learns is whether their friend is looking right now.
      return { ok: true, code: looking ? "INVITE_SHOWN" : "INVITE_WAITING" };
    },
  };
}

export const friendships = createFriendships({
  friendStore,
  userStore,
  roomStore,
  emitToUser,
  isShownOnline,
  isOnline,
  announceRoomChanged: announceRoom,
  notifyUser,
  notifiableAmong,
  isHidden,
  claimInvitePush,
  bumpSocial,
});
