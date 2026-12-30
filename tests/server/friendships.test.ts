// Each friendship action against a fake store and a fake emitter: what it
// answers, and who hears about it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFriendships, type FriendshipDeps } from "../../server/socket/friendships.ts";

type Sent = [to: string, event: string, data: unknown];

const alice = { id: "alice", username: "Alice" };
const bob = { id: "bob", username: "Bob" };
const users = new Map([alice, bob].map((u) => [u.id, u]));

function harness(over: { online?: string[]; shown?: string[]; unconfirmed?: string[]; hidden?: string[]; store?: Partial<FriendshipDeps["friendStore"]> } = {}) {
  const claimed = new Set<string>();
  const sent: Sent[] = [];
  const announced: string[] = [];
  const pushed: [string, unknown][] = [];
  const bumped: string[][] = [];
  const online = new Set(over.online ?? []);
  const shown = new Set([...online, ...(over.shown ?? [])]);
  const deps: FriendshipDeps = {
    friendStore: {
      addFriend: async () => ({ ok: true, request: { id: "req1", userId: "alice", friendUserId: "bob", status: "pending", createdAt: new Date(0) } as never }),
      acceptFriend: async (id, by) => (id === "req1" && by === "bob" ? { requesterId: "alice" } : null),
      declineFriendRequest: async (id) => (id === "req1" ? "sender" : null),
      cancelFriendRequest: async (id) => (id === "req1" ? "recipient" : null),
      declineGameInvite: async () => ({ roomId: "room1", inviterId: "inviter" }),
      removeFriend: async () => ["room1", "room2"],
      areFriends: async () => true,
      recordGameInvite: async () => undefined,
      counterparts: async () => ["carol", "dan"],
      block: async () => undefined,
      unblock: async () => undefined,
      blockedBetween: async () => false,
      ...over.store,
    },
    userStore: {
      getUser: async (id) => (users.get(id) as never) ?? undefined,
      getUserByUsername: async (name) => ([...users.values()].find((u) => u.username === name) as never) ?? undefined,
    },
    roomStore: {
      getRoomByCode: async (code) => (code === "ABCDEF" ? { id: "room1", status: "waiting" } : undefined) as never,
      getRoomPlayers: async () => [{ userId: "alice", user: alice }] as never,
    },
    emitToUser: ((to: string, event: string, data: unknown) => sent.push([to, event, data])) as FriendshipDeps["emitToUser"],
    isShownOnline: async (id) => shown.has(id),
    isOnline: async (id) => (over.unconfirmed?.includes(id) ? null : online.has(id)),
    announceRoomChanged: async (roomId) => void announced.push(roomId),
    notifyUser: (async (id: string, push: unknown) => void pushed.push([id, push])) as FriendshipDeps["notifyUser"],
    bumpSocial: (ids) => void bumped.push([...ids].sort()),
    notifiableAmong: async () => new Set(["bob"]),
    isHidden: async (id) => over.hidden?.includes(id) ?? false,
    claimInvitePush: async (id, roomId) => {
      const key = `${id} ${roomId}`;
      return claimed.has(key) ? false : (claimed.add(key), true);
    },
  };
  return { friendships: createFriendships(deps), sent, announced, pushed, bumped };
}

test("request tells the recipient, with the row", async () => {
  const { friendships, sent } = harness();
  assert.deepEqual(await friendships.request("alice", "Bob"), { ok: true, username: "Bob" });
  assert.equal(sent.length, 1);
  const [to, event, data] = sent[0]!;
  assert.equal(to, "bob");
  assert.equal(event, "friend:request_incoming");
  assert.equal((data as { from: string }).from, "Alice");
  assert.ok((data as { request?: unknown }).request, "the row travels with the announcement");
});

