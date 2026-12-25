import type { TestContext } from "node:test";
import type { Server as HttpServer } from "node:http";
import { recordingRuntime, stubTransport } from "./recordingRuntime.ts";
import { shutdown } from "../../server/http/shutdown.ts";
import { __resetShutdown } from "../../server/game/gameRoom.ts";
import { openDatabase, pool } from "../../server/store/db.ts";

type Deps = Parameters<typeof shutdown>[1];

/**
 * One SIGTERM with no HTTP server listening and a database pool that closes as `poolEnd` does;
 * answers the exit codes. The caller scripts Postgres (`scriptLock`) first. The database stays
 * closed, so a process runs this once.
 */
export async function shutDown(
  t: TestContext,
  poolEnd: () => Promise<void>,
  { io = stubTransport({ close: async () => {} }), tables = recordingRuntime().rt }: Partial<Deps> = {}
): Promise<number[]> {
  t.after(__resetShutdown);
  openDatabase();
  t.mock.method(pool(), "end", poolEnd);
  const exits: number[] = [];
  await shutdown("SIGTERM", {
    io,
    tables,
    server: { listening: false } as unknown as HttpServer,
    exit: (code) => exits.push(code),
  });
  return exits;
}
