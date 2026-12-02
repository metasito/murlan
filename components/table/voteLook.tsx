import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";
import { Colors } from "@/lib/theme";

export const VOTED_INK = Colors.goldLit;

/** The check a vote wears once cast. The glyph name stays a literal here: the icon-subset resolver follows no imported constant. */
export function VoteCheck({ size, testID, ...hidden }: { size: number; testID?: string } & ReturnType<typeof a11yHidden>) {
  return <Ionicons testID={testID} name="checkmark-circle-outline" size={size} color={VOTED_INK} {...a11yHidden()} {...hidden} />;
}