test("request refuses an unknown name, oneself, and what the store refuses — telling nobody", async () => {
  const { friendships, sent } = harness();
  assert.deepEqual(await friendships.request("alice", "Nobody"), { ok: false, code: "USER_NOT_FOUND" });
  assert.deepEqual(await friendships.request("alice", "Alice"), { ok: false, code: "CANNOT_ADD_SELF" });
  const refused = harness({ store: { addFriend: async () => ({ ok: false, reason: "already_sent" }) } });
  assert.deepEqual(await refused.friendships.request("alice", "Bob"), { ok: false, code: "FRIEND_REQUEST_ALREADY_SENT" });
  assert.deepEqual([...sent, ...refused.sent], []);
});

test("accept tells the requester, and each side whether the other is online", async () => {
  const { friendships, sent } = harness({ online: ["alice", "bob"] });
  assert.deepEqual(await friendships.accept("req1", "bob"), { ok: true });
  assert.deepEqual(
    sent.map(([to, event]) => `${to} ${event}`),
    ["alice friend:request_accepted", "alice friend:status", "bob friend:status"]
  );
  assert.deepEqual(sent[1]![2], { userId: "bob", online: true });
  assert.deepEqual(sent[2]![2], { userId: "alice", online: true });
  assert.equal((sent[0]![2] as { friend: { notifiable?: boolean } }).friend.notifiable, true, "the pushed row is the fetched one");
});

test("accept sends no status for a side that is offline", async () => {
  const { friendships, sent } = harness({ online: ["bob"] });
  await friendships.accept("req1", "bob");
  assert.deepEqual(sent.map(([to, event]) => `${to} ${event}`), ["alice friend:request_accepted", "alice friend:status"]);
});

test("accept by anyone but the recipient is not found, and tells nobody", async () => {
  const { friendships, sent } = harness({ online: ["alice", "bob"] });
  assert.deepEqual(await friendships.accept("req1", "alice"), { ok: false, code: "FRIEND_REQUEST_NOT_FOUND" });
  assert.deepEqual(sent, []);
});

test("declining or cancelling a request answers not-found when the store did nothing", async () => {
  const { friendships, sent } = harness();
  assert.deepEqual(await friendships.declineRequest("req1", "bob"), { ok: true });
  assert.deepEqual(await friendships.declineRequest("nope", "bob"), { ok: false, code: "FRIEND_REQUEST_NOT_FOUND" });
  assert.deepEqual(await friendships.cancelRequest("req1", "alice"), { ok: true });
  assert.deepEqual(await friendships.cancelRequest("nope", "alice"), { ok: false, code: "FRIEND_REQUEST_NOT_FOUND" });
  assert.deepEqual(sent, []);
});

test("decline of a game invite tells its room; with no invite, no room", async () => {
  const { friendships, announced } = harness();
  assert.deepEqual(await friendships.decline("bob", "ABCDEF"), { ok: true });
  assert.deepEqual(announced, ["room1"]);
  const none = harness({ store: { declineGameInvite: async () => null } });
  await none.friendships.decline("bob", "ABCDEF");
  assert.deepEqual(none.announced, []);
});

test("decline of a game invite surfaces a store failure", async () => {
  const { friendships } = harness({ store: { declineGameInvite: async () => { throw new Error("db down"); } } });
  await assert.rejects(friendships.decline("bob", "ABCDEF"), /db down/);
});

test("remove tells every room whose seat the friendship held", async () => {
  const { friendships, announced } = harness();
  assert.deepEqual(await friendships.remove("alice", "bob"), { ok: true });
  assert.deepEqual(announced, ["room1", "room2"]);
});

test("invite to an online friend shows it to them and tells the room", async () => {
  const { friendships, sent, announced, pushed } = harness({ online: ["bob"] });
  assert.deepEqual(await friendships.invite("alice", "bob", "ABCDEF"), { ok: true, code: "INVITE_SHOWN" });
  assert.deepEqual(announced, ["room1"]);
  assert.deepEqual(sent, [["bob", "friend:invite", { from: "Alice", roomCode: "ABCDEF" }]]);
  assert.deepEqual(pushed, []);
});

