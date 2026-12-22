import { test } from "node:test";
import assert from "node:assert/strict";
import { joinCode } from "../../lib/deepLink.ts";
import { generateRoomCode } from "../../server/store/codes.ts";
import { RoomCodeParam } from "../../shared/httpSchemas.ts";
import { ROOM_CODE_LENGTH } from "../../shared/roomCode.ts";
import { RoomJoinSchema, RoomRejoinSchema, RoomSpectateSchema } from "../../shared/socketSchemas.ts";

const READERS: Record<string, (code: string) => boolean> = {
  "a join link and the join field": (code) => joinCode(code) !== null,
  "room:join": (code) => RoomJoinSchema.safeParse({ code }).success,
  "room:spectate": (code) => RoomSpectateSchema.safeParse({ code }).success,
  "room:rejoin": (code) => RoomRejoinSchema.safeParse({ code }).success,
  "the invite routes": (code) => RoomCodeParam.safeParse(code).success,
};

test("every reader takes a generated room code, and nothing one character off", () => {
  const code = generateRoomCode();
  assert.equal(code.length, ROOM_CODE_LENGTH);
  for (const [reader, takes] of Object.entries(READERS)) {
    assert.deepEqual([code.slice(1), code, `${code}A`].map(takes), [false, true, false], reader);
  }
});
