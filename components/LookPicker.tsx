import React, { useEffect } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { boxStyle } from "@/components/boxStyle";
import { LookBack } from "@/components/LookBack";
import { lean, RAISED, SAMPLE, type LookPlaces } from "@/components/lookPlaces";
import { PictureChoice } from "@/components/parts/PictureChoice";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { useSettings } from "@/context/SettingsContext";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { CARD_BACK_IDS, cardBackNameKey, TABLE_FELT_IDS, tableFeltNameKey, type TableFeltId } from "@/lib/cosmetics";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, Font, FontSize, Motion, Radius, Spacing, Surface, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

/** A piece of each table as it is rendered: its rim, its grain and the suit carved in it. */
const PIECES: Record<TableFeltId, () => number> = {
  verde: () => require("../assets/images/table/sample_verde.webp") as number,
  blu: () => require("../assets/images/table/sample_blu.webp") as number,
  bordeaux: () => require("../assets/images/table/sample_bordeaux.webp") as number,
  rosso: () => require("../assets/images/table/sample_rosso.webp") as number,
  notte: () => require("../assets/images/table/sample_notte.webp") as number,
  petrolio: () => require("../assets/images/table/sample_petrolio.webp") as number,
};
const EVERY_MODES = Object.values(CLOTH_OF_MODE);
export const BY_MODE = "byMode";
export const CLOTHS = [BY_MODE, ...TABLE_FELT_IDS] as const;
/** The ivory round the cloth chosen. */
const RING = Radius.key - Radius.md;
const NAME_LEADING = 1.15;

/** The piece of one table, or of several laid edge to edge: the one picture goes on from cloth to cloth. */
function Sample({ cloths, w }: { cloths: readonly TableFeltId[]; w: number }) {
  const h = (w * SAMPLE.h) / SAMPLE.w;
  const band = w / cloths.length;
  return (
    <View style={styles.cloth}>
      {cloths.map((id, i) => (
        <View key={id} style={[styles.band, { left: i * band, width: band }]}>
          <Image testID="look-sample" source={PIECES[id]()} resizeMode="stretch" fadeDuration={0} style={{ width: w, height: h, marginLeft: -i * band }} />
        </View>
      ))}
    </View>
  );
}

/** Stands in the deck, and out of it once it is the one chosen. */
function Standing({ chosen, children }: { chosen: boolean; children: React.ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const up = useOwnedValue(chosen ? 1 : 0);
  useEffect(() => {
    const to = chosen ? 1 : 0;
    if (up.get() !== to) up.set(reduceMotion ? to : withSpring(to, Motion.spring.dealt));
  }, [chosen, reduceMotion, up]);
  const raised = useAnimatedStyle(() => ({ transform: [{ translateY: -up.get() * RAISED }] }));
  return <Animated.View style={raised}>{children}</Animated.View>;
}

/**
 * What a table can be laid with: the backs as a deck along the near edge, the cloths as the heads of
 * rendered tables. For anyone: the choice is the device's, and outlives an account.
 */
export function LookPicker({ places: { deck, cloths, swatch } }: { places: LookPlaces }) {
  const { t } = useTranslation();
  const { cardBack, setCardBack, cloth, setCloth } = useSettings();
  return (
    <View testID="profile-look" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill} accessibilityRole="radiogroup" accessibilityLabel={t("profile.lookCardBack")}>
        {CARD_BACK_IDS.map((id, i) => (
          <PictureChoice key={id} label={t(cardBackNameKey(id))} selected={id === cardBack} onPress={() => setCardBack(id)} style={[styles.at, boxStyle(deck[i])]}>
            <Standing chosen={id === cardBack}>
              <View style={{ transform: [{ rotate: `${lean(i, CARD_BACK_IDS.length)}deg` }] }}>
                <LookBack back={id} w={deck[i].w} />
              </View>
            </Standing>
          </PictureChoice>
        ))}
      </View>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill} accessibilityRole="radiogroup" accessibilityLabel={t("profile.lookTableFelt")}>
        {CLOTHS.map((id, i) => {
          const selected = id === (cloth ?? BY_MODE);
          const label = t(id === BY_MODE ? "cosmetics.felt.byMode" : tableFeltNameKey(id));
          return (
            <PictureChoice key={id} label={label} selected={selected} onPress={() => setCloth(id === BY_MODE ? null : id)} style={[styles.at, boxStyle(cloths[i])]}>
              <View style={[styles.swatch, { height: swatch }, selected ? styles.swatchChosen : styles.swatchKey]}>
                <Sample cloths={id === BY_MODE ? EVERY_MODES : [id]} w={cloths[i].w - 2 * RING} />
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={styles.name}>{label}</Text>
            </PictureChoice>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute" },
  swatch: { borderRadius: Radius.key, padding: RING },
  swatchKey: Surface.key,
  swatchChosen: Surface.ivory,
  cloth: { flex: 1, borderRadius: Radius.md, overflow: "hidden" },
  band: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
  name: { marginTop: Spacing.xs, fontFamily: Font.small, fontSize: FontSize.sm, lineHeight: FontSize.sm * NAME_LEADING, textAlign: "center", color: Enamel.slab.ink },
});