test("invite to an offline friend is written down and pushed", async () => {
  const recorded: string[] = [];
  const { friendships, sent, pushed } = harness({
    store: { recordGameInvite: async (roomId, from, to) => void recorded.push(`${roomId} ${from} ${to}`) },
  });
  assert.deepEqual(await friendships.invite("alice", "bob", "abcdef"), { ok: true, code: "INVITE_WAITING" });
  assert.deepEqual(recorded, ["room1 alice bob"]);
  assert.deepEqual(sent, []);
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0]![0], "bob");
});

for (const [where, unconfirmed] of [
  ["on a peer not confirmed up, which may have been killed", ["bob"]],
  ["still shown online while their instance leaves", []],
] as const) {
  test(`invite to a friend ${where}, is pushed, not shown`, async () => {
    const { friendships, sent, pushed } = harness({ shown: ["bob"], unconfirmed: [...unconfirmed] });
    assert.deepEqual(await friendships.invite("alice", "bob", "ABCDEF"), { ok: true, code: "INVITE_WAITING" });
    assert.deepEqual(sent, []);
    assert.equal(pushed.length, 1);
  });
}

test("invite to a friend whose app is in the background is emitted and pushed too", async () => {
  const { friendships, sent, pushed } = harness({ online: ["bob"], hidden: ["bob"] });
  assert.deepEqual(await friendships.invite("alice", "bob", "ABCDEF"), { ok: true, code: "INVITE_WAITING" });
  assert.equal(sent.length, 1);
  assert.equal(pushed.length, 1);
});

test("a second invite of the same friend to the same room pushes nothing more", async () => {
  const { friendships, pushed } = harness();
  await friendships.invite("alice", "bob", "ABCDEF");
  assert.deepEqual(await friendships.invite("alice", "bob", "ABCDEF"), { ok: true, code: "INVITE_WAITING" });
  assert.equal(pushed.length, 1);
});

test("invite refuses a stranger, a closed room, and a room the sender is not in — before writing anything", async () => {
  const recorded: string[] = [];
  const store = { recordGameInvite: async () => void recorded.push("x") };
  const strangers = harness({ store: { ...store, areFriends: async () => false } });
  assert.deepEqual(await strangers.friendships.invite("alice", "bob", "ABCDEF"), { ok: false, code: "NOT_FRIENDS" });
  const { friendships, sent, announced } = harness({ store });
  assert.deepEqual(await friendships.invite("alice", "bob", "ZZZZZZ"), { ok: false, code: "ROOM_NOT_FOUND" });
  assert.deepEqual(await friendships.invite("bob", "alice", "ABCDEF"), { ok: false, code: "NOT_IN_ROOM" });
  assert.deepEqual([recorded, sent, announced], [[], [], []]);
});

test("a status change reaches each friend named", async () => {
  const { friendships, sent } = harness();
  friendships.tellStatus("alice", ["bob", "carol"], { online: false, lastSeen: "t" });
  assert.deepEqual(sent, [
    ["bob", "friend:status", { userId: "alice", online: false, lastSeen: "t" }],
    ["carol", "friend:status", { userId: "alice", online: false, lastSeen: "t" }],
  ]);
});

