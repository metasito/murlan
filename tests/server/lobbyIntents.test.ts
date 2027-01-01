import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  createRoomIntent,
  joinRoomIntent,
  quickmatchIntent,
  rejoinRoomIntent,
  setVisibilityIntent,
  spectateRoomIntent,
  type LobbyPort,
} from "../../server/socket/lobbyIntents.ts";
import type { RoomOpening, SeatClaim } from "../../server/store/roomStore.ts";
import { payload } from "../../server/shared/payload.ts";

const ROOM = {
  id: "room-1",
  code: "ABCDEF",
  status: "waiting",
  gameMode: "free_for_all",
  maxPlayers: 4,
  hostUserId: "u1",
  autoStart: false,
};

function fakePort(opts: {
  room?: Partial<typeof ROOM> | null;
  claim?: SeatClaim;
  claims?: Record<string, SeatClaim>;
  admit?: { ok: boolean; code?: string };
  watching?: [string, string][];
  seated?: string[];
  waiting?: string[];
  creates?: RoomOpening[];
  connected?: boolean;
  held?: { ok: boolean; code?: string };
  takeBack?: { ok: boolean; code?: string };
  live?: unknown;
  heldBackMs?: number;
  /** Everybody with a block either way with the caller. */
  blocked?: string[];
}) {
  const calls: string[] = [];
  const room = opts.room === null ? undefined : { ...ROOM, ...opts.room };
  const seats = new Map<string, string>();
  const port = {
    userId: "u1",
    socketId: "s1",
    blockedAmong: async (_userId: string, others: readonly string[]) => others.some((id) => opts.blocked?.includes(id)),
    watching: new Map<string, string>(opts.watching ?? []),
    store: {
      createRoom: async (
        host: string,
        { gameMode, maxPlayers }: Record<string, unknown>
      ) => {
        calls.push(`createRoom ${host} ${gameMode} ${maxPlayers}`);
        return opts.creates?.shift() ?? { ok: true, room: ROOM, released: [] };
      },
      openQuickMatch: async (host: string, { gameMode, maxPlayers }: Record<string, unknown>, tried: ReadonlySet<string>) => {
        calls.push(`openQuickMatch ${host} ${gameMode} ${maxPlayers} tried ${[...tried]}`);
        return opts.creates?.shift() ?? { ok: true, room: ROOM, released: [] };
      },
      getRoomPlayers: async () => (opts.seated ?? ["u0", "u1"]).map((userId) => ({ userId })),
      getRoomByCode: async (code: string) => {
        calls.push(`getRoomByCode ${code}`);
        return room;
      },
      seatedRoom: async (_id: string, userId: string) => ((opts.seated ?? ["u0", "u1"]).includes(userId) ? room : undefined),
      getRoomById: async (id: string) => {
        calls.push(`getRoomById ${id}`);
        return room;
      },
      claimRoomSeat: async (id: string, u: string, _holdMs: number, claimOpts: { matchmaking?: boolean } = {}) => {
        calls.push(`claimRoomSeat ${id} ${u}${claimOpts.matchmaking ? " by matchmaking" : ""}`);
        return opts.claims?.[id] ?? opts.claim ?? { ok: true, seatIndex: 1, room: { ...room, id }, released: [] };
      },
      liveSeatElsewhere: async () => opts.live,
      updateRoomVisibility: async (id: string, visibility: string) => {
        calls.push(`updateRoomVisibility ${id} ${visibility}`);
      },
      findQuickMatchCandidates: async function* (want: Record<string, unknown>) {
        calls.push(`findQuickMatchCandidates ${want.userId} ${want.gameMode} ${want.maxPlayers}`);
        for (const id of opts.waiting ?? []) {
          calls.push(`candidate ${id}`);
          yield id;
        }
      },
    },
    heldBackMs: async () => opts.heldBackMs ?? 0,
    sendState: (s: { roomId: string }) => calls.push(`sendState ${s.roomId}`),
    broadcastState: (id: string) => calls.push(`broadcastState ${id}`),
    join: (id: string) => calls.push(`join ${id}`),
    seat: async (id: string) => {
      calls.push(`seat ${id}`);
      seats.set("s1", id);
      return true;
    },
    takeSeatBack: async (id: string) => {
      calls.push(`takeSeatBack ${id}`);
      return opts.takeBack ?? { ok: true };
    },
    connected: () => opts.connected ?? true,
    releasedElsewhere: async (released: { room: { id: string } }[]) => {
      for (const { room: left } of released) calls.push(`released ${left.id}`);
    },
    leaveSeat: async (id: string) => void calls.push(`leaveSeat ${id}`),
    leave: (id: string) => calls.push(`leave ${id}`),
    roomState: async (r: { id: string }) => ({ roomId: r.id }),
    table: async (d: { kind: string; roomId: string }) => {
      calls.push(`${d.kind} ${d.roomId}`);
      if (d.kind === "seatHeld") return opts.held ?? { ok: true };
      return d.kind === "spectate" ? (opts.admit ?? { ok: true }) : { ok: true };
    },
    announceFilled: async (_r: unknown, seated: number) => {
      calls.push(`announceFilled ${seated}`);    },
    armAutoStart: (r: { id: string }, seated: number) => void calls.push(`armAutoStart ${r.id} ${seated}`),
    announceChanged: async (id: string) => {
      calls.push(`announceChanged ${id}`);
    },
    clearLobbyGrace: (id: string, u: string) => calls.push(`clearLobbyGrace ${id} ${u}`),
    seatHoldMs: () => 120_000,
  };
  return { port: port as unknown as LobbyPort, calls, seats, watching: port.watching };
}

