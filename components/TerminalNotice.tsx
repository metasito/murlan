import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { BackdropFade, SLAB_FADE_H } from "@/components/BackdropFade";
import type { Mood } from "@/components/parts/Eyes";
import { FRAME_TALL } from "@/components/parts/Frame";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { Room } from "@/components/parts/Room";
import { roomCloth } from "@/components/parts/roomCloth";
import { useOrientedWindow } from "@/lib/device/orientation";
import { MenuButton } from "@/components/MenuButton";
import { NEUTRAL_ROOM } from "@/components/roomMode";
import { useMoreBelow } from "@/components/useMoreBelow";
import { FontSize, Spacing, Type } from "@/lib/theme";

type NoticeAction = {
  label: string;
  onPress: () => void;
  hint?: string;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
};

/** The figure's share of the window's height beside the words and over them, and its widest. */
const FACE = { beside: 0.6, over: 0.3, w: 190 };
const TOLD_W = 380;

/**
 * The one shape of a screen the player cannot continue past: the jester, and
 * beside or under them a title, what happened, a full-width way forward and
 * optionally a quieter way out. It is a room of its own and opaque, so nothing behind it reads as live.
 */
export function TerminalNotice({
  title,
  body,
  mood,
  primary,
  secondary,
}: {
  title: string;
  body: string;
  mood?: Mood;
  primary?: NoticeAction;
  secondary?: NoticeAction;
}) {
  const { width, height } = useOrientedWindow();
  const { hasMore, scroller } = useMoreBelow(SLAB_FADE_H, { head: false });
  const lying = width > height;
  const words = lying && styles.wordsBeside;
  return (
    <View style={styles.root}>
    <Room mode={NEUTRAL_ROOM} />
    <ScrollView
      contentContainerStyle={[styles.scroll, { paddingTop: roomCloth({ width, height }).y + Spacing.xs }]}
      accessibilityViewIsModal
      accessibilityRole="alert"
      {...scroller}
    >
      <View style={[styles.content, lying && styles.contentLying]}>
        <Portrait name={JESTER} mood={mood} w={Math.min(FACE.w, (height * (lying ? FACE.beside : FACE.over)) / FRAME_TALL)} />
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
    {hasMore && <BackdropFade testID="more-below" style={styles.moreBelow} />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, width: "100%" },
  moreBelow: { position: "absolute", left: 0, right: 0, bottom: 0, height: SLAB_FADE_H },
  scroll: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  content: { alignItems: "center", gap: Spacing.lg, width: "100%" },
  contentLying: { flexDirection: "row", justifyContent: "center", gap: Spacing.xl },
  told: { width: "100%", maxWidth: TOLD_W, gap: Spacing.sm },
  toldBeside: { flexShrink: 1 },
  wordsBeside: { textAlign: "left" },
  title: { ...Type.title, textAlign: "center" },
  body: { ...Type.body, fontSize: FontSize.md, color: Type.title.color, textAlign: "center", lineHeight: 22 },
  actions: { width: "100%", marginTop: Spacing.md, gap: Spacing.xs },
});
