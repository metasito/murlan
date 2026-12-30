// The medals come with the screens behind home, whose profile draws the same ones (docs/engineering/BUNDLE.md).
import { createElement, Fragment, type ComponentProps } from "react";
import { innerChunk } from "@/components/menuChunks";
import { chunk, useChunk } from "@/lib/chunk";
import type * as Medals from "./medalsWon";

const medals = chunk(async () => (await innerChunk()).tableMedals);

/** Nothing until they are in: arriving late they strike late, and a result without them has no gap. */
export function MedalsWon(props: ComponentProps<typeof Medals.MedalsWon>) {
  const { loaded } = useChunk(medals);
  return loaded ? createElement(loaded.MedalsWon, props) : createElement(Fragment);
}
