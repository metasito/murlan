import React, { useEffect, useState } from "react";
import { figuresAt, guestAt } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { Hold } from "@/lib/theme";

/** The device goes from hand to hand as one card: whoever had it is on its face, and it turns over to who it goes to. */
export function HandOffCard({ names, from, to, w }: { names: readonly string[]; from: number; to: number; w: number }) {
  const [seat, setSeat] = useState(from);
  useEffect(() => {
    const seen = setTimeout(() => setSeat(to), Hold.glance);
    return () => clearTimeout(seen);
  }, [to]);
  return <Portrait name={names[seat]} look={figuresAt(names.map(guestAt))[seat]} w={w} />;
}
