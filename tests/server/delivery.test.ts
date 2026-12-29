// Who a message reaches, and by which path: a recipient on this instance directly, every other
// one in one inbox message per instance, a state at most one outstanding and one queued.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "@prometheus-io/client";
import { stubTransport } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { deliveryOutbox } from "../../server/socket/delivery.ts";
import { APP_QUERY_BOUND_MS } from "../../server/store/pool.ts";
import { activeGames, userRoom } from "../../server/game/gameRoom.ts";
import type { InstanceHandler, InstanceMessage } from "../../server/store/instanceInbox.ts";
import type { OrderedGameState } from "../../shared/protocol.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";

const ROOM = "delivery-room";

afterEach(() => activeGames.delete(ROOM));

type Ack = (err: unknown) => void;

/** Instances on one in-memory bus; presence is `where`, each inbox message is JSON as Redis carries it. */
function cluster() {
  const where = new Map<string, string>();
  const handlers = new Map<string, Map<string, InstanceHandler>>();
  const inboxed: { to: string; message: InstanceMessage }[] = [];
  const located: string[][] = [];

  function instance(name: string, seatsOf: (roomId: string) => Promise<string[]> = async () => []) {
    const rooms = new Map<string, Set<string>>();
    const sockets = new Map<string, unknown>();
    const emitted: { userId: string; event: string; args: unknown[] }[] = [];
    /** Every send to a socket here, `game:state` included, in the order it left. */
    const sent: string[] = [];
    const states = new Map<string, { state: OrderedGameState; ack: Ack }[]>();
    const join = (room: string, id: string) => rooms.set(room, new Set([...(rooms.get(room) ?? []), id]));
    const io = stubTransport({
      sockets: { adapter: { rooms }, sockets },
      local: {
        to: (targets: string[]) => ({
          emit: (event: string, ...args: unknown[]) => {
            for (const target of targets) {
              for (const id of rooms.get(target) ?? []) {
                emitted.push({ userId: (sockets.get(id) as { data: { userId: string } }).data.userId, event, args });
                sent.push(event);
              }
            }
          },
        }),
      },
    });
    handlers.set(name, new Map());
    const out = deliveryOutbox(io, {
      self: name,
      locate: async (userIds) => {
        located.push([...userIds]);
        return new Map(userIds.flatMap((u) => (where.has(u) ? [[u, where.get(u)!] as const] : [])));
      },
      send: async (to, message) => {
        inboxed.push({ to, message });
        const copy = JSON.parse(JSON.stringify(message)) as InstanceMessage;
        queueMicrotask(() => void handlers.get(to)?.get(copy.kind)?.(copy));
      },
      on: (kind, handler) => handlers.get(name)!.set(kind, handler),
      seatsOf,
    });
    return {
      out,
      emitted,
      sent,
      connect(userId: string, id = `${name}:${userId}`) {
        sockets.set(id, {
          id,
          connected: true,
          data: { userId },
          timeout: () => ({
            emit: (_event: string, state: OrderedGameState, ack: Ack) => {
              sent.push("game:state");
              states.set(userId, [...(states.get(userId) ?? []), { state, ack }]);
            },
          }),
        });
        join(userRoom(userId), id);
        where.set(userId, name);
        return id;
      },
      joinRoom: (room: string, userId: string) => join(room, `${name}:${userId}`),
      /** The socket leaves this instance, as a closed connection does. */
      drop(id: string) {
        (sockets.get(id) as { connected: boolean }).connected = false;
        sockets.delete(id);
        for (const members of rooms.values()) members.delete(id);
      },
      /** What `userId`'s socket here was sent, in order, with each one's ack. */
      states: (userId: string) => states.get(userId) ?? [],
    };
  }
  return { instance, inboxed, located, where };
}

type Instance = ReturnType<ReturnType<typeof cluster>["instance"]>;

/** The one instance, with a socket of Ana's on it. */
function anaConnected(seatsOf?: (roomId: string) => Promise<string[]>) {
  const a = cluster().instance("a", seatsOf);
  a.connect("ana");
  return a;
}

const seqs = (a: Instance) => a.states("ana").map((s) => s.state.seq);

const ticks = () => new Promise((resolve) => setImmediate(resolve));

function stateOf(seq: number, label = "", epoch = 1): OrderedGameState {
  return { roomId: ROOM, epoch, seq, label } as unknown as OrderedGameState;
}

const missed = async () => ((await register.getSingleMetric("state_acks_missed_total")?.get())?.values[0]?.value ?? 0);

