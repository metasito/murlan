import { View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { Colors, Radius } from "@/lib/theme";

/** Who is online, as a plain disc: a status mark has no stroke to weigh, so it sits off the icon scale. */
export function PresenceDot({ size, online, style, testID }: { size: number; online: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View
      testID={testID}
      style={[{ width: size, height: size, borderRadius: Radius.full, backgroundColor: online ? Colors.success : Colors.textMuted }, style]}
    />
  );
}
