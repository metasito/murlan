import { ROOM_CODE_LENGTH } from "../shared/roomCode.ts";

const CODE = new RegExp(`^[A-Z0-9]{${ROOM_CODE_LENGTH}}$`);
const JOIN_LINK = /^(?:murlan:\/\/|https?:\/\/[^/]+\/|\/)?join\/([^/?#]*)\/?(?:[?#].*)?$/i;

export function joinCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const upper = code.trim().toUpperCase();
  return CODE.test(upper) ? upper : null;
}

/** The single route a join link and a tapped invite push both open: app/join/[code].tsx. */
export function joinRouteFor(code: unknown): string | null {
  const valid = joinCode(code);
  return valid && `/join/${valid}`;
}

export function joinUrl(origin: string, code: unknown): string | null {
  const route = joinRouteFor(code);
  return route && origin.replace(/\/+$/, "") + route;
}

export function systemPath(path: string): string {
  const match = JOIN_LINK.exec(path);
  return (match && joinRouteFor(match[1])) ?? "/";
}