const told = (code: Parameters<typeof payload>[0]) => ({ ok: false, code, notice: payload(code) });

describe("room:create", () => {
  test("a teams room not sized four is refused before anything is written", async () => {
    const { port, calls } = fakePort({});
    assert.deepEqual(await createRoomIntent(port, { gameMode: "teams", maxPlayers: 3 }), told("TEAMS_REQUIRE_FOUR"));
    assert.deepEqual(calls, []);
  });

  test("the creator takes seat 0, is mapped to the room and sent its state", async () => {
    const { port, calls, seats } = fakePort({});
    assert.deepEqual(await createRoomIntent(port, { gameMode: "free_for_all", maxPlayers: 4 }), { ok: true });
    assert.deepEqual(calls, [
      "createRoom u1 free_for_all 4",
      "seat room-1",
      "sendState room-1",
    ]);
    assert.equal(seats.get("s1"), "room-1");
  });
});

describe("room:join", () => {
  test("an unknown code is ROOM_NOT_FOUND, looked up upper-cased", async () => {
    const { port, calls } = fakePort({ room: null });
    assert.deepEqual(await joinRoomIntent(port, { code: "abcdef" }), told("ROOM_NOT_FOUND"));
    assert.deepEqual(calls, ["getRoomByCode ABCDEF"]);
  });

  test("a room past waiting is GAME_ALREADY_STARTED to an account whose seat it is not", async () => {
    for (const code of ["UNAUTHORIZED", "GAME_NOT_FOUND", "NO_LIVE_GAME", "SEAT_RELEASED"]) {
      const { port, calls } = fakePort({ room: { status: "in_progress" }, takeBack: { ok: false, code } });
      assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), told("GAME_ALREADY_STARTED"));
      assert.deepEqual(calls.slice(1), ["takeSeatBack room-1"]);
    }
  });

  test("a room past waiting gives back the seat an account left there", async () => {
    const { port, calls } = fakePort({ room: { status: "in_progress" } });
    assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), { ok: true });
    assert.deepEqual(calls.slice(1), ["takeSeatBack room-1"]);
  });

  test("a seat another running match holds off is told so, and no answer from the table stays none", async () => {
    for (const refusal of [told("SEATED_ELSEWHERE"), { ok: false, code: "TABLE_UNREACHABLE" }]) {
      const { port } = fakePort({ room: { status: "in_progress" }, takeBack: refusal });
      assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), refusal);
    }
  });

  test("a table that failed, or refused without words, is worded here; one never reached is worded by the client", async () => {
    const silent = (code: string) => ({ ok: false as const, code });
    for (const [answer, expected] of [
      [silent("SERVER_ERROR"), told("SERVER_ERROR")],
      [silent("SEATED_ELSEWHERE"), told("SEATED_ELSEWHERE")],
      [silent("UNKNOWN_ACTION"), silent("UNKNOWN_ACTION")],
    ] as const) {
      const { port } = fakePort({ room: { status: "in_progress" }, takeBack: answer });
      assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), expected);
    }
  });

  test("a refused seat claim returns its mapped code and joins nothing", async () => {
    const { port, calls, seats } = fakePort({ claim: { ok: false, reason: "full" } });
    assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), told("ROOM_FULL"));
    assert.deepEqual(calls.slice(1), ["claimRoomSeat room-1 u1"]);
    assert.equal(seats.size, 0);
  });

  test("a claimed seat joins, is broadcast to the room and checked for fill", async () => {
    const { port, calls, seats } = fakePort({});
    assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), { ok: true });
    assert.deepEqual(calls.slice(1), [
      "claimRoomSeat room-1 u1",
      "seat room-1",
      "broadcastState room-1",
      "announceFilled 2",
    ]);
    assert.equal(seats.get("s1"), "room-1");
  });});

