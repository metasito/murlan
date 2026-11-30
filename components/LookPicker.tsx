import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CardView } from "@/components/CardView";
import type { Card } from "@/lib/game/gameEngine";
import { MenuCard } from "@/components/MenuCard";
import { useSettings } from "@/context/SettingsContext";
import { useTranslation } from "@/lib/i18n";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import {
  CARD_BACK_IDS,
  TABLE_FELT_IDS,
  cardBackNameKey,
  getTableFelt,
  tableFeltNameKey,
  type CardBackId,
  type TableFeltId,
} from "@/lib/cosmetics";
import { Colors, FontSize, Opacity, Radius, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/**
 * The card back is drawn by `CardView` itself rather than by a swatch that
 * approximates it: a chip showing two of the back's five stops is not what the
 * player is choosing between, and the lattice is most of what tells the five
 * apart. `backId` exists on `CardView` for exactly this — a picker cannot show
 * five copies of the currently chosen back.
 */
const PREVIEW_SCALE = 1.5;
/** The chosen back, lying on each felt: a felt is judged by what sits on it. */
const ON_FELT_SCALE = 0.8;
const FELT_H = 64;
const TILE_MAX_W = 112;
const FRAME_BORDER = 2;
const CHECK = 18;

/** Face-down previews never draw a face; `CardView` still needs a card. */
const STAND_IN: Card = { id: "preview", rank: "3", suit: "spades", isJoker: false };

function Option({
  label,
  selected,
  onPress,
  children,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={() => {
        uiFeedback("selection");
        onPress();
      }}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
      {...a11yState({ role: "radio", selected })}
      accessibilityLabel={label}
    >
      <View style={[styles.frame, selected && styles.frameSelected]} {...a11yHidden()}>
        {children}
        {selected && (
          <View style={styles.check}>
            <Ionicons name="checkmark-circle" size={CHECK} color={Colors.goldLight} {...a11yHidden()} />
          </View>
        )}
      </View>
      <Text
        style={[styles.optionLabel, selected && styles.optionLabelSelected]}
        numberOfLines={1}
        {...a11yHidden()}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * One exclusive set. The heading is the group's name rather than a line of
 * text beside it: read as its own node it says "Card back" and stops, which
 * tells a screen reader nothing about the controls after it.
 */
function OptionGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View>
      <Text style={styles.groupLabel} {...a11yHidden()}>
        {label}
      </Text>
      <MenuCard>
        <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
          {children}
        </View>
      </MenuCard>
    </View>
  );
}

/**
 * How the game looks, for anyone — this is the section that has to work with
 * no account, which is why the screen lives outside the `(online)` group.
 * Cosmetics are local (`lib/cosmetics.ts`, #98), so a choice made here costs
 * nothing to store and survives getting an account.
 */
export function LookPicker() {
  const { t } = useTranslation();
  const { cardBack, setCardBack, tableFelt, setTableFelt } = useSettings();

  return (
    <View testID="profile-look">
      <OptionGroup label={t("profile.lookCardBack")}>
        {CARD_BACK_IDS.map((id: CardBackId) => (
          <Option
            key={id}
            label={t(cardBackNameKey(id))}
            selected={id === cardBack}
            onPress={() => setCardBack(id)}
          >
            <View style={styles.backStage}>
              <CardView card={STAND_IN} faceDown backId={id} scale={PREVIEW_SCALE} decorative />
            </View>
          </Option>
        ))}
      </OptionGroup>

      <OptionGroup label={t("profile.lookTableFelt")}>
        {TABLE_FELT_IDS.map((id: TableFeltId) => {
          const stops = getTableFelt(id);
          return (
            <Option
              key={id}
              label={t(tableFeltNameKey(id))}
              selected={id === tableFelt}
              onPress={() => setTableFelt(id)}
            >
              <LinearGradient
                colors={[stops[0], stops[2], stops[4]]}
                start={{ x: 0.2, y: 0 }}
                end={{ x: 0.8, y: 1 }}
                style={styles.felt}
              >
                <CardView card={STAND_IN} faceDown backId={cardBack} scale={ON_FELT_SCALE} decorative />
              </LinearGradient>
            </Option>
          );
        })}
      </OptionGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  groupLabel: {
    color: Colors.gold,
    fontFamily: "Rajdhani_600SemiBold",
    fontSize: FontSize.sm,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    paddingLeft: Spacing.xs,
  },
  row: { flexDirection: "row", justifyContent: "center", gap: Spacing.sm },
  option: {
    flex: 1,
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    maxWidth: TILE_MAX_W,
    alignItems: "stretch",
    gap: Spacing.slim,
  },
  pressed: { opacity: Opacity.pressed },
  frame: {
    borderRadius: Radius.md,
    borderWidth: FRAME_BORDER,
    borderColor: Colors.border,
    backgroundColor: Colors.bgCard,
    padding: Spacing.xs,
    overflow: "hidden",
  },
  frameSelected: { borderColor: Colors.gold, backgroundColor: Colors.goldMuted },
  check: {
    position: "absolute",
    top: Spacing.xxs,
    right: Spacing.xxs,
    borderRadius: Radius.full,
    backgroundColor: Colors.bg,
  },
  backStage: { alignItems: "center", paddingVertical: Spacing.xs },
  felt: {
    height: FELT_H,
    borderRadius: Radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  optionLabel: {
    fontFamily: "Rajdhani_600SemiBold",
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: "center",
  },
  optionLabelSelected: { color: Colors.goldLight },
});
