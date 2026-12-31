import { useEffect, useRef } from "react";
import { router, useSegments } from "expo-router";
import { useInvites } from "./SocketContext";
import { useOnlineConnection, useOnlineRoom } from "./onlineGameHooks";
import { goHome } from "@/lib/goHome";
import { readTableHandles } from "@/lib/tableHandles";
import { toTable } from "@/components/rooms/flightPlan";
import { NO_TABLE, opensTable, inviteNavigation, navigationFor, onlineRouteOf, type Navigation, type OnlineFacts, type OnlineRoute } from "./onlineRouting";

function follow(navigation: Navigation): void {
  if (navigation?.kind === "home") goHome();
  // A table is too much to make in one frame: as a transition it is made in slices, and what lies under it goes on moving.
  else if (navigation && opensTable(navigation)) router[navigation.kind](navigation.to, { inTransition: true });
  else if (navigation) router[navigation.kind](navigation.to);
}

/** Longer than a navigation away from a table just given up takes to land. */
const LANDING_MS = 800;

/** Mounted once, inside `OnlineGameProvider`, in `app/(online)/_layout.tsx`: screens only render. */
export function useOnlineRouting(): void {
  const { room, hasGame, isSpectator, toMenu, entrySource, joinRoom } = useOnlineRoom();
  const { connected, rejoinFailed, clearRejoinFailed } = useOnlineConnection();
  const { accepted: acceptedInvite, clearAccepted: clearAcceptedInvite, accept: acceptInvite, openWith } = useInvites();
  const here = onlineRouteOf(useSegments());

  const roomId = room?.roomId ?? null;
  // `left` is the place a navigation was sent from: `useSegments` still names it until the
  // router lands, and judging that stale place again would send the player off it twice.
  // What changes meanwhile is judged on landing, against the facts the navigation left with.
  const seen = useRef<{ facts: OnlineFacts; here: OnlineRoute; left: OnlineRoute | null }>({
    facts: NO_TABLE,
    here: "other",
    left: null,
  });

  // A table is opened once its room has cleared, and by then its facts may be others or the player elsewhere.
  const now = useRef<{ facts: OnlineFacts; here: OnlineRoute | null }>({ facts: NO_TABLE, here: null });
  useEffect(() => () => void (now.current.here = null), []);

  useEffect(() => {
    const next: OnlineFacts = {
      roomId,
      hasGame,
      isSpectator: Boolean(isSpectator),
      rejoinFailed: Boolean(rejoinFailed),
      toMenu,
    };
    now.current = { facts: next, here };
    const { facts: prev, here: was, left } = seen.current;
    if (was === here && sameFacts(prev, next)) return;
    if (left === here) return;

    const navigation = navigationFor(prev, next, here, entrySource);
    seen.current = { facts: next, here, left: navigation ? here : null };
    const go = (facts: OnlineFacts, to: Navigation) => {
      follow(to);
      if (facts.rejoinFailed) clearRejoinFailed();
    };
    if (!opensTable(navigation)) {
      go(next, navigation);
      return;
    }
    toTable(() => {
      const { facts, here: at } = now.current;
      if (at !== here) return;
      const judged = sameFacts(next, facts) ? navigation : navigationFor(prev, facts, here, entrySource);
      seen.current = { facts, here, left: judged ? here : null };
      go(facts, judged);
    });
  }, [roomId, hasGame, isSpectator, rejoinFailed, toMenu, here, entrySource, clearRejoinFailed]);

  // The browser's own way forward leads to the table again after it was left: with nothing kept to come back to, nothing is coming.
  const empty = here === "game" && !roomId && !hasGame;
  useEffect(() => {
    if (!empty) return;
    let still = true;
    const asked = setTimeout(() => {
      void readTableHandles().then(
        (kept) => {
          if (still && !kept.roomId && !kept.waitingCode && !kept.watchedCode) goHome();
        },
        () => {}
      );
    }, LANDING_MS);
    return () => {
      still = false;
      clearTimeout(asked);
    };
  }, [empty]);

  useEffect(() => {
    openWith((code) => {
      const navigation = inviteNavigation({ roomId, hasGame }, here);
      follow(navigation);
      acceptInvite(code);
    });
    return () => openWith(null);
  }, [openWith, acceptInvite, roomId, hasGame, here]);

  // Held until the socket is up: `joinRoom` emits, and an emit on a socket that has not
  // connected is dropped without a word. Accepted stays set until the join's answer, which
  // is what a screen reads as "joining": a room it already holds changes no room fact.
  const joining = useRef<string | null>(null);
  useEffect(() => {
    if (!acceptedInvite || !connected || joining.current === acceptedInvite) return;
    const code = acceptedInvite;
    joining.current = code;
    void joinRoom(code).then(() => {
      if (joining.current === code) joining.current = null;
      clearAcceptedInvite(code);
    });
  }, [acceptedInvite, connected, clearAcceptedInvite, joinRoom]);
}

function sameFacts(a: OnlineFacts, b: OnlineFacts): boolean {
  return (
    a.roomId === b.roomId &&
    a.hasGame === b.hasGame &&
    a.isSpectator === b.isSpectator &&
    a.rejoinFailed === b.rejoinFailed &&
    a.toMenu === b.toMenu
  );
}