const LIVE = { ok: false, reason: "seated_live", room: { ...ROOM, id: "live-1", code: "LIVE01" } as never } as const;
const REFUSED_LIVE = {
  ok: false,
  code: "SEATED_ELSEWHERE",
  notice: payload("SEATED_ELSEWHERE", { roomId: "live-1", roomCode: "LIVE01" }),
};

describe("a claim by an account seated in another room", () => {
  const ways: [string, (port: LobbyPort) => Promise<unknown>][] = [
    ["create", (port) => createRoomIntent(port, { gameMode: "free_for_all", maxPlayers: 4 })],
    ["join", (port) => joinRoomIntent(port, { code: "ABCDEF" })],
    ["quickmatch", (port) => quickmatchIntent(port, { gameMode: "free_for_all", maxPlayers: 4 })],
    ["watch", (port) => spectateRoomIntent(port, { code: "ABCDEF" })],
  ];

  test("is refused with the live table's identity, and takes, watches and gives up nothing", async () => {
    for (const [name, way] of ways) {
      const { port, calls } = fakePort({ claim: LIVE, creates: [LIVE], waiting: ["r1", "r2"], live: LIVE.room });
      assert.deepEqual(await way(port), REFUSED_LIVE, name);
      assert.ok(calls.includes("seatHeld live-1"), `${name} never asked the table`);
      assert.deepEqual(calls.filter((c) => /^(seat|spectate|leaveSeat|released) |claimRoomSeat r2/.test(c)), [], name);
    }
  });

  test("stays refused while the table cannot say whether the seat is held", async () => {
    for (const code of ["TABLE_UNREACHABLE", "UNKNOWN_ACTION", "SERVER_ERROR"]) {
      const { port, calls } = fakePort({ creates: [LIVE], held: { ok: false, code } });
      assert.deepEqual(await createRoomIntent(port, { gameMode: "free_for_all", maxPlayers: 4 }), REFUSED_LIVE);
      assert.ok(!calls.includes("leaveSeat live-1"), code);
    }
  });

  test("gives up a row no table stands behind, and claims again", async () => {
    for (const code of ["NO_LIVE_GAME", "NOT_SEATED", "UNAUTHORIZED", "GAME_NO_LONGER_VALID"]) {
      const { port, calls } = fakePort({ creates: [LIVE], held: { ok: false, code } });
      assert.deepEqual(await createRoomIntent(port, { gameMode: "free_for_all", maxPlayers: 4 }), { ok: true });
      assert.deepEqual(calls.slice(1, 5), ["seatHeld live-1", "leaveSeat live-1", "createRoom u1 free_for_all 4", "seat room-1"], code);
    }
  });

  test("tells the lobbies it gave up only once it is seated", async () => {
    const { port, calls } = fakePort({
      claim: { ok: true, seatIndex: 1, room: ROOM, released: [{ room: { id: "old-1" } }] } as never,
    });
    assert.deepEqual(await joinRoomIntent(port, { code: "ABCDEF" }), { ok: true });
    assert.deepEqual(calls.slice(2, 5), ["seat room-1", "released old-1", "broadcastState room-1"]);
  });
});

