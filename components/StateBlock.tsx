// What a panel shows when it has nothing to show: it is loading, it could not
// load, or there is genuinely nothing there.
import React from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import { JESTER } from "@/components/parts/figureModel";
import { MenuButton } from "@/components/MenuButton";
import { usePage } from "@/components/pageFrame";
import { Colors, FontSize, IconSize, Radius, Spacing, Surface, Type } from "@/lib/theme";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";

const BODY_LINE_H = 19;
/** Holds the sentence to roughly two lines on a phone, so it reads as one thought. */
const BODY_MAX_W = 280;

const STATE_DISC = 52;
const JESTER_MEDAL = 56;
const LOADING_MIN_H = 96;
/** A page lying down this tall has the figure over the words, and this tall beside them; on less the words and the key have it all. */
const FIGURE = { over: 400, beside: 250 };

/** The one mark a failure opens with. */
function AlertDisc() {
  return (
    <View style={styles.disc} {...a11yHidden()}>
      <Ionicons name="alert-circle-outline" size={IconSize.l} color={Colors.dangerDim} {...a11yHidden()} />
    </View>
  );
}

/** How a message stands in the room its page has: `Said` in a box of this style. */
function useStands() {
  const { lying, h } = usePage();
  const over = !lying || h >= FIGURE.over;
  const beside = !over && h >= FIGURE.beside;
  return { beside, marked: over || beside, block: [styles.block, !over && styles.low], box: beside ? styles.beside : styles.words };
}

function Said({ mark, title, body, stands: { beside, marked }, quiet = false }: { mark: React.ReactNode; title: string; body?: string; stands: ReturnType<typeof useStands>; /** The box round it says it all at once. */ quiet?: boolean }) {
  const hidden = quiet && a11yHidden();
  return (
    <>
      {marked && mark}
      <View style={[styles.said, beside && styles.saidBeside]}>
        <Text style={[styles.title, beside && styles.start]} {...hidden}>{title}</Text>
        {body !== undefined && <Text style={[styles.body, beside && styles.start]} {...hidden}>{body}</Text>}
      </View>
    </>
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
  const stands = useStands();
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
    <View style={stands.block}>
      <View style={stands.box}>
        <Said mark={<AlertDisc />} title={title} body={body} stands={stands} />
      </View>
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
  const stands = useStands();
  return (
    <View style={stands.block}>
      <View style={stands.box} {...a11yGroup(`${title}. ${body}`)}>
        <Said mark={<AlertDisc />} title={title} body={body} stands={stands} quiet />
      </View>
    </View>
  );
}

/** Nothing here yet: the jester says so, and says what would fill it. The one thing to do about it stands under it, whole: the figure is what gives way. */
export function EmptyBlock({
  title,
  body,
  action,
  children,
}: {
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
  /** Keys that are more than the one to do about it. */
  children?: React.ReactNode;
}) {
  const stands = useStands();
  return (
    <View style={stands.block}>
      <View style={stands.box} {...a11yGroup(body ? `${title}. ${body}` : title)}>
        <Said mark={<Figure name={JESTER} size={JESTER_MEDAL} style={styles.jester} />} title={title} body={body} stands={stands} quiet />
      </View>
      {action && <MenuButton label={action.label} onPress={action.onPress} variant="secondary" size="sm" fullWidth={false} />}
      {children && <View style={styles.keys}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { alignItems: "center", justifyContent: "center", paddingVertical: Spacing.lg, gap: Spacing.sm },
  low: { paddingVertical: Spacing.xs },
  words: { alignItems: "center", gap: Spacing.sm },
  beside: { flexDirection: "row", alignItems: "center", gap: Spacing.lg },
  said: { alignItems: "center", gap: Spacing.xs },
  saidBeside: { flexShrink: 1, alignItems: "flex-start" },
  start: { textAlign: "left" },
  keys: { alignSelf: "stretch" },
  jester: { marginTop: JESTER_MEDAL * FIGURE_OVER_MEDAL, marginBottom: Spacing.xs },
  loading: { minHeight: LOADING_MIN_H },
  staleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.xs },
  disc: {
    width: STATE_DISC,
    height: STATE_DISC,
    borderRadius: Radius.full,
    ...Surface.sunk,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
  },
  title: { ...Type.subheading, fontSize: FontSize.lg, color: Colors.text, textAlign: "center", maxWidth: BODY_MAX_W },
  body: { ...Type.body, textAlign: "center", lineHeight: BODY_LINE_H, maxWidth: BODY_MAX_W },
});
