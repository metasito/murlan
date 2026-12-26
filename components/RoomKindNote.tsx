import { View, Text, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { t } from "@/lib/i18n";
import { Font, IconSize, Menu, Spacing } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";

const SIZE = { full: 16, least: 14 };

type RoomVisibility = "public" | "private";

const COPY = {
  private: { icon: "lock-closed-outline", body: "room.kindPrivateBody" },
  public: { icon: "globe-outline", body: "room.kindPublicBody" },
} as const;

/**
 * Who can reach this room, said out loud.
 *
 * An unrecognised visibility renders nothing. The alternative is defaulting to
 * one of the two, which states the opposite of the truth half the time — about
 * the one thing a host is reading this to find out.
 */
export function RoomKindNote({ visibility, k = 1 }: { visibility: RoomVisibility; /** How large the room is drawn. */ k?: number }) {
  const copy = COPY[visibility];
  if (!copy) return null;
  const fontSize = Math.max(SIZE.least, SIZE.full * k);

  return (
    <View style={styles.note}>
      <Ionicons name={copy.icon} size={IconSize.s} color={Menu.line} {...a11yHidden()} />
      <Text style={[styles.body, { fontSize }]}>{t(copy.body)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
  },
  body: { fontFamily: Font.textStrong, color: Menu.line, flexShrink: 1 },
});
