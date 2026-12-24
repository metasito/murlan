import { Image, StyleSheet, View } from "react-native";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { useTableFeltId, type TableFeltId } from "@/lib/cosmetics";
import { TablePlain } from "@/lib/theme";

/** The table seen from above in its room, one picture per cloth (docs/adr/0024-the-table-surface.md). */
const PICTURE: Record<TableFeltId, () => number> = {
  verde: () => require("../../assets/images/table/cloth_verde.webp") as number,
  blu: () => require("../../assets/images/table/cloth_blu.webp") as number,
  bordeaux: () => require("../../assets/images/table/cloth_bordeaux.webp") as number,
  notte: () => require("../../assets/images/table/cloth_notte.webp") as number,
};

/** The picture's size, and in it the rim's left and top edges, width and corner, all in the picture's own units. */
const ART = { w: 1000, h: 880, rimX: 212, rimY: 128, rimW: 576, corner: 102 };

/** The table under the game: its room and cloth in plain colour, and over them the picture once it has loaded. */
export function TablePicture({ rim }: { rim: Rect }) {
  const id = useTableFeltId();
  const unit = rim.w / ART.rimW;
  const corner = ART.corner * unit;
  const { room, cloth } = TablePlain[id];
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: room }]}>
      <View style={[styles.at, { left: rim.x, top: rim.y, width: rim.w, height: rim.h, borderTopLeftRadius: corner, borderTopRightRadius: corner, backgroundColor: cloth }]} />
      <Image
        testID="table-picture"
        source={PICTURE[id]()}
        resizeMode="stretch"
        style={[styles.at, { left: rim.x - ART.rimX * unit, top: rim.y - ART.rimY * unit, width: ART.w * unit, height: ART.h * unit }]}
        {...a11yHidden()}
      />
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute" } });
