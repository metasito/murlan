// tests/integration/postgresRestart.test.ts — every backend two servers hold is terminated at once,
// as a Postgres restart does: both must stay up, reconnect everything, and still shut down cleanly.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { connectSocket as connectTo, eventually, waitFor, type TestSocket } from "../helpers/client.ts";
import { dropSchema, hasDatabase, scopedDatabaseUrl, skipMessage } from "../helpers/testServer.ts";
import { dropKeyspace } from "../helpers/redisKeys.ts";
import { boot, type Instance } from "../helpers/instance.ts";
import { uniqueUsername } from "../helpers/uniqueUsername.ts";
import { FORCED_EXIT_MS } from "../../server/http/shutdown.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";

const PORTS: number[] = [];

async function register(port: number, username: string): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: "pg-restart-pw", email: `${username}@example.test` }),
  });
  const text = await res.text();
  assert.equal(res.status, 202, `register ${username} on ${port}: ${text}`);
  return (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
}

const connectSocket = (port: number, cookie: string) => connectTo(`http://127.0.0.1:${port}`, { cookie });

interface Watched {
  instance: Instance;
  output: string[];
  exit: { code: number | null; signal: string | null } | null;
}

function watch(instance: Instance): Watched {
  const w: Watched = { instance, output: [], exit: null };
  const keep = (buf: unknown) => {
    w.output.push(String(buf));
    if (w.output.length > 40) w.output.shift();
  };
  instance.child.stdout?.on("data", keep);
  instance.child.stderr?.on("data", keep);
  instance.child.once("exit", (code, signal) => (w.exit = { code, signal }));
  return w;
}

function assertAlive(w: Watched): void {
  assert.equal(
    w.exit,
    null,
    `instance on ${w.instance.port} exited ${JSON.stringify(w.exit)} after its Postgres backends ` +
      `were terminated. Last output:\n${w.output.join("").slice(-3000)}`
  );
}

describe("the server survives its Postgres backends being terminated", {
  skip: hasDatabase() ? false : skipMessage(),
}, () => {
  const schema = `pgrestart_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const baseUrl = process.env.DATABASE_URL!;
  const scoped = scopedDatabaseUrl(baseUrl, schema);
  const watched: Watched[] = [];
  const sockets: TestSocket[] = [];
  let admin: pg.Pool;
  let owner: number[] = [];
  let killed: number[] = [];

  async function pids(sql: string, params: unknown[] = []): Promise<number[]> {
    const { rows } = await admin.query<{ pid: number }>(sql, [schema, ...params]);
    return rows.map((r) => r.pid).sort();
  }

  const lockPids = () =>
    pids(
      `SELECT l.pid FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE a.application_name = $1 AND l.locktype = 'advisory' AND l.granted`
    );

  async function awaitPids(
    what: string,
    read: () => Promise<number[]>,
    count: number,
    excluding: number[],
    ms: number
  ): Promise<number[]> {
    return eventually(
      async () => {
        watched.forEach(assertAlive);
        const found = (await read()).filter((p) => !excluding.includes(p));
        return found.length === count ? found : null;
      },
      `${count} ${what}`,
      ms
    );
  }

  async function join(port: number, username: string): Promise<TestSocket> {
    const socket = await connectSocket(port, await register(port, username));
    sockets.push(socket);
    return socket;
  }

  before(async () => {
    // The servers here are child processes; this pool creates their schema and outlives their restarts.
    admin = new pg.Pool({ connectionString: baseUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    for (let n = 0; n < 2; n++) {
      const instance = await boot(scoped, { MURLAN_AFK_TIMEOUT_MS: String(CLOCK_CEILING_MS) });
      PORTS.push(instance.port);
      watched.push(watch(instance));
    }
  });

  after(async () => {
    for (const s of sockets) s.close();
    for (const w of watched) w.instance.child.kill("SIGKILL");
    await admin?.end();
    await dropKeyspace(scoped);
    await dropSchema(baseUrl, schema);
  });

  test("a game dealt across the instances claims its room", { timeout: 90_000 }, async () => {
    const host = await join(PORTS[0], uniqueUsername("pa"));
    const guest = await join(PORTS[1], uniqueUsername("pb"));
    const created = waitFor(host, "room:state");
    host.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await created;
    const seated = waitFor(host, "room:state");
    guest.emit("room:join", { code: room.code });
    await seated;
    const dealt = waitFor(guest, "game:state", 10_000);
    host.emit("room:start", {});
    await dealt;
    owner = await awaitPids("room locks held", lockPids, 1, [], 5_000);
  });

  test("terminating every backend kills neither instance", async () => {
    const { rows } = await admin.query<{ pid: number; ok: boolean }>(
      "SELECT pid, pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE application_name = $1",
      [schema]
    );
    killed = rows.filter((r) => r.ok).map((r) => r.pid);
    for (const pid of owner) {
      assert.ok(killed.includes(pid), `backend ${pid} was not terminated`);
    }
    assert.ok(
      killed.length >= PORTS.length + 1,
      `only ${killed.length} backends terminated: each instance's app-pool client, and the lock holder, should be among them`
    );
    await new Promise((r) => setTimeout(r, 500));
    watched.forEach(assertAlive);
  });

  test("the ownership connection comes back and takes its room's lock again", async () => {
    await awaitPids("room locks taken again", lockPids, 1, killed, 10_000);
  });

  test("a room made after the restart still reaches the other instance", { timeout: 60_000 }, async () => {
    const host = await join(PORTS[0], uniqueUsername("pc"));
    const guest = await join(PORTS[1], uniqueUsername("pd"));
    const created = waitFor(host, "room:state");
    host.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await created;
    const heard = waitFor(host, "room:state", 5_000);
    guest.emit("room:join", { code: room.code });
    assert.equal((await heard).players.length, 2, "the join on the other instance never reached the host");
    watched.forEach(assertAlive);
  });

  test(
    "SIGTERM after the restart shuts down cleanly",
    {
      skip: process.platform === "win32" && "Windows has no SIGTERM: kill() ends the process outright",
      timeout: FORCED_EXIT_MS + 3_000,
    },
    async () => {
      const w = watched[1];
      let log = "";
      w.instance.child.stdout?.on("data", (buf) => (log += String(buf)));
      w.instance.child.stderr?.on("data", (buf) => (log += String(buf)));
      const exited = new Promise((resolve) => w.instance.child.once("exit", resolve));
      w.instance.child.kill("SIGTERM");
      await exited;
      assert.match(log, /Graceful shutdown initiated/, `no shutdown line, so this output is not the server's:\n${log.slice(-3000)}`);
      assert.deepEqual(w.exit, { code: 0, signal: null }, `exited ${JSON.stringify(w.exit)}:\n${log.slice(-3000)}`);
      assert.doesNotMatch(log, /Forced shutdown/);
    }
  );
});
