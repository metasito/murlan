// Game Center only receives what the server says (issue #2418): nothing is worked out here, and nothing is read back.
import { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Query } from "@tanstack/react-query";
import { queryKey, useApi } from "@/lib/queries";
import { GAME_CENTER_SENDERS_KEY } from "@/lib/storageKeys";
import gameCenter from "@/modules/murlan-game-center";

/** What App Store Connect calls the leaderboard and, with an achievement's own id after the prefix, each achievement. */
const PREFIX = "com.metasito.murlan.";
const LEADERBOARD = `${PREFIX}rating`;

/**
 * Whether this account is the one that sends to this Game Center player: the first that had something to send.
 * What is sent cannot be taken back, so a second account on a shared phone sends nothing.
 */
async function sends(userId: string, player: string): Promise<boolean> {
  const senders = JSON.parse((await AsyncStorage.getItem(GAME_CENTER_SENDERS_KEY)) ?? "{}") as Record<string, string>;
  if (senders[player] === undefined) {
    senders[player] = userId;
    await AsyncStorage.setItem(GAME_CENTER_SENDERS_KEY, JSON.stringify(senders));
  }
  return senders[player] === userId;
}

/** After the account is deleted: whoever signs up next on this phone may send in its place. */
export async function forgetGameCenterSender(userId: string): Promise<void> {
  const senders = JSON.parse((await AsyncStorage.getItem(GAME_CENTER_SENDERS_KEY)) ?? "{}") as Record<string, string>;
  const kept = Object.entries(senders).filter(([, sender]) => sender !== userId);
  await AsyncStorage.setItem(GAME_CENTER_SENDERS_KEY, JSON.stringify(Object.fromEntries(kept)));
}

/** Reads what a finished round has made stale, and otherwise only listens to what a screen has read. */
const afterRound = { enabled: (query: Pick<Query, "state">) => query.state.isInvalidated };

/** Sends the account's rating and achievements as they arrive. Mount only where the module exists, one per account. */
export function GameCenterSync({ userId }: { userId: string }) {
  const [player, setPlayer] = useState<string | null>(null);
  const me = useApi(queryKey("ratings/me"), afterRound).data;
  const achievements = useApi(queryKey("stats/achievements"), afterRound).data;
  const rating = me && !me.provisional ? me.rating : undefined;
  const reported = useRef(new Set<string>());

  useEffect(() => {
    const heard = gameCenter!.addListener("onPlayer", ({ id }) => {
      reported.current = new Set();
      setPlayer(id);
    });
    gameCenter!.authenticate().catch(() => {});
    return () => heard.remove();
  }, []);

  useEffect(() => {
    if (!player || rating === undefined) return;
    void (async () => {
      if (await sends(userId, player)) await gameCenter!.submitScore(rating, LEADERBOARD);
    })().catch(() => {});
  }, [player, userId, rating]);

  useEffect(() => {
    const ids = (achievements ?? []).filter(({ id, unlocked }) => unlocked && !reported.current.has(id)).map(({ id }) => id);
    if (!player || ids.length === 0) return;
    void (async () => {
      if (!(await sends(userId, player))) return;
      await gameCenter!.reportAchievements(ids.map((id) => PREFIX + id));
      ids.forEach((id) => reported.current.add(id));
    })().catch(() => {});
  }, [player, userId, achievements]);

  return null;
}