test("50 states to one slow socket leave one outstanding and one queued, and the last wins", async () => {
  const a = anaConnected();
  for (let seq = 1; seq <= 50; seq++) a.out.state("ana", () => stateOf(seq));

  assert.deepEqual(seqs(a), [1], "more than one state went out before the first was answered");
  a.states("ana")[0].ack(null);
  assert.deepEqual(seqs(a), [1, 50], "the queued state was not the newest");
  a.states("ana")[1].ack(null);
  await ticks();
  assert.equal(a.states("ana").length, 2, "a state was sent after the queue emptied");
});

test("a state forwarded to an instance whose clock runs ahead of the owner's is told the owner's time left, less only its wait there", async (t) => {
  const clock = fakeClock();
  t.after(installClock(clock));
  const { instance } = cluster();
  const a = instance("a");
  const b = instance("b");
  b.connect("ana");
  const ownersNow = clock.now() - 600;
  const timed = (seq: number) =>
    ({ ...stateOf(seq), turnDeadlineMs: ownersNow + 30_000, turnRemainingMs: 30_000 }) as OrderedGameState;
  a.out.state("ana", () => timed(1));
  a.out.state("ana", () => timed(2));
  await ticks();
  assert.deepEqual(b.states("ana").map((s) => s.state.seq), [1], "the forwarded state never reached ana's instance");
  assert.equal(b.states("ana")[0]!.state.turnRemainingMs, 30_000, "the two hosts' clocks were compared");

  clock.advance(2_250);
  b.states("ana")[0]!.ack(null);
  assert.equal(b.states("ana")[1]!.state.turnRemainingMs, 27_750);
});

test("a state queued behind an unanswered one is told the turn's time left when it leaves, not when it was built", async (t) => {
  const clock = fakeClock();
  t.after(installClock(clock));
  const a = anaConnected();
  const turnDeadlineMs = clock.now() + 30_000;
  const timed = (seq: number) =>
    ({ ...stateOf(seq), turnDeadlineMs, turnRemainingMs: 30_000 }) as OrderedGameState;
  a.out.state("ana", () => timed(1));
  a.out.state("ana", () => timed(2));
  assert.deepEqual(seqs(a), [1], "the second state did not wait for the first's ack");

  clock.advance(2_250);
  a.states("ana")[0].ack(null);
  const sent = a.states("ana")[1]!.state;
  assert.equal(sent.seq, 2);
  assert.equal(sent.turnRemainingMs, 27_750);
  assert.equal(sent.turnDeadlineMs, turnDeadlineMs);
});

test("an old owner's late state never displaces a new owner's in the queue", async () => {
  const a = anaConnected();
  a.out.state("ana", () => stateOf(40, "", 1));
  a.out.state("ana", () => stateOf(1, "", 2));
  a.out.state("ana", () => stateOf(41, "", 1));
  a.states("ana")[0].ack(null);
  assert.deepEqual(a.states("ana").map((s) => [s.state.epoch, s.state.seq]), [[1, 40], [2, 1]]);
});

test("a reconnected socket is sent the table at once, not after the old socket's unanswered state", async () => {
  const { instance } = cluster();
  const a = instance("a");
  const old = a.connect("ana", "old");
  a.out.state("ana", () => stateOf(1));
  a.drop(old);
  a.connect("ana", "new");
  a.out.state("ana", () => stateOf(2));
  assert.deepEqual(seqs(a), [1, 2]);
});

const asked = { asked: true };

test("a state the client asked for leaves at once, over one nobody has acknowledged and whatever waits behind it", () => {
  const a = anaConnected();
  a.out.state("ana", () => stateOf(1));
  a.out.state("ana", () => stateOf(2));
  a.out.state("ana", () => stateOf(3), asked);
  assert.deepEqual(seqs(a), [1, 3]);
});

test("a client still acknowledging when it asks again gets every newest state, in order", () => {
  const a = anaConnected();
  a.out.state("ana", () => stateOf(1));
  a.out.state("ana", () => stateOf(2), asked);
  a.out.state("ana", () => stateOf(3));
  assert.deepEqual(seqs(a), [1, 2], "a state after the asked one did not wait for its ack");
  a.states("ana")[0]!.ack(null);
  assert.deepEqual(seqs(a), [1, 2], "the replaced send's late ack released the queue");
  a.out.state("ana", () => stateOf(4));
  assert.deepEqual(seqs(a), [1, 2], "the replaced send's late ack freed the slot");
  a.states("ana")[1]!.ack(null);
  assert.deepEqual(seqs(a), [1, 2, 4], "the state behind the asked one was lost");
});

