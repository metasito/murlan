import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { boxStyle } from "@/components/boxStyle";
import { CardView } from "@/components/CardView";
import { CARD_BACK_W } from "@/components/cardFaceModel";
import { lean, RAISED, type LookPlaces } from "@/components/lookPlaces";
import { PictureChoice } from "@/components/parts/PictureChoice";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { MiniTable } from "@/components/table/miniTable";
import { useSettings } from "@/context/SettingsContext";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { CARD_BACK_IDS, cardBackNameKey, TABLE_FELT_IDS, tableFeltNameKey } from "@/lib/cosmetics";
import type { Card } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, Font, FontSize, Motion, Spacing, Surface } from "@/lib/theme";

/** Face-down cards never draw a face; `CardView` still needs a card. */
export const STAND_IN: Card = { id: "look", rank: "3", suit: "spades", isJoker: false };
const EVERY_MODES = Object.values(CLOTH_OF_MODE);
export const BY_MODE = "byMode";
export const CLOTHS = [BY_MODE, ...TABLE_FELT_IDS] as const;
const CLOTH_CORNER = 12;
/** The ivory round the cloth chosen. */
const RING = 4;
const NAME_LEADING = 1.15;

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
 * small tables. For anyone: the choice is the device's, and outlives an account.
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
                <CardView card={STAND_IN} faceDown backId={id} scale={deck[i].w / CARD_BACK_W(1)} decorative />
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
                <MiniTable near cloth={id === BY_MODE ? EVERY_MODES : id} style={styles.cloth} />
              </View>
              <Text numberOfLines={2} style={styles.name}>{label}</Text>
            </PictureChoice>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute" },
  swatch: { borderRadius: CLOTH_CORNER + RING, padding: RING },
  swatchKey: Surface.key,
  swatchChosen: Surface.ivory,
  cloth: { flex: 1, borderRadius: CLOTH_CORNER },
  name: { marginTop: Spacing.xs, fontFamily: Font.small, fontSize: FontSize.xs, lineHeight: FontSize.xs * NAME_LEADING, textAlign: "center", color: Enamel.slab.ink },
});
