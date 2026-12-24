// What a panel shows when it has nothing to show: it is loading, it could not
// load, or there is genuinely nothing there.
import React from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import { JESTER } from "@/components/parts/figureModel";
import { MenuButton } from "@/components/MenuButton";
import { Colors, FontSize, IconSize, Radius, Spacing, Type } from "@/lib/theme";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";

const BODY_LINE_H = 19;
/** Holds the sentence to roughly two lines on a phone, so it reads as one thought. */
const BODY_MAX_W = 280;

const STATE_DISC = 52;
const JESTER_MEDAL = 56;
const LOADING_MIN_H = 96;

/** The one mark a failure opens with. */
function AlertDisc() {
  return (
    <View style={styles.disc} {...a11yHidden()}>
      <Ionicons name="alert-circle-outline" size={IconSize.l} color={Colors.dangerDim} {...a11yHidden()} />
    </View>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <View style={[styles.block, styles.loading]}>
      <ActivityIndicator color={Colors.accentText} accessibilityLabel={label} />
    </View>
  );
}

/**
 * A failure with a way out of it. Not grouped, unlike the other blocks in this
 * file: it holds a control, and a group holding a control seals that control
 * inside a leaf on iOS. Two shapes rather than one branching on `retry` — a
 * conditional group is a group the source scan cannot rule on.
 */
export function ErrorBlock({
  title,
  body,
  retry,
  stale = false,
}: {
  title: string;
  body?: string;
  retry: { label: string; a11yLabel: string; onPress: () => void };
  /** Older data is still on screen: say only that it could not refresh. */
  stale?: boolean;
}) {
  const { t } = useTranslation();
  if (stale) {
    return (
      <View style={styles.staleRow}>
        <Text style={styles.body}>{t("common.refreshFailed")}</Text>
        <MenuButton
          label={retry.label}
          onPress={retry.onPress}
          variant="ghost"
          size="sm"
          fullWidth={false}
          accessibilityLabel={retry.a11yLabel}
        />
      </View>
    );
  }
  return (
    <View style={styles.block}>
      <AlertDisc />
      <Text style={styles.title}>{title}</Text>
      {body !== undefined && <Text style={styles.body}>{body}</Text>}
      <MenuButton
        label={retry.label}
        onPress={retry.onPress}
        variant="secondary"
        size="sm"
        fullWidth={false}
        accessibilityLabel={retry.a11yLabel}
        icon={<Ionicons name="refresh-outline" size={IconSize.m} color={Colors.controlInk} />}
      />
    </View>
  );
}

/** A failure there is no way out of — a replay that will not parse. */
export function TerminalErrorBlock({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.block} {...a11yGroup(`${title}. ${body}`)}>
      <AlertDisc />
      <Text style={styles.title} {...a11yHidden()}>
        {title}
      </Text>
      <Text style={styles.body} {...a11yHidden()}>
        {body}
      </Text>
    </View>
  );
}

/** Nothing here yet: the jester says so, and says what would fill it. The one thing to do about it stands under it. */
export function EmptyBlock({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.block}>
      <View style={styles.words} {...a11yGroup(body ? `${title}. ${body}` : title)}>
        <Figure name={JESTER} size={JESTER_MEDAL} style={styles.jester} />
        <Text style={styles.title} {...a11yHidden()}>
          {title}
        </Text>
        {body !== undefined && (
          <Text style={styles.body} {...a11yHidden()}>
            {body}
          </Text>
        )}
      </View>
      {action && <MenuButton label={action.label} onPress={action.onPress} variant="secondary" size="sm" fullWidth={false} />}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { alignItems: "center", justifyContent: "center", paddingVertical: Spacing.lg, gap: Spacing.sm },
  words: { alignItems: "center", gap: Spacing.sm },
  jester: { marginTop: JESTER_MEDAL * FIGURE_OVER_MEDAL, marginBottom: Spacing.xs },
  loading: { minHeight: LOADING_MIN_H },
  staleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.xs },
  disc: {
    width: STATE_DISC,
    height: STATE_DISC,
    borderRadius: Radius.full,
    backgroundColor: Colors.dangerFill,
    borderWidth: 1,
    borderColor: Colors.dangerDim,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
  },
  title: { ...Type.subheading, fontSize: FontSize.lg, color: Colors.text, textAlign: "center", maxWidth: BODY_MAX_W },
  body: { ...Type.body, textAlign: "center", lineHeight: BODY_LINE_H, maxWidth: BODY_MAX_W },
});
