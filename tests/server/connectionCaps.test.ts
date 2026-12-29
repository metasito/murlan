import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import express from "express";
import { admitSocket, socketAuthenticated } from "../../server/socket/connectionCaps.ts";
import { clientAddress, trustProxySetting } from "../../server/http/cors.ts";
import { served } from "../helpers/served.ts";
import { scraped } from "../helpers/scrape.ts";
import runtime from "../../deploy/runtime.json" with { type: "json" };

const ENV = ["MURLAN_MAX_SOCKETS", "MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP", "NODE_ENV"];
const before = ENV.map((name) => [name, process.env[name]] as const);
const opened: IncomingMessage[] = [];

afterEach(() => {
  for (const req of opened.splice(0)) req.socket.emit("close");
  for (const [name, value] of before) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function upgrade(remoteAddress: string): IncomingMessage {
  const req = { headers: {}, socket: Object.assign(new EventEmitter(), { remoteAddress }) } as unknown as IncomingMessage;
  opened.push(req);
  return req;
}

test("an address's places are for handshakes: signing in or leaving gives one back, once", async () => {
  process.env.MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP = "2";
  const refused = await scraped("socket_cap_refusals_total", { cap: "address" });
  const [first, second] = [upgrade("203.0.113.7"), upgrade("203.0.113.7")];
  assert.ok(admitSocket(first) && admitSocket(second));
  assert.equal(admitSocket(upgrade("203.0.113.7")), false);
  assert.equal((await scraped("socket_cap_refusals_total", { cap: "address" })) - refused, 1);
  assert.ok(admitSocket(upgrade("203.0.113.8")), "one address's crowd refused another's");

  socketAuthenticated(first);
  first.socket.emit("close");
  assert.ok(admitSocket(upgrade("203.0.113.7")));
  assert.equal(admitSocket(upgrade("203.0.113.7")), false, "one connection gave back two places");
});

test("the instance's cap counts signed-in sockets too, until they close", async () => {
  process.env.MURLAN_MAX_SOCKETS = "1";
  const player = upgrade("203.0.113.7");
  assert.ok(admitSocket(player));
  socketAuthenticated(player);
  assert.equal(await scraped("websockets_open"), 1);
  assert.equal(admitSocket(upgrade("203.0.113.8")), false);
  player.socket.emit("close");
  assert.ok(admitSocket(upgrade("203.0.113.8")));
});

test("an upgrade's address is the one Express gives a request, a forged hop included", async (t) => {
  const app = express();
  app.use((req, res) => void res.json([req.ip, clientAddress(req)]));
  const { request, close } = await served(app);
  t.after(close);
  // What the proxies deliver: the client, then every proxy but the one connected to us.
  const delivered = ["203.0.113.7", ...Array<string>(runtime.proxyHops - 1).fill("192.0.2.1")].join(", ");
  for (const environment of ["production", "test"] as const) {
    process.env.NODE_ENV = environment;
    app.set("trust proxy", trustProxySetting());
    for (const forwarded of [undefined, delivered, `198.51.100.1, ${delivered}`]) {
      const res = await request("/", { headers: forwarded ? { "x-forwarded-for": forwarded } : {} });
      const [express_, ours] = JSON.parse(res.body.toString()) as string[];
      assert.equal(ours, express_, `${environment}: ${forwarded}`);
      if (forwarded && environment === "production") assert.equal(ours, "203.0.113.7");
    }
  }
});
