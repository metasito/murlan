import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import type { TableFeltId } from "@/lib/cosmetics";
import { TableLook, TablePlain } from "@/lib/theme";

/** The table at a glance in its plain colours: its room, and its rimmed cloth running off the near edge. */
export function MiniTable({ cloth, style, children }: { cloth: TableFeltId; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const { room, cloth: felt } = TablePlain[cloth];
  return (
    <View style={[styles.room, { backgroundColor: room }, style]}>
      <View testID={`mini-table-${cloth}`} style={[styles.table, { backgroundColor: felt }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { overflow: "hidden", alignItems: "center", justifyContent: "center" },
  table: {
    position: "absolute",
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
});
