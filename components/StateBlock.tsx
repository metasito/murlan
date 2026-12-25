// What a page shows when it has nothing to show: it is loading, it could not
// load, or there is genuinely nothing there. One figure, one sentence, one key.
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import type { Mood } from "@/components/parts/Eyes";
import { JESTER } from "@/components/parts/figureModel";
import { MenuButton } from "@/components/MenuButton";
import { TurningCard } from "@/components/TurningCard";
import { usePage } from "@/components/pageFrame";
import { Colors, FontSize, IconSize, Motion, Radius, Spacing, Surface, Type } from "@/lib/theme";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";

const BODY_LINE_H = 21;
/** Holds the sentence to roughly two lines on a phone, so it reads as one thought. */
const BODY_MAX_W = 320;

const FACE = 76;
/** A page lying down this tall has the figure over the words, and this tall beside them; on less the words and the key have it all. */
const FIGURE = { over: 400, beside: 180 };

/** One message in the room its page has: the figure over it, beside it, or on a low page not there, and what to do about it under the words. */
function Said({ mood, title, body, spoken, children }: { mood: Mood; title: string; body?: string; /** All its words are said at once. */ spoken?: string; children?: React.ReactNode }) {
  const { lying, h } = usePage();
  const over = !lying || h >= FIGURE.over;
  const beside = !over && h >= FIGURE.beside;
  const hidden = spoken !== undefined && a11yHidden();
  return (
    <View style={[styles.block, !over && styles.low, beside && styles.beside]}>
      {(over || beside) && <Figure name={JESTER} size={FACE} mood={mood} style={styles.face} />}
      <View style={[styles.said, beside && styles.saidBeside]}>
        <View style={[styles.words, beside && styles.saidBeside]} {...(spoken !== undefined && a11yGroup(spoken))}>
          <Text style={[styles.title, beside && styles.start]} {...hidden}>{title}</Text>
          {body !== undefined && <Text style={[styles.body, beside && styles.start]} {...hidden}>{body}</Text>}
        </View>
        {children}
      </View>
    </View>
  );
}

/** How strong each of the places shows that stand empty while a list is on its way. */
const PLACES = [1, 0.62, 0.3] as const;

/** On its way: the page's own sunk places at once (`children`, or a list's), and where it takes long a card turning over in their middle. */
export function LoadingBlock({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <View style={styles.loading} {...a11yGroup(label)} accessibilityRole="progressbar">
      {children ?? PLACES.map((opacity) => <View key={opacity} style={[styles.place, { opacity }]} />)}
      <View style={styles.turning}><TurningCard after={Motion.duration.reveal} /></View>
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
  line = stale,
}: {
  title: string;
  body?: string;
  retry: { label: string; a11yLabel: string; onPress: () => void };
  /** Older data is still on screen: say only that it could not refresh. */
  stale?: boolean;
  /** Something else did load: one line of it. */
  line?: boolean;
}) {
  const { t } = useTranslation();
  if (line) {
    return (
      <View style={styles.staleRow}>
        <Text style={styles.body}>{stale ? t("common.refreshFailed") : title}</Text>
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
    <Said mood="shut" title={title} body={body}>
      <MenuButton
        label={retry.label}
        onPress={retry.onPress}
        variant="secondary"
        size="sm"
        fullWidth={false}
        accessibilityLabel={retry.a11yLabel}
        icon={<Ionicons name="refresh-outline" size={IconSize.m} color={Colors.controlInk} />}
      />
    </Said>
  );
}

/** A failure there is no way out of — a replay that will not parse. */
export function TerminalErrorBlock({ title, body }: { title: string; body: string }) {
  return <Said mood="sour" title={title} body={body} spoken={`${title}. ${body}`} />;
}

/** Nothing here yet: the jester says so, and says what would fill it. The one thing to do about it stands under it, whole: the figure is what gives way. */
export function EmptyBlock({
  title,
  body,
  mood = "calm",
  action,
  children,
}: {
  title: string;
  body?: string;
  mood?: Mood;
  action?: { label: string; onPress: () => void };
  /** Keys that are more than the one to do about it. */
  children?: React.ReactNode;
}) {
  return (
    <Said mood={mood} title={title} body={body} spoken={body ? `${title}. ${body}` : title}>
      {action && <MenuButton label={action.label} onPress={action.onPress} variant="secondary" size="sm" fullWidth={false} />}
      {children && <View style={styles.keys}>{children}</View>}
    </Said>
  );
}

const PLACE_H = 52;

const styles = StyleSheet.create({
  block: { alignItems: "center", justifyContent: "center", paddingVertical: Spacing.lg, gap: Spacing.md },
  low: { paddingVertical: Spacing.xs, gap: Spacing.cosy },
  beside: { flexDirection: "row", gap: Spacing.lg },
  said: { alignItems: "center", gap: Spacing.cosy },
  words: { alignItems: "center", gap: Spacing.xs },
  saidBeside: { flexShrink: 1, alignItems: "flex-start" },
  start: { textAlign: "left" },
  keys: { alignSelf: "stretch" },
  face: { marginTop: FACE * FIGURE_OVER_MEDAL, marginBottom: Spacing.xs },
  loading: { alignSelf: "stretch", justifyContent: "center", gap: Spacing.sm },
  place: { height: PLACE_H, borderRadius: Radius.md, ...Surface.sunk },
  turning: { position: "absolute", alignSelf: "center" },
  staleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.xs },
  title: { ...Type.heading, fontSize: FontSize.lg, textAlign: "center", maxWidth: BODY_MAX_W },
  body: { ...Type.body, fontSize: FontSize.md, textAlign: "center", lineHeight: BODY_LINE_H, maxWidth: BODY_MAX_W },
});
