// tests/server/transientDbError.test.ts — a round's results commit that Postgres or the network
// ended is retried; one Postgres refused for what it says is not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTransientDbError } from "../../server/game/roundResults.ts";

const withCode = (code: string) => Object.assign(new Error("refused"), { code });

test("a transaction the server ended is retried, by its SQLSTATE or by the client it left unusable", () => {
  for (const code of ["25P03", "25P04", "57014", "40P01"]) assert.equal(isTransientDbError(withCode(code)), true, code);
  // What pg says when the connection was ended between two statements: no code reaches the caller.
  const unusable = new Error("Client has encountered a connection error and is not queryable");
  assert.equal(isTransientDbError(unusable), true);
  assert.equal(isTransientDbError(new Error("Failed query", { cause: unusable })), true, "under drizzle's wrapper");
});

test("a statement that can never succeed is not", () => {
  for (const code of ["23505", "22P02", "42P01"]) assert.equal(isTransientDbError(withCode(code)), false, code);
});
