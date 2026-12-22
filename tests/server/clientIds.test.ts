// The events tests/integration/malformedIds.test.ts sends are listed by hand; this reads every
// inbound schema, so a new id field cannot arrive as free text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import * as inbound from "../../shared/socketSchemas.ts";
import { rowId } from "../../shared/text.ts";

/** A card's own name, not a row's. */
const NOT_A_ROW = new Set(["cardId"]);

type Json = { properties?: Record<string, { pattern?: string }>; anyOf?: Json[] };
const fields = (schema: Json): [string, string | undefined][] => [
  ...Object.entries(schema.properties ?? {}).map(([name, { pattern }]): [string, string | undefined] => [name, pattern]),
  ...(schema.anyOf ?? []).flatMap(fields),
];

test("every row a socket event names is named by a row id", () => {
  const { pattern } = z.toJSONSchema(rowId()) as { pattern?: string };
  assert.ok(pattern);
  const ids = Object.entries(inbound).flatMap(([name, schema]) =>
    fields(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Json)
      .filter(([field]) => /Id$/.test(field) && !NOT_A_ROW.has(field))
      .map(([field, found]) => [`${name}.${field}`, found])
  );
  assert.deepEqual(ids, [
    ["FriendInviteSchema.friendUserId", pattern],
    ["GameRejoinSchema.roomId", pattern],
    ["RoomLeaveSchema.roomId", pattern],
  ]);
});
