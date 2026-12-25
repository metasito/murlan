import type { GameSocket } from "../../server/socket/socketTypes.ts";

type Listener = (...args: unknown[]) => void;

/** One player's connection: `send` delivers an intent and resolves to its ack, `emitted` is what the socket was told. */
export function fakeSocket(id: string, userId: string, data: Record<string, unknown> = {}) {
  const handlers = new Map<string, Listener>();
  const emitted: { event: string; payload: unknown }[] = [];
  const socket = {
    id,
    data: { userId, ...data },
    on: (event: string, listener: Listener) => handlers.set(event, listener),
    emit: (event: string, payload: unknown) => emitted.push({ event, payload }),
  } as unknown as GameSocket;
  const deliver = (event: string, body: unknown, ack: (reply: unknown) => void) => handlers.get(event)!(body, ack);
  const send = (event: string, body?: unknown) => new Promise<unknown>((resolve) => deliver(event, body, resolve));
  return { socket, emitted, deliver, send };
}
