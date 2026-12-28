import { useEffect, useRef } from "react";
import { chunk } from "@/lib/chunk";
import { keepAwakeChunk } from "./keepAwakeChunk";
import type { LiveMatchAwake } from "./keepAwakeShared";

// The pump is fetched at idle time, not with the first load: the first
// screen is a menu, and only a live table asks the browser to stay awake.
// Until it lands there is nothing to hold, and a download that fails
// leaves the match to play on, as a refused wake lock does.
const pump = chunk(keepAwakeChunk);

export function useLiveMatchAwake(live: boolean): void {
  const wanted = useRef(live);
  const held = useRef<LiveMatchAwake | null>(null);
  useEffect(() => {
    wanted.current = live;
    held.current?.set(live);
  }, [live]);
  useEffect(() => {
    let gone = false;
    pump.load().then(
      ({ browserLiveMatchAwake }) => {
        if (gone) return;
        held.current = browserLiveMatchAwake();
        held.current.set(wanted.current);
      },
      () => {}
    );
    return () => {
      gone = true;
      held.current?.dispose();
      held.current = null;
    };
  }, []);
}
