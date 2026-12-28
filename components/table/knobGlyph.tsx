import type { ComponentProps } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";

/** A rail knob's glyph is this share of its touch target, which the table's scale sizes, so it is off the icon scale on purpose. */
export const KNOB_GLYPH = 0.45;

export function KnobGlyph({ name, knob, color }: { name: ComponentProps<typeof Ionicons>["name"]; knob: number; color: string }) {
  return <Ionicons name={name} size={knob * KNOB_GLYPH} color={color} {...a11yHidden()} />;
}
