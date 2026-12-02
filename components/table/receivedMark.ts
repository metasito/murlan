import { useEffect, useReducer } from "react";

type Mark = { id: string; round: number; seq: number; live: boolean };
type Input = { receivedId?: string; round: number; moveSeq: number; ownPlay: boolean };

function next(prev: Mark | null, { receivedId, round, moveSeq, ownPlay }: Input): Mark | null {
  if (receivedId !== undefined && (prev?.id !== receivedId || prev.round !== round)) return { id: receivedId, round, seq: moveSeq, live: true };
  if (prev?.live && ownPlay && moveSeq > prev.seq) return { ...prev, live: false };
  return prev;
}

/** The card the exchange handed this seat, while the viewer has made no play of their own since. */
export function useReceivedMark(input: Input): string | null {
  const [mark, advance] = useReducer(next, null);
  const { receivedId, round, moveSeq, ownPlay } = input;
  useEffect(() => advance({ receivedId, round, moveSeq, ownPlay }), [receivedId, round, moveSeq, ownPlay]);
  const played = mark !== null && ownPlay && moveSeq > mark.seq;
  return mark?.live && !played && mark.round === round ? mark.id : null;
}
