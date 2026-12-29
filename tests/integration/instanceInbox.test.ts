// tests/integration/instanceInbox.test.ts — one instance's addressed stream, read by another
// instance's inbox on the real Redis: each message once and in order, and what was sent while the
// reader's link was down still arrives once it is back. The stream lives exactly as long as its
// reader: a send never makes one, so a send to an instance that is gone fails at once.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ClientOfflineError, createClient } from "redis";
import { eventually } from "../helpers/client.ts";
import { hasDatabase, skipMessage } from "../helpers/testServer.ts";
import { dropKeyspace } from "../helpers/redisKeys.ts";
import { startProxy, targetOf, viaProxy, type Proxy } from "../helpers/tcpProxy.ts";
import { openInbox, type Inbox, type InstanceMessage } from "../../server/store/instanceInbox.ts";
import { closeRedis, redisKey, redisReady } from "../../server/store/redis.ts";

describe("an instance's inbox", { skip: hasDatabase() ? false : skipMessage() }, () => {
  const baseUrl = process.env.DATABASE_URL!;
  const scoped = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}options=-c%20search_path%3Dinbox_${Date.now()}`;
  const redisUrl = process.env.REDIS_URL!;
  const b = randomUUID();
  const received: number[] = [];
  let proxy: Proxy;
  let sender: Inbox;
  let receiver: Inbox;
  let redis: ReturnType<typeof createClient>;
  const inboxOf = (id: string) => redisKey(`inbox:${id}`);
  const opened = (id: string) => eventually(async () => (await redis.exists(inboxOf(id))) === 1, `inbox ${id} to exist`);

  before(async () => {
    process.env.DATABASE_URL = scoped;
    redis = createClient({ url: redisUrl });
    await redis.connect();
    proxy = await startProxy(targetOf(redisUrl, 6379));
    sender = openInbox({ id: randomUUID() });
    receiver = openInbox({ id: b, url: viaProxy(redisUrl, proxy) });
    receiver.on("probe", (m: InstanceMessage) => {
      received.push(m.n as number);
    });
    await redisReady();
    await opened(b);
  });

  after(async () => {
    sender?.close();
    receiver?.close();
    closeRedis();
    await redis?.quit();
    await proxy?.close();
    await dropKeyspace(scoped);
    process.env.DATABASE_URL = baseUrl;
  });

  test("delivers each message once and in order", async () => {
    for (let n = 0; n < 50; n++) await sender.send(b, { kind: "probe", n });
    await eventually(() => received.length >= 50, "50 messages", 10_000);
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(received, Array.from({ length: 50 }, (_, n) => n));
  });

  test("delivers what was sent while the reader's link was down, once it is back", async () => {
    proxy.refuse(true);
    for (let n = 50; n < 70; n++) await sender.send(b, { kind: "probe", n });
    await new Promise((r) => setTimeout(r, 1_000));
    assert.equal(received.length, 50, "a message arrived over a link that was down");
    proxy.refuse(false);
    await eventually(() => received.length >= 70, "the 20 sent during the outage", 15_000);
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(received, Array.from({ length: 70 }, (_, n) => n));
  });

  test("a send to an instance that never had an inbox rejects within seconds and makes none", { timeout: 10_000 }, async () => {
    const gone = randomUUID();
    await assert.rejects(sender.send(gone, { kind: "probe", n: -1 }), /has no inbox/);
    assert.equal(await redis.exists(inboxOf(gone)), 0, "the send made a stream nobody reads");
  });

  test("an inbox closed gracefully is removed, and a send to it then rejects and makes none", async () => {
    const leaving = randomUUID();
    const inbox = openInbox({ id: leaving });
    await opened(leaving);
    await inbox.close();
    assert.equal(await redis.exists(inboxOf(leaving)), 0, "the stream outlived its reader's stop");
    await assert.rejects(sender.send(leaving, { kind: "probe", n: -1 }), /has no inbox/);
    assert.equal(await redis.exists(inboxOf(leaving)), 0, "the send made the stream again");
  });

  test("an offer reaches a kept inbox at once, and to one that is gone answers false and writes nothing", async () => {
    const gone = randomUUID();
    assert.equal(await sender.offer(gone, { kind: "probe", n: -1 }), false);
    assert.equal(await redis.exists(inboxOf(gone)), 0, "the offer made a stream nobody reads");
    const before = received.length;
    assert.equal(await sender.offer(b, { kind: "probe", n: received.length }), true);
    await eventually(() => received.length === before + 1, "the offered message");
  });

  test("a live inbox with no traffic outlives its stream's expiry, and comes back once the store lost it", { timeout: 20_000 }, async () => {
    const quiet = randomUUID();
    const inbox = openInbox({ id: quiet });
    try {
      await opened(quiet);
      const firstId = (await redis.xRange(inboxOf(quiet), "-", "+", { COUNT: 1 }))?.[0]?.id;
      assert.ok(firstId, "the reader's stream holds no boot entry");
      await redis.pExpire(inboxOf(quiet), 5_000);
      await eventually(async () => (await redis.pTTL(inboxOf(quiet))) > 60_000, "the reader to renew its stream", 10_000);
      const stillId = (await redis.xRange(inboxOf(quiet), "-", "+", { COUNT: 1 }))?.[0]?.id;
      assert.equal(stillId, firstId, "the stream expired under its reader and was made again");

      await redis.del(inboxOf(quiet));
      await eventually(async () => (await redis.exists(inboxOf(quiet))) === 1, "the reader to make its lost stream again", 10_000);
      const seen: number[] = [];
      inbox.on("probe", (m: InstanceMessage) => {
        seen.push(m.n as number);
      });
      await sender.send(quiet, { kind: "probe", n: 1 });
      await eventually(() => seen.length === 1, "a message to the stream made again");
    } finally {
      await inbox.close();
    }
  });

  test("a store that lost every stream still delivers every message sent meanwhile, in order", { timeout: 30_000 }, async () => {
    const a = randomUUID();
    const target = randomUUID();
    const from = openInbox({ id: a });
    const to = openInbox({ id: target });
    const seen: number[] = [];
    to.on("probe", (m: InstanceMessage) => {
      seen.push(m.n as number);
    });
    try {
      await Promise.all([opened(a), opened(target)]);
      await redis.del([inboxOf(a), inboxOf(target)]);
      const lost = Array.from({ length: 20 }, (_, n) => from.send(target, { kind: "probe", n }));
      const outcomes = await Promise.allSettled(lost);
      const after = Array.from({ length: 20 }, (_, n) => from.send(target, { kind: "probe", n: n + 20 }));
      outcomes.push(...(await Promise.allSettled(after)));
      assert.deepEqual(outcomes.filter((o) => o.status === "rejected").length, 0, "a send to a live instance was refused");
      await eventually(() => seen.length >= 40, "all 40 messages", 10_000);
      assert.deepEqual(seen, Array.from({ length: 40 }, (_, n) => n));
    } finally {
      await Promise.all([from.close(), to.close()]);
    }
  });

  test("a send that finds the inbox missing still lands before the next one, when the stream comes back between them", { timeout: 60_000 }, async () => {
    const target = randomUUID();
    const to = openInbox({ id: target });
    const seen: number[] = [];
    to.on("probe", (m: InstanceMessage) => {
      seen.push(m.n as number);
    });
    try {
      await opened(target);
      for (let round = 0; round < 10; round++) {
        await redis.del(inboxOf(target));
        const first = sender.send(target, { kind: "probe", n: 2 * round });
        await opened(target);
        const second = sender.send(target, { kind: "probe", n: 2 * round + 1 });
        await Promise.all([first, second]);
        await eventually(() => seen.length === 2 * round + 2, `round ${round}'s two messages`);
      }
      assert.deepEqual(seen, Array.from({ length: 20 }, (_, n) => n), "a later send overtook one that found the inbox missing");
    } finally {
      await to.close();
    }
  });

  test("sends made while one waits for its answer leave together behind it, an offer among them in its place", async () => {
    let writes = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const link = await startProxy(targetOf(redisUrl, 6379), {
      holdClientBytes: (chunk) => (chunk.includes("probe") && ++writes === 1 ? held : undefined),
    });
    const from = openInbox({ id: randomUUID(), url: viaProxy(redisUrl, link) });
    const start = received.length;
    try {
      await redisReady();
      const sent: Promise<unknown>[] = [from.send(b, { kind: "probe", n: 0 })];
      await eventually(() => writes === 1, "the first send to be on the wire");
      for (let n = 1; n <= 20; n++) sent.push(from.send(b, { kind: "probe", n }));
      sent.push(from.offer(b, { kind: "probe", n: 21 }));
      for (let n = 22; n <= 40; n++) sent.push(from.send(b, { kind: "probe", n }));
      release();
      await Promise.all(sent);
      await eventually(() => received.length === start + 41, "all 41 messages");
      assert.deepEqual(received.slice(start), Array.from({ length: 41 }, (_, n) => n));
      assert.equal(writes, 4, "a send waited out a round trip of its own");
    } finally {
      release();
      await from.close();
      await link.close();
    }
  });

  test("an inbox that comes back while many sends find it missing takes every one, in order", { timeout: 60_000 }, async () => {
    const COUNT = 3_000;
    const expected = Array.from({ length: COUNT }, (_, n) => n);
    for (let round = 0; round < 5; round++) {
      const target = randomUUID();
      const sent = expected.map((n) => sender.send(target, { kind: "probe", n }));
      await Promise.race([sent[0], redis.ping()]);
      await redis.xAdd(inboxOf(target), "*", { m: JSON.stringify({ kind: "boot" }) });
      await Promise.all(sent);
      const entries = (await redis.xRange(inboxOf(target), "-", "+")) ?? [];
      const landed = entries.map((e) => (JSON.parse(e.message.m ?? "") as InstanceMessage).n).filter((n) => n !== undefined);
      await redis.del(inboxOf(target));
      assert.deepEqual(landed, expected, `round ${round}: a send was lost, repeated or overtaken`);
    }
  });

  test("a stream made anew holds only ids past what its reader has read, however far ahead of the store's clock that is", { timeout: 20_000 }, async () => {
    const target = randomUUID();
    const to = openInbox({ id: target });
    const seen: number[] = [];
    to.on("probe", (m: InstanceMessage) => {
      seen.push(m.n as number);
    });
    try {
      await opened(target);
      await redis.xAdd(inboxOf(target), `${Date.now() + 3_600_000}-0`, { m: JSON.stringify({ kind: "probe", n: 0 }) });
      await eventually(() => seen.length === 1, "the reader to take the entry ahead of the clock");
      await redis.del(inboxOf(target));
      await opened(target);
      await sender.send(target, { kind: "probe", n: 1 });
      await eventually(() => seen.length === 2, "a message to a stream made anew behind the reader's cursor");
      assert.deepEqual(seen, [0, 1]);
    } finally {
      await to.close();
    }
  });

  test("a stream lost mid-batch is made anew past the whole batch, not only the part handled", { timeout: 20_000 }, async () => {
    const target = randomUUID();
    const to = openInbox({ id: target });
    const seen: number[] = [];
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => (entered = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    to.on("probe", async (m: InstanceMessage) => {
      if (m.n === 0) {
        entered();
        await held;
      }
      seen.push(m.n as number);
    });
    try {
      await opened(target);
      const ahead = Date.now() + 3_600_000;
      const batch = redis.multi();
      for (let n = 0; n < 3; n++) batch.xAdd(inboxOf(target), `${ahead + n}-0`, { m: JSON.stringify({ kind: "probe", n }) });
      await batch.exec();
      await started;
      await redis.del(inboxOf(target));
      await opened(target);
      await sender.send(target, { kind: "probe", n: 3 });
      release();
      await eventually(() => seen.length === 4, "the batch and the message sent after the loss");
      assert.deepEqual(seen, [0, 1, 2, 3]);
    } finally {
      release();
      await to.close();
    }
  });

  test("a message that is not an object is dropped and the cursor moves past it", async () => {
    const target = randomUUID();
    const inbox = openInbox({ id: target });
    const seen: number[] = [];
    inbox.on("probe", (m: InstanceMessage) => {
      seen.push(m.n as number);
    });
    try {
      await opened(target);
      for (const m of ["null", "42", '"words"', "[1]", "not json"]) {
        await redis.xAdd(inboxOf(target), "*", { m });
      }
      await sender.send(target, { kind: "probe", n: 7 });
      await eventually(() => seen.length === 1, "the valid message behind the malformed ones");
      assert.deepEqual(seen, [7]);
    } finally {
      await inbox.close();
    }
  });

  test("messages to an unreachable Redis are refused at once, not queued", { timeout: 10_000 }, async () => {
    const offline = openInbox({ id: randomUUID(), url: viaProxy(redisUrl, proxy) });
    try {
      proxy.refuse(true);
      await new Promise((r) => setTimeout(r, 100));
      await assert.rejects(offline.send(b, { kind: "probe", n: -1 }), ClientOfflineError, "the send was queued for Redis to come back");
      const together = [-2, -3].map((n) => offline.send(b, { kind: "probe", n }));
      for (const sent of together) await assert.rejects(sent, ClientOfflineError, "sends made together were queued for Redis to come back");
    } finally {
      proxy.refuse(false);
      void offline.close();
    }
  });
});
