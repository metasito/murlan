import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { MenuButton } from "@/components/MenuButton";
import { Panel } from "@/components/Panel";
import { Figure } from "@/components/parts/Figure";
import { figureAt, type Hat } from "@/components/parts/figureModel";
import { Gradient } from "@/components/parts/Gradient";
import { PictureChoice } from "@/components/parts/PictureChoice";
import { useAuth } from "@/context/AuthContext";
import { serverErrorMessage } from "@/lib/apiError";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { Colors, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { FIGURE_COLOURS, FIGURE_HATS } from "@/shared/figure";

const HAT_NAMES: Record<Hat, TranslationKey> = {
  crown: "profile.hatCrown",
  horns: "profile.hatHorns",
  nightcap: "profile.hatNightcap",
  cone: "profile.hatCone",
  topper: "profile.hatTopper",
};
const COLOUR_NAMES: readonly TranslationKey[] = ["profile.colourTeal", "profile.colourGold", "profile.colourIvory", "profile.colourViolet", "profile.colourCoral", "profile.colourSky"];

/** A hat's key and the medal its figure stands on, on the shortest phones and past them. */
const HAT = { tight: { h: 64, face: 32 }, airy: { h: 88, face: 46 } };
const DISC = 28;
const upTo = (count: number) => Array.from({ length: count }, (_, i) => i);

/** What the player is drawn as: a hat and a colour. The card beside it is drawn for `draft` as they choose. */
export function FigureChoice({ figure, draft, tight, onDraft, onDone }: { /** The one they chose; null while their name draws it. */ figure: number | null; draft: number; /** On the shortest phones. */ tight: boolean; onDraft: (figure: number) => void; onDone: () => void }) {
  const { t } = useTranslation();
  const { chooseFigure } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const hat = draft % FIGURE_HATS;
  const colour = Math.floor(draft / FIGURE_HATS);
  const { busy: saving, submit: save } = useGuardedSubmit(async () => {
    setError(null);
    try {
      if (draft !== figure) await chooseFigure(draft);
      onDone();
    } catch (e: unknown) {
      setError(serverErrorMessage(e, t("profile.figureFailed")));
    }
  });
  const choose = (of: { hat?: number; colour?: number }) => {
    setError(null);
    onDraft((of.colour ?? colour) * FIGURE_HATS + (of.hat ?? hat));
  };
  const { h, face } = tight ? HAT.tight : HAT.airy;
  const plate = (selected: boolean) => [styles.plate, selected ? styles.chosen : styles.key];
  return (
    <Panel testID="figure-choice" style={[styles.panel, tight && styles.tight]}>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t("profile.figureHat")}>
        {upTo(FIGURE_HATS).map((i) => {
          const look = figureAt(colour * FIGURE_HATS + i);
          return (
            <PictureChoice key={i} filled label={t(HAT_NAMES[look.hat])} selected={i === hat} onPress={() => choose({ hat: i })} style={[styles.choice, { height: h }]}>
              <View style={[plate(i === hat), styles.standing]}>
                <Figure name="" look={look} size={face} />
              </View>
            </PictureChoice>
          );
        })}
      </View>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t("profile.figureColour")}>
        {upTo(FIGURE_COLOURS).map((i) => (
          <PictureChoice key={i} filled label={t(COLOUR_NAMES[i])} selected={i === colour} onPress={() => choose({ colour: i })} style={[styles.choice, { height: TOUCH_TARGET_MIN }]}>
            <View style={plate(i === colour)}>
              <Gradient colors={figureAt(i * FIGURE_HATS).medal} style={styles.disc} />
            </View>
          </PictureChoice>
        ))}
      </View>
      {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      <View style={styles.row}>
        <View style={styles.choice}>
          <MenuButton label={t("common.cancel")} variant="ghost" style={styles.action} onPress={onDone} disabled={saving} />
        </View>
        <View style={styles.choice}>
          <MenuButton label={saving ? t("profile.renameSaving") : t("common.save")} style={styles.action} onPress={save} disabled={saving} />
        </View>
      </View>
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: { padding: Spacing.wide, gap: Spacing.sm },
  tight: { padding: Spacing.sm },
  row: { flexDirection: "row", gap: Spacing.xs },
  choice: { flex: 1 },
  plate: { flex: 1, borderRadius: Radius.key, alignItems: "center", justifyContent: "center" },
  standing: { justifyContent: "flex-end", paddingBottom: Spacing.xs },
  key: Surface.key,
  chosen: Surface.ivory,
  disc: { width: DISC, height: DISC, borderRadius: DISC / 2 },
  error: { ...Type.body, color: Colors.dangerInk },
  action: { paddingHorizontal: Spacing.xs },
});