test("every friend and invite change marks both accounts' lists as changed, and a refusal marks nothing", async () => {
  const cases: [string, (f: ReturnType<typeof harness>["friendships"]) => Promise<unknown>, string[]][] = [
    ["request", (f) => f.request("alice", "Bob"), ["alice", "bob"]],
    ["accept", (f) => f.accept("req1", "bob"), ["alice", "bob"]],
    ["decline", (f) => f.declineRequest("req1", "bob"), ["bob", "sender"]],
    ["cancel", (f) => f.cancelRequest("req1", "alice"), ["alice", "recipient"]],
    ["remove", (f) => f.remove("alice", "bob"), ["alice", "bob"]],
    ["invite", (f) => f.invite("alice", "bob", "ABCDEF"), ["alice", "bob"]],
    ["decline an invite", (f) => f.decline("bob", "ABCDEF"), ["bob", "inviter"]],
  ];
  for (const [name, act, both] of cases) {
    const { friendships, bumped } = harness();
    await act(friendships);
    assert.deepEqual(bumped, [both], name);
  }
  const refused: [string, (f: ReturnType<typeof harness>["friendships"]) => Promise<unknown>][] = [
    ["accept", (f) => f.accept("nope", "bob")],
    ["decline", (f) => f.declineRequest("nope", "bob")],
    ["cancel", (f) => f.cancelRequest("nope", "alice")],
    ["request to self", (f) => f.request("alice", "Alice")],
  ];
  for (const [name, act] of refused) {
    const { friendships, bumped } = harness();
    await act(friendships);
    assert.deepEqual(bumped, [], name);
  }
  const none = harness({ store: { declineGameInvite: async () => null } });
  await none.friendships.decline("bob", "ABCDEF");
  assert.deepEqual(none.bumped, [], "a decline with nothing to decline");
});

test("a renamed or deleted account's counterparts are who is told", async () => {
  const { friendships, bumped } = harness();
  friendships.changedFor(await friendships.shownTo("alice"));
  assert.deepEqual(bumped, [["carol", "dan"]]);
  const failing = harness({ store: { counterparts: async () => { throw new Error("db down"); } } });
  assert.deepEqual(await failing.friendships.shownTo("alice"), []);
});

/** A store where `blocker` has blocked `blocked`, recording what is written in order. */
function blockingHarness(blocker: string, blocked: string) {
  const writes: string[] = [];
  const h = harness({
    store: {
      blockedBetween: async (a, b) => (a === blocker && b === blocked) || (a === blocked && b === blocker),
      block: async (a, b) => void writes.push(`block ${a} ${b}`),
      removeFriend: async (a, b) => (writes.push(`remove ${a} ${b}`), ["room1"]),
      addFriend: async () => (writes.push("addFriend"), { ok: true, request: undefined }),
    },
  });
  return { ...h, writes };
}

test("a block either way answers a friend request as an unknown player, and writes nothing", async () => {
  for (const [blocker, blocked] of [["alice", "bob"], ["bob", "alice"]] as const) {
    const { friendships, sent, writes, bumped } = blockingHarness(blocker, blocked);
    assert.deepEqual(await friendships.request("alice", "Bob"), { ok: false, code: "USER_NOT_FOUND" });
    assert.deepEqual([writes, sent, bumped], [[], [], []], `${blocker} blocked ${blocked}`);
    assert.equal(await friendships.hidden("alice", "bob"), true);
    assert.equal(await friendships.hidden("bob", "alice"), true);
  }
  const { friendships } = harness();
  assert.equal(await friendships.hidden("alice", "bob"), false, "no block, nothing hidden");
});

test("block is written before the friendship goes, which frees its invites' rooms and tells both lists", async () => {
  const { friendships, writes, announced, bumped } = blockingHarness("alice", "bob");
  assert.deepEqual(await friendships.block("alice", "bob"), { ok: true });
  assert.deepEqual(writes, ["block alice bob", "remove alice bob"]);
  assert.deepEqual(announced, ["room1"]);
  assert.deepEqual(bumped, [["alice", "bob"]]);
});

test("block refuses oneself and an account that does not exist, writing nothing", async () => {
  const { friendships, writes } = blockingHarness("alice", "bob");
  assert.deepEqual(await friendships.block("alice", "alice"), { ok: false, code: "CANNOT_BLOCK_SELF" });
  assert.deepEqual(await friendships.block("alice", "ghost"), { ok: false, code: "USER_NOT_FOUND" });
  assert.deepEqual(writes, []);
});
