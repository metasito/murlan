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
