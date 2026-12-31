import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { markTutorialSeen } from "@/lib/tutorialSeen";

/** Whoever has played a match to its end has learnt the game, and is offered no tutorial of it. */
export function useMatchTeaches(over: boolean): void {
  const { user } = useAuth();
  const id = user?.id ?? null;
  const told = Boolean(user?.tutorialSeenAt);
  useEffect(() => {
    if (over && !told) void markTutorialSeen(id);
  }, [over, told, id]);
}
