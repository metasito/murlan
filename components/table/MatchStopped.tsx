import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { figuresAt, type AtTable } from "@/components/parts/figureModel";
import { FRAME_TALL } from "@/components/parts/Frame";
import { GoldButton } from "@/components/parts/GoldButton";
import { Portrait } from "@/components/parts/Portrait";
import { FreePlace } from "@/components/rooms/SunkPlace";
import { roomCloth } from "@/components/parts/roomCloth";
import { nameFit } from "@/components/nameFit";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { pastPhone } from "@/components/seatLayout";
import { useTableNotice } from "@/context/NotificationContext";
import { useChosenFigures } from "@/lib/chosenFigures";
import { A11yStatus, a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { Enamel, Font, Motion, TOUCH_TARGET_MIN } from "@/lib/theme";
import { TableText } from "./TableText";
import { tableFontSize, tableScale } from "@/components/cardFaceModel";

const PAGE = { frame: 104, apart: 16, clear: 8, text: 16, line: 21, words: 24, key: { w: 260, h: 44, text: 18 }, under: 10, side: 24, dealt: 60 } as const;

/** A match that ends with nothing counted: in its own room, who sat at it with the place of whoever went left empty, why it ends, and the way home. */
export function MatchStopped({ seats, gone, sentence, onHome }: { seats: readonly AtTable[]; /** The place left empty. */ gone: number | null; sentence: string; onHome: () => void }) {
  const { t } = useTranslation();
  const { width, height } = useOrientedWindow();
  const insets = useSafeAreaInsets();
  const reduceMotion = usePrefersReducedMotion();
  // Who went and what became of their seat is what this page says. Any other news, such as a report that was sent, is the banner's.
  const [taking, setTaking] = useState(true);
  const { notice, take } = useTableNotice(taking);
  if (notice && notice.type !== "game_info") setTaking(false);
  useEffect(() => {
    if (notice?.type === "game_info") take(notice);
  }, [notice, take]);
  const k = tableScale({ width, height });
  const room = width - insets.left - insets.right - 2 * PAGE.side;
  const u = pastPhone(k);
  const keyH = Math.max(TOUCH_TARGET_MIN, PAGE.key.h * u);
  const cloth = roomCloth({ width, height });
  // What happened, and what becomes of the match: a line each.
  const lines = sentence.replace(/\. /g, ".\n").split("\n");
  const tall = cloth.h - 2 * PAGE.clear - keyH - (2 * PAGE.under + PAGE.line * lines.length) * u;
  const w = Math.min(PAGE.frame * k, (room - PAGE.apart * (seats.length - 1)) / seats.length, tall / FRAME_TALL);
  const said = cloth.w - 2 * PAGE.words;
  const size = Math.min(...lines.map((line) => nameFit(line, said, tableFontSize(PAGE.text, u))));
  const looks = figuresAt(seats, useChosenFigures());
  // Never a `Keyframe`: on the web it leaves what it moved pinned to where it stood, out of a page that changes its size.
  const arrives = (delay: number) => FadeInDown.duration(Motion.duration.shift).delay(delay);
  return (
    <View testID="match-stopped" style={styles.page}>
      <RoomBackdrop />
      <A11yStatus label={sentence} role="alert" live="assertive" />
      <View style={[styles.stage, { gap: PAGE.under * u, paddingTop: insets.top, paddingBottom: insets.bottom, paddingHorizontal: PAGE.side }]}>
        <View {...a11yHidden()} style={[styles.row, { gap: PAGE.apart * k }]}>
          {seats.map((seat, i) => (
            <Animated.View key={i} entering={reduceMotion ? undefined : arrives(i * PAGE.dealt)}>
              {i === gone ? (
                <View testID="stopped-empty-place">
                  <FreePlace w={w} seat={i} />
                </View>
              ) : (
                <Portrait name={seat.name} look={looks[i]} w={w} />
              )}
            </Animated.View>
          ))}
        </View>
        <TableText {...a11yHidden()} style={[styles.sentence, { maxWidth: said, fontSize: size, lineHeight: PAGE.line * u }]}>{lines.join("\n")}</TableText>
        <Animated.View entering={reduceMotion ? undefined : arrives(Motion.duration.shift)}>
          <GoldButton testID="btn-home" text={t("common.backToMenu")} size={PAGE.key.text * u} k={u} onPress={onHome} style={{ minWidth: PAGE.key.w * u, height: keyH }} />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-end" },
  sentence: { fontFamily: Font.title, color: Enamel.slab.ink, textAlign: "center" },
});
