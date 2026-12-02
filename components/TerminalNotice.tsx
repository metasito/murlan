import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { MenuButton } from "@/components/MenuButton";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Radius, Shadow, Spacing, Type } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

type NoticeAction = {
  label: string;
  onPress: () => void;
  hint?: string;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
};

const DISC = 84;
const GLYPH = 40;
const ACTION_ICON = 18;
const CONTENT_MAX_W = 420;

/**
 * The one shape of a screen the player cannot continue past: a gold disc, a
 * title, what happened, a full-width way forward and optionally a quieter way
 * out. Opaque, so nothing behind it reads as live.
 */
export function TerminalNotice({
  icon,
  title,
  body,
  primary,
  secondary,
}: {
  icon: IconName;
  title: string;
  body: string;
  primary?: NoticeAction;
  secondary?: NoticeAction;
}) {
  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      accessibilityViewIsModal
      accessibilityRole="alert"
    >
      <View style={styles.content}>
        <View style={styles.disc}>
          <Ionicons name={icon} size={GLYPH} color={Colors.gold} {...a11yHidden()} />
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
        <View style={styles.actions}>
          {primary ? (
            <MenuButton
              label={primary.label}
              onPress={primary.onPress}
              variant="primary"
              loading={primary.loading}
              disabled={primary.disabled}
              hint={primary.hint}
              icon={
                primary.icon && !primary.loading ? (
                  <Ionicons name={primary.icon} size={ACTION_ICON} color={Colors.bg} {...a11yHidden()} />
                ) : undefined
              }
            />
          ) : null}
          {secondary ? (
            <MenuButton
              label={secondary.label}
              onPress={secondary.onPress}
              variant="ghost"
              disabled={secondary.disabled}
              hint={secondary.hint}
            />
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, width: "100%", backgroundColor: Colors.bg },
  scroll: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.lg,
  },
  content: {
    alignItems: "center",
    gap: Spacing.md,
    width: "100%",
    maxWidth: CONTENT_MAX_W,
  },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgSurface,
    borderWidth: 1.5,
    borderColor: Colors.goldMuted,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
    ...Shadow.button,
  },
  title: { ...Type.title, color: Colors.gold, textAlign: "center" },
  body: { ...Type.body, color: Colors.textSecondary, textAlign: "center", lineHeight: 22 },
  actions: { width: "100%", marginTop: Spacing.md, gap: Spacing.xs },
});
