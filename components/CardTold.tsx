import React, { type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Mark } from "@/components/parts/Note";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { Colors, Font, FontSize, Menu, Spacing, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

const LINE_H = 21;
const SAID_H = 18;
const LETTER = 0.47;
const LEADING = 1.2;

/** What the card is about, at the head of its words. */
export function CardHeading({ small = false, children }: { small?: boolean; children: string }) {
  return (
    <Text accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.heading, small && styles.small]}>
      {children}
    </Text>
  );
}

/** What a card tells instead of asking, said as one, and what to do about it under that. */
export function CardTold({ heading, title, body, children }: { /** The page's own name, where nothing else on it says it. */ heading?: string; title: string; body?: string; children?: ReactNode }) {
  return (
    <ScrollView style={styles.scroller} contentContainerStyle={styles.told} showsVerticalScrollIndicator={false} bounces={false}>
      {heading !== undefined && <CardHeading>{heading}</CardHeading>}
      <View style={styles.words} {...a11yGroup(body ? `${title}. ${body}` : title)}>
        <Text style={heading === undefined ? styles.heading : styles.title} {...a11yHidden()}>{title}</Text>
        {body !== undefined && <Text style={styles.body} {...a11yHidden()}>{body}</Text>}
      </View>
      {children}
    </ScrollView>
  );
}

export interface Said {
  text: string;
  /** What just came of the whole form; left out for what the figure says of its own accord. */
  of?: "failed" | "done";
}

/** How tall that stands `bare` in `w`. */
export const saidTall = (text: string, w: number) => Math.ceil((text.length * LETTER * FontSize.sm) / w) * SAID_H;

/** What the figure says, on the foot of its leaf or in the strip a keyboard leaves: said to a reader as it comes. */
export function Says({ text, of, bare = false, narrow = false, heading = false }: Said & { bare?: boolean; /** What came of the form goes over its words, for them to have the whole width. */ narrow?: boolean; heading?: boolean }) {
  const failed = of === "failed";
  return (
    <View style={[styles.says, narrow && of && styles.stacked, !bare && styles.boxed]}>
      {of && <Mark of={of} />}
      <Text testID={failed ? "form-error" : undefined} style={[styles.saysWords, narrow && of && styles.stackedWords]} accessibilityRole={failed ? "alert" : heading ? "header" : undefined} accessibilityLiveRegion={of ? "polite" : undefined}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  says: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  stacked: { flexDirection: "column", alignItems: "flex-start", gap: Spacing.xs },
  stackedWords: { flexGrow: 0 },
  boxed: { padding: Spacing.sm, backgroundColor: Colors.overlayStrong },
  saysWords: { flexShrink: 1, flexGrow: 1, minWidth: 0, fontFamily: Font.text, fontSize: FontSize.sm, lineHeight: SAID_H, color: Menu.words },
  scroller: { flex: 1, margin: -Spacing.xs },
  told: { flexGrow: 1, justifyContent: "center", gap: Spacing.md, padding: Spacing.xs },
  words: { gap: Spacing.xs },
  heading: { fontFamily: Font.display, fontSize: FontSize.xl, lineHeight: FontSize.xl * LEADING, color: Menu.words },
  small: { flexShrink: 1, fontSize: FontSize.lg, lineHeight: FontSize.lg * LEADING },
  title: { fontFamily: Font.title, fontSize: FontSize.lg, lineHeight: FontSize.lg * LEADING, color: Menu.words },
  body: { fontFamily: Font.text, fontSize: FontSize.md, lineHeight: LINE_H, color: Menu.words },
});
