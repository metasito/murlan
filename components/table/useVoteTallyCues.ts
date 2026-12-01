import { useEffect, useRef } from "react";
import { event, type Moment } from "@/lib/device/feedback";

export type VoteTally = { votes: number; total: number; voted: boolean };

/** The room filling is heard however the last vote came; any other seat's vote is a seat filling; the viewer's own, short of the last, is their own haptic's. */
export function voteTallyMoment(was: VoteTally, now: VoteTally): Moment | null {
  if (now.votes >= now.total && was.votes < now.total) return { kind: "roomFull" };
  const others = now.votes - was.votes - (now.voted && !was.voted ? 1 : 0);
  return others > 0 ? { kind: "seatFill" } : null;
}

export function useVoteTallyCues(tally: VoteTally | undefined): void {
  const seen = useRef(tally);
  useEffect(() => {
    const was = seen.current;
    seen.current = tally;
    const moment = was && tally ? voteTallyMoment(was, tally) : null;
    if (moment) event([moment]);
  }, [tally]);
}