describe("room:spectate", () => {
  test("let in on a socket that closed meanwhile, the watcher is taken off the table again", async () => {
    const { port, calls, watching } = fakePort({ connected: false });
    await spectateRoomIntent(port, { code: "ABCDEF" });
    assert.deepEqual(calls.slice(1), ["spectate room-1", "unspectate room-1"]);
    assert.equal(watching.size, 0);
  });

  test("an unknown code is refused ROOM_NOT_FOUND", async () => {
    const { port, calls } = fakePort({ room: null });
    assert.deepEqual(await spectateRoomIntent(port, { code: "ABCDEF" }), told("ROOM_NOT_FOUND"));
    assert.deepEqual(calls.slice(1), []);
  });

  test("a block with anybody seated is told as an unknown code, and the table is never asked", async () => {
    const { port, calls, watching } = fakePort({ seated: ["u0", "u2"], blocked: ["u2"] });
    assert.deepEqual(await spectateRoomIntent(port, { code: "ABCDEF" }), told("ROOM_NOT_FOUND"));
    assert.deepEqual(calls.slice(1), []);
    assert.equal(watching.size, 0);
  });

  test("a seated player is still told so, whoever they blocked at the table", async () => {
    const { port } = fakePort({ seated: ["u0", "u1"], blocked: ["u0"], admit: { ok: false, code: "ALREADY_IN_ROOM" } });
    assert.deepEqual(await spectateRoomIntent(port, { code: "ABCDEF" }), told("ALREADY_IN_ROOM"));
  });

  test("a table refusal is told ALREADY_IN_ROOM and SPECTATORS_FULL by name and the rest as a match not begun or not found", async () => {
    for (const [code, status, sent] of [
      ["ALREADY_IN_ROOM", "waiting", "ALREADY_IN_ROOM"],
      ["SPECTATORS_FULL", "in_progress", "SPECTATORS_FULL"],
      ["NO_GAME", "waiting", "MATCH_NOT_STARTED"],
      ["NO_GAME", "finished", "GAME_NOT_FOUND"],
    ] as const) {
      const { port, calls, watching } = fakePort({ room: { status }, admit: { ok: false, code } });
      assert.deepEqual(await spectateRoomIntent(port, { code: "ABCDEF" }), told(sent));
      assert.deepEqual(calls.slice(1), ["spectate room-1"]);
      assert.equal(watching.size, 0);
    }
  });

  test("a refusal the client may retry, or the server's own failure, is passed through as it came", async () => {
    for (const code of ["TABLE_UNREACHABLE", "UNKNOWN_ACTION", "SERVER_ERROR"]) {
      const { port, watching } = fakePort({ admit: { ok: false, code } });
      assert.deepEqual(await spectateRoomIntent(port, { code: "ABCDEF" }), { ok: false, code });
      assert.equal(watching.size, 0);
    }
  });

  test("watching a new room leaves the previous one first", async () => {
    const { port, calls, watching } = fakePort({ watching: [["s1", "room-0"]] });
    assert.deepEqual(await spectateRoomIntent(port, { code: "ABCDEF" }), { ok: true });
    assert.deepEqual(calls.slice(1), ["spectate room-1", "unspectate room-0", "leave room-0", "join room-1"]);
    assert.equal(watching.get("s1"), "room-1");
  });

  test("re-watching the same room does not unspectate it", async () => {
    const { port, calls } = fakePort({ watching: [["s1", "room-1"]] });
    await spectateRoomIntent(port, { code: "ABCDEF" });
    assert.deepEqual(calls.slice(1), ["spectate room-1", "join room-1"]);
  });
});

describe("room:rejoin", () => {
  test("an unknown code is ROOM_NOT_FOUND", async () => {
    const { port } = fakePort({ room: null });
    assert.deepEqual(await rejoinRoomIntent(port, { code: "abcdef" }), told("ROOM_NOT_FOUND"));
  });

  test("a caller holding no seat row is NOT_IN_ROOM, and nothing is claimed", async () => {
    const { port, calls } = fakePort({ seated: ["u0"] });
    assert.deepEqual(await rejoinRoomIntent(port, { code: "ABCDEF" }), told("NOT_IN_ROOM"));
    assert.deepEqual(calls.slice(1), []);
  });

  test("a refused claim returns its mapped code", async () => {
    const { port, seats } = fakePort({ claim: { ok: false, reason: "not_waiting" } });
    assert.deepEqual(await rejoinRoomIntent(port, { code: "ABCDEF" }), told("GAME_ALREADY_STARTED"));
    assert.equal(seats.size, 0);
  });

  test("a seat already held is taken back: seated, grace cleared, room told", async () => {
    const { port, calls } = fakePort({ claim: { ok: false, reason: "already_joined", room: ROOM as never } });
    assert.deepEqual(await rejoinRoomIntent(port, { code: "ABCDEF" }), { ok: true });
    assert.deepEqual(calls.slice(1), [
      "claimRoomSeat room-1 u1",
      "clearLobbyGrace room-1 u1",
      "seat room-1",
      "broadcastState room-1",
      "armAutoStart room-1 2",
    ]);
  });
});

