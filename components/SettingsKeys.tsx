import React from "react";
import { StyleSheet, View } from "react-native";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { useTextRoom } from "@/components/textRoom";
import { Colors, Spacing } from "@/lib/theme";

export interface SettingsAction {
  icon: React.ReactElement;
  /** What stands on the key. */
  word: string;
  /** What it is called in full, where that is more. */
  label?: string;
  hint?: string;
  onPress: () => void;
  busy?: boolean;
  /** Not to be undone: it stands apart from the others, in red. */
  final?: boolean;
  testID?: string;
}

const KEY_H = 46;
const GRID_H = { least: 62, most: 96 };
const WORDS = 15;
const FINAL_W = 190;
/** Over the key that stands apart. */
const LAST_GAP = { least: 16, most: 40 };

function ActionKey({ action, style }: { action: SettingsAction; style: object }) {
  const { icon, word, label = word, hint, onPress, busy, final, testID } = action;
  return (
    <SlabKey testID={testID} label={label} hint={hint} onPress={onPress} feedback="selection" disabled={busy} busy={busy} style={style}>
      <View style={[styles.words, final && styles.beside]}>
        <View {...a11yHidden()}>{icon}</View>
        <SlabText size={WORDS} lines={2} color={final ? Colors.dangerDim : Colors.text}>{word}</SlabText>
      </View>
    </SlabKey>
  );
}

/** What is not a setting: `columns` of keys, and under them on its own the one that is final. */
export function SettingsKeys({ actions, columns, h, foot }: { actions: readonly SettingsAction[]; columns: number; /** The room for all of them. */ h: number; /** Beside the last key, where that has a row to itself. */ foot?: React.ReactNode }) {
  const text = useTextRoom();
  const common = actions.filter(({ final }) => !final);
  const last = actions.find(({ final }) => final);
  const keyH = Math.max(GRID_H.least, Math.min(GRID_H.most, (h - KEY_H - LAST_GAP.least) / Math.ceil(common.length / columns) - Spacing.sm));
  const rows = Array.from({ length: Math.ceil(common.length / columns) }, (_, i) => common.slice(i * columns, (i + 1) * columns));
  const together = rows.length * (keyH * text + Spacing.sm) + LAST_GAP.most + KEY_H * text;
  return (
    <View style={[styles.grid, { maxHeight: together }]}>
      {rows.map((row) => (
        <View key={row[0].word} style={styles.gridRow}>
          {row.map((action) => (
            <ActionKey key={action.word} action={action} style={[styles.cell, { height: keyH * text }]} />
          ))}
        </View>
      ))}
      <View style={styles.last}>
        <View style={styles.foot}>{foot}</View>
        {last && <ActionKey action={last} style={{ width: FINAL_W, minHeight: KEY_H * text }} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  words: { flex: 1, alignItems: "center", justifyContent: "center", gap: Spacing.xs, paddingHorizontal: Spacing.xs },
  beside: { flexDirection: "row", gap: Spacing.sm },
  grid: { flexGrow: 1, gap: Spacing.sm, marginVertical: "auto" },
  gridRow: { flexDirection: "row", gap: Spacing.sm },
  cell: { flex: 1 },
  last: { flexDirection: "row", alignItems: "center", marginTop: "auto", paddingTop: Spacing.sm },
  foot: { flex: 1 },
});
