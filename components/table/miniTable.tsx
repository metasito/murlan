import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import type { TableFeltId } from "@/lib/cosmetics";
import { TableLook, TablePlain } from "@/lib/theme";

/** The table at a glance in its plain colours: its room, and its rimmed cloth running off the near edge. Several cloths share it, side by side. */
export function MiniTable({ cloth, near = false, style, children }: { cloth: TableFeltId | readonly TableFeltId[]; /** Its head alone, wider than what it is shown in. */ near?: boolean; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const cloths = typeof cloth === "string" ? [cloth] : cloth;
  const bands = (part: "room" | "cloth") => cloths.slice(1).length > 0 && cloths.map((id) => <View key={id} style={[styles.band, { backgroundColor: TablePlain[id][part] }]} />);
  return (
    <View style={[styles.room, { backgroundColor: TablePlain[cloths[0]].room }, style]}>
      <View style={styles.halves}>{bands("room")}</View>
      <View testID={`mini-table-${cloths.join("-")}`} style={[styles.table, near && styles.near, { backgroundColor: TablePlain[cloths[0]].cloth }]}>
        {bands("cloth")}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { overflow: "hidden", alignItems: "center", justifyContent: "center" },
  halves: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, flexDirection: "row" },
  band: { flex: 1 },
  table: {
    position: "absolute",
    flexDirection: "row",
    overflow: "hidden",
    left: "9%",
    right: "9%",
    top: "14%",
    bottom: -3,
    borderWidth: 3,
    borderColor: TableLook.medal.rim,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    outlineWidth: StyleSheet.hairlineWidth,
    outlineStyle: "solid",
    outlineColor: TableLook.medal.edge,
  },
  near: { left: "-24%", right: "-24%", top: "24%" },
});
