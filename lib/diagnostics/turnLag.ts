// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { TurnDeadline } from "../../shared/protocol.ts";

export interface TurnWindow {
  key: string;
  endsAt: number;
}

/** The chip's window once `deadline` arrives at `at`; it restarts on the key the chip's own countdown keys on (`app/(online)/game.tsx`, `useCountdown`). */
export function windowAfter(prev: TurnWindow | undefined, deadline: TurnDeadline, at: number): TurnWindow {
  const key = `${deadline.turnDeadlineMs ?? ""}|${deadline.turnSecondsRemaining}`;
  return prev?.key === key ? prev : { key, endsAt: at + deadline.turnSecondsRemaining * 1000 };
}

/** What the chip still shows at `at`, which is how late it runs when `at` is when the server's own move for that turn landed. */
export function chipLateMs(window: TurnWindow, at: number): number {
  return window.endsAt - at;
}

let windows = new Map<string, TurnWindow>();

/**
 * Each player's last window, by the name an AFK notice carries: the server publishes the
 * auto-pass's state, and with it the next turn's deadline, before the notice.
 */
export const turnLag = {
  deadline(table: { players: readonly { name: string }[]; currentTurnIndex: number } | null, deadline: TurnDeadline, at: number): void {
    const actor = table?.players[table.currentTurnIndex]?.name;
    if (actor !== undefined) windows.set(actor, windowAfter(windows.get(actor), deadline, at));
  },
  autoPassed(name: string, at: number): number | null {
    const window = windows.get(name);
    return window ? chipLateMs(window, at) : null;
  },
  forgetTable(): void {
    windows = new Map();
  },
};
