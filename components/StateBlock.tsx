// What a page shows when it has nothing to show: it could not
// load, or there is genuinely nothing there. One figure, one sentence, one key.
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import type { Mood } from "@/components/parts/Eyes";
import { JESTER } from "@/components/parts/figureModel";
import { MenuButton } from "@/components/MenuButton";
import { Stopped } from "@/components/PageState";
import { usePage } from "@/components/pageFrame";
import { FontSize, Menu, Spacing, Type } from "@/lib/theme";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";

export { LoadingBlock } from "@/components/PageState";

const BODY_LINE_H = 21;
/** Holds the sentence to roughly two lines on a phone, so it reads as one thought. */
const BODY_MAX_W = 320;

const FACE = 76;
/** A page lying down this tall has the figure over the words, and this tall beside them; on less the words and the key have it all. */
const FIGURE = { over: 400, beside: 180 };

/** One message in the room its page has: the figure over it, beside it, or on a low page not there, and what to do about it under the words, which are said as one: the key stays outside their group, which on iOS would seal it in. */
function Said({ mood, title, body, room, children }: { mood: Mood; title: string; body?: string; room?: number; children?: React.ReactNode }) {
  const { lying, h } = usePage();
  const over = !lying || (room ?? h) >= FIGURE.over;
  const beside = !over && h >= FIGURE.beside;
  return (
    <View style={[styles.block, !over && styles.low, beside && styles.beside]}>
      {(over || beside) && <Figure name={JESTER} size={FACE} mood={mood} style={styles.face} />}
      <View style={[styles.said, beside && styles.saidBeside]}>
        <View style={[styles.words, beside && styles.saidBeside]} {...a11yGroup(body ? `${title}. ${body}` : title)}>
          <Text style={[styles.title, beside && styles.start]} {...a11yHidden()}>{title}</Text>
          {body !== undefined && <Text style={[styles.body, beside && styles.start]} {...a11yHidden()}>{body}</Text>}
        </View>
        {children}
      </View>
    </View>
  );
}

/** A failure with a way out of it. */
export function ErrorBlock({
  title,
  body,
  retry,
  stale = false,
  line = stale,
  page = false,
}: {
  title: string;
  body?: string;
  retry: { label: string; a11yLabel: string; onPress: () => void };
  /** Older data is still on screen: say only that it could not refresh. */
  stale?: boolean;
  /** Something else did load: one line of it. */
  line?: boolean;
  /** Nothing else is on the page. */
  page?: boolean;
}) {
  const { t } = useTranslation();
  if (line) {
    return (
      <View style={styles.staleRow}>
        <Text style={[styles.body, styles.gives]}>{stale ? t("common.refreshFailed") : title}</Text>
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
  if (page) {
    return (
      <Stopped title={title} body={body}>
        <MenuButton label={retry.label} onPress={retry.onPress} fullWidth={false} accessibilityLabel={retry.a11yLabel} />
      </Stopped>
    );
  }
  return (
    <Said mood="shut" title={title} body={body}>
      <MenuButton
        label={retry.label}
        onPress={retry.onPress}
        size="sm"
        fullWidth={false}
        accessibilityLabel={retry.a11yLabel}
      />
    </Said>
  );
}

/** Nothing here yet: the jester says so, and says what would fill it. The one thing to do about it stands under it, whole: the figure is what gives way. */
export function EmptyBlock({
  title,
  body,
  mood = "calm",
  room,
  action,
  children,
}: {
  title: string;
  body?: string;
  mood?: Mood;
  /** The height other things on the page leave it: too little for the figure over the words stands it beside them. */
  room?: number;
  action?: { label: string; onPress: () => void };
  /** Keys that are more than the one to do about it. */
  children?: React.ReactNode;
}) {
  return (
    <Said mood={mood} title={title} body={body} room={room}>
      {action && <MenuButton label={action.label} onPress={action.onPress} variant="secondary" size="sm" fullWidth={false} />}
      {children && <View style={styles.keys}>{children}</View>}
    </Said>
  );
}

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
  /** A phone's words keep their width in a row, and run off its edges, unless they are told to give way. */
  gives: { flexShrink: 1 },
  staleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.xs },
  title: { ...Type.heading, fontSize: FontSize.lg, textAlign: "center", maxWidth: BODY_MAX_W },
  body: { ...Type.body, color: Menu.line, fontSize: FontSize.md, textAlign: "center", lineHeight: BODY_LINE_H, maxWidth: BODY_MAX_W },
});
