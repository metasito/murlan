import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";
import { Colors, IconSize } from "@/lib/theme";

export const VOTED_INK = Colors.accentText;

/** The check a vote wears once cast. The glyph name stays a literal here: the icon-subset resolver follows no imported constant. */
export function VoteCheck({ scale, testID }: { scale: number; testID?: string } & ReturnType<typeof a11yHidden>) {
  return <Ionicons testID={testID} name="checkmark-circle-outline" size={IconSize.s * scale} color={VOTED_INK} {...a11yHidden()} />;
}
