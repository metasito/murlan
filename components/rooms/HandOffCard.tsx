import React from "react";
import { figuresAt, guestAt } from "@/components/parts/figureModel";
import { NONE_CHOSEN } from "@/shared/figure";
import { Portrait } from "@/components/parts/Portrait";

/** Whom the device goes to: at the next pass the same card turns over to the next. */
export function HandOffCard({ names, to, w }: { names: readonly string[]; to: number; w: number }) {
  return <Portrait name={names[to]} look={figuresAt(names.map(guestAt), NONE_CHOSEN)[to]} w={w} />;
}
