import type { IncomingMessage } from "node:http";
import type { Socket as TcpSocket } from "node:net";
import { ipKeyGenerator } from "express-rate-limit";
import { Counter, Gauge } from "@prometheus-io/client";
import { clientAddress } from "../http/cors.ts";

type Env = Record<string, string | undefined>;

function capFrom(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive integer, got ${JSON.stringify(raw)}`);
  return parsed;
}

/**
 * The per-address cap counts only websockets nobody has signed in on yet, so a mobile carrier's
 * whole NAT shares it for the moment each handshake takes, never for the length of a game.
 */
export function socketCaps(env: Env = process.env): { instance: number; unauthenticatedPerAddress: number } {
  return {
    instance: capFrom("MURLAN_MAX_SOCKETS", env.MURLAN_MAX_SOCKETS, 4_000),
    unauthenticatedPerAddress: capFrom(
      "MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP",
      env.MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP,
      300
    ),
  };
}

const refusals = new Counter({
  name: "socket_cap_refusals_total",
  help: "Websocket upgrades refused at a cap: `instance` for this instance's sockets, `address` for one address's unauthenticated ones",
  labelNames: ["cap"],
});
for (const cap of ["instance", "address"]) refusals.inc({ cap }, 0);

/** Open websockets, by their TCP connection; the value is the address still counted as unauthenticated. */
const open = new Map<TcpSocket, string | null>();
const unauthenticated = new Map<string, number>();

new Gauge({
  name: "websockets_open",
  help: "Websockets open on this instance, signed in or not",
  collect() {
    this.set(open.size);
  },
});

/** Takes a place for this upgrade until its connection closes, or refuses it one. */
export function admitSocket(req: IncomingMessage): boolean {
  const caps = socketCaps();
  if (open.size >= caps.instance) {
    refusals.inc({ cap: "instance" });
    return false;
  }
  const address = ipKeyGenerator(clientAddress(req));
  const waiting = unauthenticated.get(address) ?? 0;
  if (waiting >= caps.unauthenticatedPerAddress) {
    refusals.inc({ cap: "address" });
    return false;
  }
  unauthenticated.set(address, waiting + 1);
  open.set(req.socket, address);
  req.socket.once("close", () => {
    socketAuthenticated(req);
    open.delete(req.socket);
  });
  return true;
}

/** This connection's handshake is over, so its address gets the place back. */
export function socketAuthenticated(req: IncomingMessage): void {
  const address = open.get(req.socket);
  if (!address) return;
  open.set(req.socket, null);
  const left = unauthenticated.get(address)! - 1;
  if (left > 0) unauthenticated.set(address, left);
  else unauthenticated.delete(address);
}