test("the replaced send timing out re-derives nothing; the asked one timing out still does", () => {
  const a = anaConnected();
  const renders: string[] = [];
  const render = (name: string, seq: number) => (retrying: boolean) => {
    renders.push(`${name}${retrying ? " again" : ""}`);
    return stateOf(retrying ? seq + 10 : seq);
  };
  a.out.state("ana", render("first", 1));
  a.out.state("ana", render("asked", 2), asked);
  assert.equal(a.states("ana").length, 2, "the asked state waited");
  a.states("ana")[0]!.ack(new Error("operation has timed out"));
  assert.deepEqual(renders, ["first", "asked"]);
  a.states("ana")[1]!.ack(new Error("operation has timed out"));
  assert.deepEqual(renders, ["first", "asked", "asked again"]);
  assert.deepEqual(seqs(a), [1, 2, 12]);
});

test("an old owner's answer to an ask never goes over a new owner's state, which leaves in its place", () => {
  const a = anaConnected();
  a.out.state("ana", () => stateOf(40, "", 1));
  a.out.state("ana", () => stateOf(1, "", 2));
  a.out.state("ana", () => stateOf(41, "", 1), asked);
  assert.deepEqual(a.states("ana").map((s) => [s.state.epoch, s.state.seq]), [[1, 40], [2, 1]]);
});

test("a state asked for through another instance leaves at once there too", async () => {
  const { instance } = cluster();
  const owner = instance("owner");
  const holder = instance("holder");
  holder.connect("besi");
  owner.out.state("besi", () => stateOf(1));
  await ticks();
  owner.out.state("besi", () => stateOf(2), asked);
  await ticks();
  assert.deepEqual(holder.states("besi").map((s) => s.state.seq), [1, 2]);
});

test("a local state that goes unacknowledged is re-derived once, and counted", async () => {
  const a = anaConnected();
  const renders: boolean[] = [];
  const before = await missed();
  a.out.state("ana", (retrying) => {
    renders.push(retrying);
    return stateOf(renders.length);
  });
  a.states("ana")[0].ack(new Error("operation has timed out"));
  a.states("ana")[1].ack(new Error("operation has timed out"));

  assert.deepEqual(renders, [false, true]);
  assert.equal(a.states("ana").length, 2, "the retry was retried");
  assert.equal((await missed()) - before, 2);
});

test("one publish reaching both instances puts one message in the other's inbox and none in this one's", async () => {
  const { instance, inboxed } = cluster();
  const a = instance("a");
  const b = instance("b");
  a.connect("ana");
  a.connect("cara");
  b.connect("besi");
  b.connect("dani");
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: { 0: "ana", 1: "besi", 2: "cara", 3: "dani" } }));

  a.out.room(ROOM).emit("game:reaction", { emoji: "x", fromSeat: 0, userId: "ana", username: "Ana" });
  for (const user of ["ana", "besi", "cara", "dani"]) a.out.state(user, () => stateOf(1, user));
  await ticks();

  assert.deepEqual(inboxed.map((m) => m.to), ["b"], "the other instance did not get exactly one message");
  assert.deepEqual(
    a.emitted.map((e) => e.userId).sort(),
    ["ana", "cara"],
    "a recipient here was not reached directly"
  );
  assert.deepEqual(b.emitted.map((e) => e.userId).sort(), ["besi", "dani"]);
  assert.deepEqual(b.states("besi").map((s) => (s.state as unknown as { label: string }).label), ["besi"], "a payload went to the wrong recipient");
  assert.deepEqual(b.states("dani").map((s) => (s.state as unknown as { label: string }).label), ["dani"]);
});

test("an account with no presence entry costs no message at all", async () => {
  const { instance, inboxed } = cluster();
  const a = instance("a");
  a.out.user("offline").emit("friend:status", { userId: "ana", online: true });
  await ticks();
  assert.deepEqual(inboxed, []);
});

test("nobody on this instance means no presence read either", async () => {
  const { instance, located } = cluster();
  const a = instance("a");
  a.connect("ana");
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: { 0: "ana" } }));
  a.out.room(ROOM).emit("game:reaction", { emoji: "x", fromSeat: 0, userId: "ana", username: "Ana" });
  a.out.state("ana", () => stateOf(1));
  await ticks();
  assert.deepEqual(located, []);
});