describe("room:setVisibility", () => {
  test("a socket at no table is NOT_AT_A_TABLE, told nothing", async () => {
    const { port, calls } = fakePort({});
    assert.deepEqual(await setVisibilityIntent(port, null, { visibility: "public" }), {
      ok: false,
      code: "NOT_AT_A_TABLE",
    });
    assert.deepEqual(calls, []);
  });

  test("a missing room, a guest, a started room and a quick match are each refused, and nothing is written", async () => {
    for (const [room, code] of [
      [null, "ROOM_NOT_FOUND"],
      [{ hostUserId: "u2" }, "NOT_HOST"],
      [{ status: "in_progress" }, "GAME_ALREADY_STARTED"],
      [{ autoStart: true }, "NOT_HOST"],
    ] as const) {
      for (const visibility of ["public", "private"] as const) {
        const { port, calls } = fakePort({ room });
        assert.deepEqual(await setVisibilityIntent(port, "room-1", { visibility }), told(code));
        assert.deepEqual(calls, ["getRoomById room-1"]);
      }
    }
  });

  test("the host's change is written and announced", async () => {
    const { port, calls } = fakePort({});
    assert.deepEqual(await setVisibilityIntent(port, "room-1", { visibility: "public" }), { ok: true });
    assert.deepEqual(calls, ["getRoomById room-1", "updateRoomVisibility room-1 public", "announceChanged room-1"]);
  });
});

describe("room:quickmatch", () => {
  test("a teams match not sized four is refused before any room is looked at", async () => {
    const { port, calls } = fakePort({ waiting: ["r1"] });
    assert.deepEqual(await quickmatchIntent(port, { gameMode: "teams", maxPlayers: 3 }), told("TEAMS_REQUIRE_FOUR"));
    assert.deepEqual(calls, []);
  });

  test("a player who left a match waits, is told how long, and is offered no room", async () => {
    const { port, calls } = fakePort({ waiting: ["r1"], heldBackMs: 61_200 });
    assert.deepEqual(await quickmatchIntent(port, { gameMode: "free_for_all", maxPlayers: 4 }), {
      ok: false,
      code: "LEFT_MATCH_WAIT",
      notice: payload("LEFT_MATCH_WAIT", { seconds: 62 }),
    });
    assert.deepEqual(calls, []);
  });

  test("a matching room is claimed through the same tail as a join", async () => {
    const { port, calls } = fakePort({
      waiting: ["lost", "r1", "later"],
      claims: { lost: { ok: false, reason: "full" } },
    });
    assert.deepEqual(await quickmatchIntent(port, { gameMode: "free_for_all", maxPlayers: 4 }), { ok: true });
    assert.deepEqual(calls, [
      "findQuickMatchCandidates u1 free_for_all 4",
      "candidate lost",
      "claimRoomSeat lost u1 by matchmaking",
      "candidate r1",
      "claimRoomSeat r1 u1 by matchmaking",
      "seat r1",
      "broadcastState r1",
      "announceFilled 2",
    ]);
  });

  test("with no candidate claimed, a public matchmade room is created", async () => {
    const { port, calls } = fakePort({ waiting: ["lost"], claims: { lost: { ok: false, reason: "full" } } });
    assert.deepEqual(await quickmatchIntent(port, { gameMode: "free_for_all", maxPlayers: 4 }), { ok: true });
    assert.deepEqual(calls, [
      "findQuickMatchCandidates u1 free_for_all 4",
      "candidate lost",
      "claimRoomSeat lost u1 by matchmaking",
      "openQuickMatch u1 free_for_all 4 tried lost",
      "seat room-1",
      "sendState room-1",
    ]);
  });
});
