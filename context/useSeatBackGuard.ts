import { useBackGuard } from "@/lib/useBackGuard";
import { useSessionReplaced } from "./SocketContext";

/** `useBackGuard` for a seat held here. One the account's other session holds is not left by leaving this screen. */
export function useSeatBackGuard(active: boolean, onBackPressed: () => void): void {
  const { replaced } = useSessionReplaced();
  useBackGuard(active && !replaced, onBackPressed);
}
