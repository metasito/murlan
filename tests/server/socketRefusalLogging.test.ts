// tests/server/socketRefusalLogging.test.ts — every way `onEvent` turns an intent away
// has to leave a line in the server log.
//
// #603 is the shape this pins: a soak run counted seven refusals reaching its
// clients and the server log for the same run held nothing at all, so "the
// server refused it" and "the server never heard it" were the same silence and
// the cause had to be reached by elimination. The refusal the run had hit —
// `RATE_LIMITED` — was the one branch in the wrapper that emitted and returned
// without logging, and a handler that answers `ok: false` on its own still logs
// nothing unless it remembers to.
//
// The assertions are on the wrapper rather than on any one event, because the
// silence belongs to the boundary: an event added tomorrow with a limit on it
// inherits whichever answer this file pins.
import { test, describe, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { GameRejoinSchema as Payload, GamePassSchema, RoomJoinSchema } from "../../shared/socketSchemas.ts";
import { payload } from "../../server/shared/payload.ts";
import { onEvent, __resetRateLimits } from "../../server/socket/socketSafety.ts";
import { logger } from "../../server/shared/logger.ts";
import { OK, refuse } from "../../server/shared/refusal.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { idFor } from "../helpers/idFor.ts";

const ROOM = idFor("room");
const LIMIT = { limit: 100, windowMs: 10_000 };

interface Recorded {
  level: string;
  fields: Record<string, unknown>;
  message: string;
}

/** The socket surface `onEvent` touches, plus a record of what it emitted. */
function fakeSocket(userId = "u1") {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const emitted: { event: string; payload: any }[] = [];
  return {
    data: { userId },
    on(event: string, cb: (...args: unknown[]) => void) {
      handlers.set(event, cb);
    },
    emit(event: string, payload: unknown) {
      emitted.push({ event, payload });
    },
    /** Delivers a packet the way socket.io would, and waits for the handler. */
    async send(event: string, payload?: unknown) {
      return (await this.sendAll(event, payload))[0];
    },
    /** Every acknowledgement the wrapper gave the packet. */
    async sendAll(event: string, payload?: unknown) {
      const replies: any[] = [];
      handlers.get(event)!(payload, (reply: unknown) => replies.push(reply));
      // The wrapper runs its body in a detached async IIFE, so the answer is
      // never ready in the same tick the packet arrives in.
      await new Promise((r) => setImmediate(r));
      return replies;
    },
    emitted,
  };
}


describe("onEvent leaves every refusal in the log", () => {
  let lines: Recorded[];

  beforeEach(() => {
    __resetRateLimits();
    lines = [];
    for (const level of ["warn", "error", "info"] as const) {
      mock.method(logger, level, (fields: any, message?: string) => {
        lines.push({
          level,
          fields: typeof fields === "object" && fields !== null ? fields : {},
          message: typeof fields === "string" ? fields : (message ?? ""),
        });
      });
    }
  });

  afterEach(() => mock.restoreAll());

  test("a rate-limited packet is named in the log", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => OK, {
      limit: 1,
      windowMs: 60_000,
    });

    assert.deepEqual(await socket.send("game:rejoin", { roomId: ROOM }), { ok: true });
    assert.deepEqual(await socket.send("game:rejoin", { roomId: ROOM }), {
      ok: false,
      code: "RATE_LIMITED",
    });

    const refusal = lines.find((l) => l.fields.code === "RATE_LIMITED");
    assert.ok(refusal, "a rate-limited packet reached the log as nothing at all");
    assert.equal(refusal.fields.event, "game:rejoin");
    assert.equal(refusal.fields.userId, "u1");
  });

  test("a flood is recorded once, not once per packet", async () => {
    // The limiter exists to make excess cheap. A line per rejected packet
    // would hand whoever is flooding a disk-filling primitive for free.
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => OK, {
      limit: 1,
      windowMs: 60_000,
    });

    for (let i = 0; i < 200; i++) await socket.send("game:rejoin", { roomId: ROOM });

    assert.equal(
      lines.filter((l) => l.fields.code === "RATE_LIMITED").length,
      1,
      "199 rejected packets in one window wrote more than one line"
    );
    assert.equal(socket.emitted.filter((e) => e.event === "game:error").length, 199);
  });

  test("the next window is recorded again — a throttle is not a mute", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => OK, {
      limit: 1,
      windowMs: 200,
    });

    await socket.send("game:rejoin", { roomId: ROOM });
    await socket.send("game:rejoin", { roomId: ROOM });
    clock.advance(200);
    await socket.send("game:rejoin", { roomId: ROOM });
    await socket.send("game:rejoin", { roomId: ROOM });

    assert.equal(lines.filter((l) => l.fields.code === "RATE_LIMITED").length, 2);
  });

  test("a refusal the handler itself returns is named in the log", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => ({
      ok: false,
      code: "NOT_AT_A_TABLE",
    }), LIMIT);

    assert.deepEqual(await socket.send("game:rejoin", { roomId: ROOM }), {
      ok: false,
      code: "NOT_AT_A_TABLE",
    });

    const refusal = lines.find((l) => l.fields.code === "NOT_AT_A_TABLE");
    assert.ok(refusal, "a handler's own refusal reached the log as nothing at all");
    assert.equal(refusal.fields.event, "game:rejoin");
  });

  test("a returned refusal is logged once, told once on its channel, and acked without its notice", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "room:join", RoomJoinSchema, async () => refuse("ROOM_FULL"), LIMIT);

    const reply = await socket.send("room:join", { code: "ABCDEF" });
    assert.deepEqual(reply, { ok: false, code: "ROOM_FULL" });
    assert.ok(!("notice" in reply), "the ack's shape on the wire is IntentReply");
    assert.equal(lines.filter((l) => l.fields.code === "ROOM_FULL").length, 1);
    assert.deepEqual(socket.emitted, [{ event: "room:error", payload: payload("ROOM_FULL") }]);
  });

  test("a refusal sink that throws still leaves the intent answered, once, and logged", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "room:join", RoomJoinSchema, async () => refuse("ROOM_FULL"), {
      ...LIMIT,
      refuse: () => {
        throw new Error("sink down");
      },
    });

    assert.deepEqual(await socket.sendAll("room:join", { code: "ABCDEF" }), [{ ok: false, code: "ROOM_FULL" }]);
    assert.ok(lines.some((l) => l.level === "error" && l.fields.code === "ROOM_FULL"));
  });

  test("a silent refusal is acked and logged, and tells the socket nothing", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:pass", GamePassSchema, async () => ({ ok: false, code: "NOT_YOUR_TURN" }), LIMIT);

    assert.deepEqual(await socket.send("game:pass", { turn: "0" }), { ok: false, code: "NOT_YOUR_TURN" });
    assert.equal(lines.filter((l) => l.fields.code === "NOT_YOUR_TURN").length, 1);
    assert.deepEqual(socket.emitted, []);
  });

  test("a malformed packet is named in the log", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => OK, LIMIT);

    assert.deepEqual(await socket.send("game:rejoin", { roomId: "" }), {
      ok: false,
      code: "INVALID_PAYLOAD",
    });

    const refusal = lines.find((l) => l.fields.code === "INVALID_PAYLOAD");
    assert.ok(refusal, "a malformed packet reached the log as nothing at all");
    assert.equal(refusal.fields.event, "game:rejoin");
  });

  test("a throwing handler is named in the log", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => {
      throw new Error("boom");
    }, LIMIT);

    assert.deepEqual(await socket.send("game:rejoin", { roomId: ROOM }), {
      ok: false,
      code: "SERVER_ERROR",
    });

    const refusal = lines.find((l) => l.fields.code === "SERVER_ERROR");
    assert.ok(refusal, "a throwing handler reached the log as nothing at all");
    assert.equal(refusal.level, "error", "a contained throw is not a routine refusal");
    assert.ok(refusal.fields.err, "the throw itself is what makes this one diagnosable");
  });

  test("the refusal carries what the packet asked for, so the log can be read alone", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => ({
      ok: false,
      code: "UNAUTHORIZED",
    }), LIMIT);

    await socket.send("game:rejoin", { roomId: ROOM });

    const refusal = lines.find((l) => l.fields.code === "UNAUTHORIZED");
    assert.ok(refusal);
    assert.deepEqual(
      refusal.fields.payload,
      { roomId: ROOM },
      "which table was refused is the first thing anyone reading this asks"
    );
  });

  test("an accepted packet says nothing — a log of every move is a log nobody reads", async () => {
    const socket = fakeSocket();
    onEvent(socket as any, "game:rejoin", Payload, async () => OK, {
      limit: 10,
      windowMs: 60_000,
    });

    assert.deepEqual(await socket.send("game:rejoin", { roomId: ROOM }), { ok: true });
    assert.deepEqual(lines, []);
  });
});
