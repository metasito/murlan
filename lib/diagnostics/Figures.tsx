import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOrientedWindow } from "@/lib/device/orientation";
import { Colors, FontSize, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

const COPY = { shoot: "Finished. Take a screenshot of this page.", again: "Play it again", share: "Share the full record", screen: (w: number, h: number) => `Screen ${Math.round(w)} x ${Math.round(h)}` } as const;

/** A scenario's figures over the whole page, for its player to photograph: lines of cells apart by `|`. */
export function Figures({ text, onAgain, onShare }: { text: string; onAgain: () => void; onShare?: () => void }) {
  const { top, right, bottom, left } = useSafeAreaInsets();
  const { width, height } = useOrientedWindow();
  return (
    <View style={[styles.page, { paddingTop: top + Spacing.sm, paddingRight: right + Spacing.lg, paddingBottom: bottom + Spacing.sm, paddingLeft: left + Spacing.lg }]}>
      <Text style={styles.heading}>{COPY.shoot}</Text>
      {`${text}\n${COPY.screen(width, height)}`.split("\n").map((line, row) => {
        const cells = line.split("|");
        return (
          <View key={line} style={styles.line}>
            {cells.map((cell, i) => (
              <Text key={i} maxFontSizeMultiplier={1} style={[row === 0 || cells.length === 1 ? styles.note : styles.figure, i === 0 ? styles.first : styles.cell]}>
                {cell}
              </Text>
            ))}
          </View>
        );
      })}
      <View style={styles.line}>
        {onShare && (
          <Pressable accessibilityRole="button" onPress={onShare} style={pressDim(styles.button)}>
            <Text style={styles.note}>{COPY.share}</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" onPress={onAgain} style={pressDim(styles.button)}>
          <Text style={styles.note}>{COPY.again}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Sixteen of them and a row of buttons stand on the shortest phone, 375 high. */
const LINE = 18;

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "space-between", backgroundColor: Colors.bg },
  heading: { ...Type.bodyStrong, fontSize: FontSize.md, lineHeight: LINE },
  line: { flexDirection: "row", alignItems: "baseline" },
  first: { flex: 2 },
  cell: { flex: 1, textAlign: "right" },
  note: { ...Type.bodyStrong, fontSize: FontSize.xs, lineHeight: LINE },
  figure: { ...Type.bodyStrong, fontSize: FontSize.md, lineHeight: LINE },
  button: { marginRight: Spacing.md, minHeight: TOUCH_TARGET_MIN, justifyContent: "center", paddingHorizontal: Spacing.md, backgroundColor: Colors.control },
});
