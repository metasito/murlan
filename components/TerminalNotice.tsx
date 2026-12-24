import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import { JESTER } from "@/components/parts/figureModel";
import { useIsLandscape } from "@/lib/device/orientation";
import { MenuButton } from "@/components/MenuButton";
import { NEUTRAL_ROOM } from "@/components/roomMode";
import { Colors, Menu, Spacing, Type, withAlpha } from "@/lib/theme";

type NoticeAction = {
  label: string;
  onPress: () => void;
  hint?: string;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
};

const JESTER_MEDAL = 72;
const JESTER_BESIDE = 132;
const CONTENT_MAX_W = 420;

/**
 * The one shape of a screen the player cannot continue past: the jester, and
 * beside or under them a title, what happened, a full-width way forward and
 * optionally a quieter way out. Opaque, so nothing behind it reads as live, and drawn without the room's
 * picture, as it is also what a crash is shown on.
 */
export function TerminalNotice({
  title,
  body,
  primary,
  secondary,
}: {
  title: string;
  body: string;
  primary?: NoticeAction;
  secondary?: NoticeAction;
}) {
  const lying = useIsLandscape();
  const words = lying && styles.wordsBeside;
  return (
    <View style={styles.root}>
    <LinearGradient colors={Menu.room[NEUTRAL_ROOM]} style={StyleSheet.absoluteFill} />
    <View style={[StyleSheet.absoluteFill, styles.quiet]} />
    <ScrollView
      contentContainerStyle={styles.scroll}
      accessibilityViewIsModal
      accessibilityRole="alert"
    >
      <View style={[styles.content, lying && styles.contentLying]}>
        <Figure name={JESTER} size={lying ? JESTER_BESIDE : JESTER_MEDAL} style={{ marginTop: (lying ? JESTER_BESIDE : JESTER_MEDAL) * FIGURE_OVER_MEDAL }} />
        <View style={[styles.told, lying && styles.toldBeside]}>
          <Text style={[styles.title, words]}>{title}</Text>
          <Text style={[styles.body, words]}>{body}</Text>
          <View style={styles.actions}>
            {primary ? (
              <MenuButton
                label={primary.label}
                onPress={primary.onPress}
                variant="primary"
                loading={primary.loading}
                disabled={primary.disabled}
                hint={primary.hint}
                icon={primary.loading ? undefined : primary.icon}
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
      </View>
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, width: "100%" },
  quiet: { backgroundColor: withAlpha(Menu.shade, Menu.quiet) },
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
  contentLying: { flexDirection: "row", gap: Spacing.xl, maxWidth: CONTENT_MAX_W + JESTER_BESIDE + Spacing.xl },
  told: { width: "100%", gap: Spacing.md },
  toldBeside: { flex: 1, width: "auto" },
  wordsBeside: { textAlign: "left" },
  title: { ...Type.title, color: Colors.headingText, textAlign: "center" },
  body: { ...Type.body, color: Colors.textSecondary, textAlign: "center", lineHeight: 22 },
  actions: { width: "100%", marginTop: Spacing.md, gap: Spacing.xs },
});
