import type { StateOrder } from "./protocol.ts";

/** The order a state or a turn deadline takes its place in, or null for a server that sends none. */
export function orderOf(message: object): StateOrder | null {
  const { roomId, epoch, seq } = message as Partial<Record<keyof StateOrder, unknown>>;
  return typeof roomId === "string" && typeof epoch === "number" && typeof seq === "number" ? { roomId, epoch, seq } : null;
}

/** Whether a state arriving now goes over `last`, the last one taken for its table (`StateOrder`). */
export function supersedes(next: StateOrder | null, last: StateOrder | null): boolean {
  if (!next || !last || next.roomId !== last.roomId) return true;
  return next.epoch > last.epoch || (next.epoch === last.epoch && next.seq > last.seq);
}
