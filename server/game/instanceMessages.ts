// Everything one instance sends another. Types only, so the pin reads what the senders are held to
// (tests/server/storedShapeVersions.test.ts).
//
// A release runs beside the one before it (ADR-0032), so each must read what the other sends: add
// optional fields and new kinds only, never rename or remeaning one. The previous release ignores
// an unknown field and drops an unknown kind or delivery item.
import type { Outcome } from "../shared/refusal.ts";
import type { TableAction } from "./tableActions.ts";

/** Bumped with any change below, once it is decided the previous release still copes. */
export const INSTANCE_PROTOCOL_VERSION = 1;

/** One thing to hand a user connected to the receiving instance. Event payloads are the wire's to pin. */
export type DeliveryItem =
  | { t: "emit"; u: string[]; e: string; a: unknown }
  | { t: "state"; u: string; s: unknown; r: boolean; asked?: boolean };

/** What goes to one instance's inbox. */
export type PeerMessage =
  | { kind: "deliver"; from: string; items: DeliveryItem[] }
  | { kind: "state-nack"; roomId: string; userId: string }
  | { kind: "table-ask"; from: string; ask: string; action: TableAction }
  | { kind: "table-answer"; ask: string; outcome: Outcome }
  | { kind: "table-hand-off"; from: string; ask: string; action: TableAction }
  | { kind: "table-hand-off-answer"; ask: string; claimed: boolean }
  | { kind: "stop-spectating"; userId: string };

export type Eviction = { userId: string; keepSocketId: string; connectedAt: number };
export type Revocation = { userId: string; at: number; only?: string; except?: string };

/** What goes to every instance through the adapter's `serverSideEmit`. */
export type InstanceBroadcasts = {
  "murlan:evict-session": Eviction;
  "murlan:revoke-sockets": Revocation;
  "murlan:adapter-heartbeat": string;
  "murlan:adapter-leaving": string;
};
