import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOrientedWindow } from "@/lib/device/orientation";
import { Colors, FontSize, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

const COPY = { shoot: "Finished. Take a screenshot of this page.", again: "Play it again", screen: (w: number, h: number) => `Screen ${Math.round(w)} x ${Math.round(h)}` } as const;

/** A scenario's figures over the whole page, for its player to photograph: lines of cells apart by `|`. */
export function Figures({ text, onAgain }: { text: string; onAgain: () => void }) {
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
              <Text key={i} maxFontSizeMultiplier={1} style={[row === 0 || cells.length === 1 ? styles.small : styles.large, i === 0 ? styles.first : styles.cell]}>
                {cell}
              </Text>
            ))}
          </View>
        );
      })}
      <Pressable accessibilityRole="button" onPress={onAgain} style={pressDim(styles.button)}>
        <Text style={styles.small}>{COPY.again}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "space-between", backgroundColor: Colors.bg },
  heading: { ...Type.heading },
  line: { flexDirection: "row", alignItems: "baseline" },
  first: { flex: 2 },
  cell: { flex: 1, textAlign: "right" },
  small: { ...Type.bodyStrong, fontSize: FontSize.md },
  large: { ...Type.bodyStrong, fontSize: FontSize.xl },
  button: { alignSelf: "flex-start", minHeight: TOUCH_TARGET_MIN, justifyContent: "center", paddingHorizontal: Spacing.md, backgroundColor: Colors.control },
});
