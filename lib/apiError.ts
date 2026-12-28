import type { FieldRefusals } from "@/shared/http";
import { translateServerPayload, type ServerPayload } from "./i18n";

/**
 * A refused request, with the server's own answer still attached.
 *
 * Here rather than beside the fetch client: a screen that only needs to say
 * what went wrong would otherwise import `expo/fetch` through it.
 */
export class ApiError extends Error {
  readonly status: number;
  /** The parsed JSON body, or `null` when the server sent something else. */
  readonly payload: ServerPayload | null;
  /** …and the raw text, for the cases that are not JSON at all. */
  readonly body: string;

  // Fields assigned rather than declared as constructor parameters: Node's
  // type stripping refuses a parameter property, and this file is read by the
  // node test runner (tests/ui-rules/renameCopy.test.ts).
  constructor(status: number, payload: ServerPayload | null, body: string) {
    super(`${status}: ${body}`);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
    this.body = body;
  }
}

/** A proxy's own answers for a server it cannot reach. */
const GATEWAY = new Set([502, 503, 504]);

export function parseServerPayload(body: string): ServerPayload | null {
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === "object" ? (parsed as ServerPayload) : null;
  } catch {
    return null;
  }
}

/** Whether nobody answered: nothing came back, or what stands before the server said so in its place. */
export function unanswered(e: unknown): boolean {
  return !(e instanceof ApiError) || (e.payload === null && GATEWAY.has(e.status));
}

/**
 * What to show a player for a request that failed, in their language.
 *
 * `fallback` is what they see when the failure was not the server answering —
 * a dropped connection, a proxy's HTML error page — so it is per-caller rather
 * than one generic sentence.
 */
export function serverErrorMessage(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback;
  if (e.payload) return translateServerPayload(e.payload);
  return e.body || fallback;
}

/** The refused fields the server named, by request-body key, each with its sentence in the player's language. */
export function serverFieldErrors(e: unknown): Record<string, string> {
  const fields = e instanceof ApiError ? (e.payload as FieldRefusals | null)?.fields : undefined;
  return Object.fromEntries(Object.entries(fields ?? {}).map(([field, refused]) => [field, translateServerPayload(refused)]));
}