test("a state the other instance could not get acknowledged is re-derived by the owner, not re-sent", async () => {
  const { instance, inboxed } = cluster();
  const owner = instance("owner");
  const holder = instance("holder");
  holder.connect("besi");
  let live = "dealt";
  owner.out.state("besi", (retrying) => stateOf(retrying ? 2 : 1, retrying ? live : "dealt"));
  await ticks();
  live = "played";
  holder.states("besi")[0].ack(new Error("operation has timed out"));
  await ticks();
  await ticks();

  assert.deepEqual(
    holder.states("besi").map((s) => (s.state as unknown as { label: string }).label),
    ["dealt", "played"],
    "the owner did not answer the nack with the live table"
  );
  assert.deepEqual(inboxed.map((m) => [m.to, m.message.kind]), [["holder", "deliver"], ["owner", "state-nack"], ["holder", "deliver"]]);

  holder.states("besi")[1].ack(new Error("operation has timed out"));
  await ticks();
  await ticks();
  assert.equal(inboxed.length, 3, "a missed retry was nacked again");
});

test("a lobby's emits read its seats and leave in the order they were made", async () => {
  const { promise: slow, resolve: release } = Promise.withResolvers<string[]>();
  const reads = [slow, Promise.resolve(["ana"])];
  const a = anaConnected(() => reads.shift()!);

  a.out.room(ROOM).emit("room:state", { first: true } as never);
  a.out.room(ROOM).emit("room:state", { first: false } as never);
  await ticks();
  assert.equal(a.emitted.length, 0, "a later emit overtook one still reading its seats");
  release(["ana"]);
  await ticks();
  assert.deepEqual(a.emitted.map((e) => (e.args[0] as { first: boolean }).first), [true, false]);
});

test("a state re-derived after a missed ack waits behind the room emits still reading their seats", async () => {
  const { promise: slow, resolve: release } = Promise.withResolvers<string[]>();
  const a = anaConnected(() => slow);
  let renders = 0;
  a.out.state("ana", () => stateOf(++renders));
  a.out.room(ROOM).emit("room:state", { status: "in_progress" } as never);

  a.states("ana")[0]!.ack(new Error("operation has timed out"));
  await ticks();
  assert.equal(renders, 2, "the missed state was never re-derived");
  assert.deepEqual(a.sent, ["game:state"], "the retry overtook a room emit made before it");
  release(["ana"]);
  await ticks();
  await ticks();
  assert.deepEqual(a.sent, ["game:state", "room:state", "game:state"]);
});

test("a table's first state waits behind the room emits still reading their seats", async () => {
  const { promise: slow, resolve: release } = Promise.withResolvers<string[]>();
  const a = anaConnected(() => slow);

  a.out.room(ROOM).emit("room:state", { status: "waiting" } as never);
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: { 0: "ana" } }));
  a.out.room(ROOM).emit("room:state", { status: "in_progress" } as never);
  a.out.state("ana", () => stateOf(1));
  await ticks();
  assert.deepEqual(a.sent, [], "the deal overtook the room's own emits");
  release(["ana"]);
  await ticks();
  assert.deepEqual(a.sent, ["room:state", "room:state", "game:state"]);
});

test("a stalled seats read holds the deal's state back only until the app pool would have given up", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = anaConnected(() => new Promise<string[]>(() => {}));
  a.joinRoom(ROOM, "ana");

  a.out.room(ROOM).emit("room:state", { status: "waiting" } as never);
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: { 0: "ana" } }));
  a.out.state("ana", () => stateOf(1));
  t.mock.timers.tick(APP_QUERY_BOUND_MS - 1);
  await ticks();
  assert.deepEqual(a.sent, [], "the deal left before the seats read was given up on");
  t.mock.timers.tick(1);
  await ticks();
  assert.deepEqual(a.sent, ["room:state", "game:state"], "a stalled seats read held the table's state back for good");
});

test("a member of the room on this instance is reached even when the seats cannot be read", async () => {
  const a = anaConnected(() => Promise.reject(new Error("pool exhausted")));
  a.joinRoom(ROOM, "ana");
  a.out.room(ROOM).emit("room:state", {} as never);
  await ticks();
  assert.deepEqual(a.emitted.map((e) => e.userId), ["ana"]);
});

test("a newer peer's unknown item kind and fields are skipped, and the rest of its batch arrives", () => {
  let receive: InstanceHandler | undefined;
  const rooms = new Map([[userRoom("ana"), new Set(["s1"])]]);
  const events: string[] = [];
  const socket = { id: "s1", connected: true, data: { userId: "ana" } };
  const io = stubTransport({
    sockets: { adapter: { rooms }, sockets: new Map([["s1", socket]]) },
    local: { to: () => ({ emit: (event: string) => void events.push(event) }) },
  });
  deliveryOutbox(io, { on: (kind, handler) => void (kind === "deliver" && (receive = handler)) });
  void receive!({
    kind: "deliver",
    from: "newer",
    added: 1,
    items: [{ t: "later", u: "ana" }, { t: "emit", u: ["ana"], e: "room:state", a: [{}], added: 1 }],
  });
  assert.deepEqual(events, ["room:state"]);
});
