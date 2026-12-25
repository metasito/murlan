// What a whole page says in the place of its contents: that they are on their way, or that it cannot go on.
// Of its own, beside StateBlock: the web's first load holds these two and no more (docs/BUNDLE.md).
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { usePage } from "@/components/pageFrame";
import { JESTER } from "@/components/parts/figureModel";
import { frameWidth, SHADE_FALL, SHADE_H } from "@/components/parts/Frame";
import { Portrait } from "@/components/parts/Portrait";
import { TurningCard } from "@/components/TurningCard";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { FontSize, Menu, Motion, Radius, Spacing, Surface, Type } from "@/lib/theme";

const BODY_LINE_H = 21;
const PLACE_H = 52;
/** The words beside a page's large figure, at most this wide. */
const STOPPED_W = 360;

/** A page that cannot go on, or was never there: the jester as large as the page's own portraits, and beside them, upright under them, why and the one way on. */
export function Stopped({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  const page = usePage();
  const { lying, h } = page;
  const w = frameWidth(page, lying ? SHADE_H : h / 2);
  return (
    <View style={[styles.stopped, lying && styles.stoppedBeside, { paddingBottom: w * SHADE_FALL }]}>
      <Portrait name={JESTER} mood="sour" w={w} />
      <View style={[styles.told, lying && styles.saidBeside]}>
        <View style={[styles.words, lying && styles.saidBeside]} {...a11yGroup(body ? `${title}. ${body}` : title)}>
          <Text style={[styles.why, lying && styles.start]} {...a11yHidden()}>{title}</Text>
          {body !== undefined && <Text style={[styles.body, lying && styles.start]} {...a11yHidden()}>{body}</Text>}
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

const styles = StyleSheet.create({
  stopped: { alignItems: "center", justifyContent: "center", gap: Spacing.lg },
  stoppedBeside: { flexDirection: "row", gap: Spacing.xl },
  told: { alignItems: "center", gap: Spacing.lg, flexShrink: 1, maxWidth: STOPPED_W },
  why: { ...Type.heading, textAlign: "center" },
  loading: { alignSelf: "stretch", justifyContent: "center", gap: Spacing.sm },
  place: { height: PLACE_H, borderRadius: Radius.md, ...Surface.sunk },
  turning: { position: "absolute", alignSelf: "center" },
  words: { alignItems: "center", gap: Spacing.xs },
  saidBeside: { flexShrink: 1, alignItems: "flex-start" },
  start: { textAlign: "left" },
  body: { ...Type.body, color: Menu.line, fontSize: FontSize.md, textAlign: "center", lineHeight: BODY_LINE_H },
});
