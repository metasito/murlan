import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { widthAbreast } from "@/components/abreast";
import { useOpenPage } from "@/components/pageFlight";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CARD_H, CARD_W } from "@/components/cardFaceModel";
import { CardView } from "@/components/CardView";
import { MenuButton } from "@/components/MenuButton";
import { fitSize } from "@/components/nameFit";
import type { Page } from "@/components/pageFrame";
import { CardFan } from "@/components/parts/CardFan";
import { PictureChoice } from "@/components/parts/PictureChoice";
import { a11yGroup } from "@/lib/a11y";
import { comboName } from "@/lib/comboName";
import { getCardDisplayRank, RANK_ORDER, type Card, type CombinationType, type Rank, type Suit } from "@/lib/game/gameEngine";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { Colors, Enamel, Font, FontSize, IconSize, Menu, Radius, Spacing, Surface, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

const card = (rank: Rank, suit: Suit | null): Card => ({ id: `${rank}_${suit ?? "joker"}`, rank, suit, isJoker: suit === null });
const run = (ranks: Rank[], suits: Suit[]): Card[] => ranks.map((rank, i) => card(rank, suits[i % suits.length]));

const SUITS: Suit[] = ["clubs", "diamonds", "spades", "hearts"];
/** One card of every value, from the weakest to the strongest. */
const VALUES: Card[] = RANK_ORDER.map((rank, i) => card(rank, rank.startsWith("joker") ? null : SUITS[i % SUITS.length]));
const JOKER_NAMES: Partial<Record<Rank, TranslationKey>> = { joker_bw: "rules.strengthJokerBlack", joker_colored: "rules.strengthJokerColored" };

/** The stair of values: in this many rows, no card wider than this share of the page, and as high as this from its first step to its last. */
const STAIR = { rows: { lying: 1, upright: 3 }, share: { lying: 0.17, upright: 0.32 }, rise: { lying: 44, upright: 22 }, gap: Spacing.cosy };
const ENDS_H = 26;
/** The way into the tutorial, and what stands over it. */
const OFFER_H = { lying: 54, upright: 92 };

/** Every value as one stair, each step stronger than the last, and under it the way to learn it by playing. */
export function ValuesView({ page: { across, h, lying } }: { page: Page }) {
  const { t } = useTranslation();
  const openPage = useOpenPage();
  const at = lying ? "lying" : "upright";
  const rows = STAIR.rows[at];
  const each = VALUES.length / rows;
  const room = (h - OFFER_H[at] - ENDS_H - Spacing.cosy - (rows - 1) * STAIR.gap) / rows - STAIR.rise[at];
  const scale = Math.min(room / CARD_H(1), (across * STAIR.share[at]) / CARD_W(1));
  const [w, tall] = [CARD_W(scale), CARD_H(scale)];
  const step = (across - w) / (each - 1);
  const high = tall + STAIR.rise[at];
  const stairH = rows * high + (rows - 1) * STAIR.gap;
  const spoken = VALUES.map(({ rank }) => (JOKER_NAMES[rank] ? t(JOKER_NAMES[rank]) : getCardDisplayRank(rank))).join(", ");
  const strongest = <Text style={styles.end}>{t("rules.strongest")}</Text>;
  return (
    <View style={[styles.values, { height: h }]}>
      <View>
        <View style={[styles.ends, styles.right]}>{!lying && strongest}</View>
        <View testID="rules-values" style={{ height: stairH }} {...a11yGroup(`${t("rules.weakest")}: ${spoken}. ${t("rules.strongest")}`)}>
          {VALUES.map((value, i) => {
            const column = i % each;
            const row = rows - 1 - Math.floor(i / each);
            return (
              <View key={value.id} style={[styles.at, { left: column * step, top: row * (high + STAIR.gap) + STAIR.rise[at] * (1 - column / (each - 1)) }]}>
                <CardView card={value} scale={scale} decorative />
              </View>
            );
          })}
        </View>
        <View style={styles.ends}>
          <Text style={styles.end}>{t("rules.weakest")}</Text>
          {lying && strongest}
        </View>
      </View>
      <View style={[styles.offer, lying && styles.offerWide]}>
        <Text style={[styles.note, lying && styles.noteWide]}>{t("rules.startTutorialSubtitle")}</Text>
        <MenuButton
          label={t("rules.startTutorial")}
          onPress={() => openPage("/tutorial")}
          accessibilityLabel={t("rules.startTutorialA11yLabel")}
          icon={<Ionicons name="school" size={IconSize.m} color={Colors.actionInk} />}
          fullWidth={!lying}
        />
      </View>
    </View>
  );
}

const COMBOS: Record<CombinationType, { cards: Card[]; says: TranslationKey; beats: TranslationKey }> = {
  single: { cards: run(["K"], ["spades"]), says: "rules.comboSingleDesc", beats: "rules.comboSingleBeats" },
  pair: { cards: run(["9", "9"], ["hearts", "clubs"]), says: "rules.comboPairDesc", beats: "rules.comboPairBeats" },
  triple: { cards: run(["7", "7", "7"], ["diamonds", "spades", "hearts"]), says: "rules.comboTripleDesc", beats: "rules.comboTripleBeats" },
  straight: { cards: run(["5", "6", "7", "8", "9"], SUITS), says: "rules.comboStraightDesc", beats: "rules.comboStraightBeats" },
  bomb: { cards: run(["Q", "Q", "Q", "Q"], ["spades", "hearts", "diamonds", "clubs"]), says: "rules.comboBombDesc", beats: "rules.comboBombBeats" },
  royal_straight: { cards: run(["9", "10", "J", "Q", "K"], ["hearts"]), says: "rules.comboRoyalDesc", beats: "rules.comboRoyalBeats" },
};
const TYPES = Object.keys(COMBOS) as CombinationType[];

/** On the smallest phones the keys take more of the page, and a name more of its key. */
const TIGHT_UNDER = 560;
const GRID = { across: 3, share: { tight: 0.57, wide: 0.52 }, side: { tight: Spacing.xs, wide: Spacing.sm }, gap: Spacing.sm, pad: 8, ring: 3, name: 34, most: 170 };
/** A key's name: every word of it whole. */
const WORD = { letter: 0.56, least: 12, full: FontSize.sm };
/** What stands under the cards shown large: at least this much, and with it a leaning card's corner over the middle one. */
const SHOWN = { words: { tight: 142, wide: 116 }, corner: 3, name: { letter: 0.64, least: 18, full: 32 } };
/** The least of its room the fan keeps where a phone's own large text needs more: the words run on below then. */
const FAN_LEAST = 0.25;
/** Of the page, upright, what the keys have. */
const KEYS_H = 0.46;

/** The six ways to play cards as keys, and the one pressed large beside them with what it is and what it beats. */
export function CombosView({ page: { across, h, lying } }: { page: Page }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<CombinationType>("straight");
  const set = lying && across < TIGHT_UNDER ? "tight" : "wide";
  const gridW = lying ? across * GRID.share[set] : across;
  const side = GRID.side[set];
  const gridH = lying ? h : h * KEYS_H;
  const keyW = widthAbreast(gridW, GRID.across, GRID.gap);
  const keyH = Math.min(GRID.most, (gridH - GRID.gap) / 2);
  const longest = Math.max(...TYPES.flatMap((type) => comboName(type, t).split(" ")).map((word) => word.length));
  const wordSize = fitSize(longest, keyW - 2 * side, WORD);
  const within = 2 * (GRID.pad + GRID.ring);
  const largeW = lying ? across - gridW - Spacing.lg : across;
  const largeH = lying ? Math.min(h, 2 * keyH + GRID.gap) : h - gridH - Spacing.lg;
  const [wordsH, setWordsH] = useState(0);
  const { cards, says, beats } = COMBOS[shown];
  const name = comboName(shown, t);
  return (
    <View style={[styles.combos, { height: h }, !lying && styles.upright]}>
      <View style={[styles.grid, { width: gridW }]} accessibilityRole="radiogroup" accessibilityLabel={t("rules.combosSectionLabel")}>
        {TYPES.map((type) => (
          <PictureChoice key={type} label={comboName(type, t)} selected={type === shown} onPress={() => setShown(type)} filled style={{ width: keyW, height: keyH }}>
            <View style={[styles.key, type === shown && styles.keyShown]}>
              <CardFan cards={COMBOS[type].cards} w={keyW - within} h={keyH - GRID.name - within} />
              <View style={[styles.keyName, { marginHorizontal: side - GRID.pad - GRID.ring }]}>
                <Text numberOfLines={2} style={[styles.keyWord, { fontSize: wordSize }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{comboName(type, t)}</Text>
              </View>
            </View>
          </PictureChoice>
        ))}
      </View>
      <View testID="rules-combo" style={[styles.shown, { width: largeW }]}>
        <CardFan key={shown} cards={cards} w={largeW} h={Math.max(FAN_LEAST * largeH, largeH - Math.max(SHOWN.words[set], wordsH + Spacing.xs + SHOWN.corner))} />
        <View style={styles.words} onLayout={(e) => setWordsH(e.nativeEvent.layout.height)}>
          <Text style={[styles.name, { fontSize: fitSize(name.length, largeW, SHOWN.name) }]}>{name}</Text>
          <Text style={styles.says}>{t(says)}</Text>
          <Text style={[styles.says, styles.beats]}>{t(beats)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute" },
  values: { justifyContent: "space-evenly" },
  ends: { flexDirection: "row", justifyContent: "space-between", minHeight: ENDS_H, alignItems: "center" },
  right: { justifyContent: "flex-end", minHeight: 0 },
  end: { fontFamily: Font.title, fontSize: FontSize.md, color: Menu.words },
  offer: { gap: Spacing.sm },
  offerWide: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: Spacing.md },
  note: { ...Type.body, color: Menu.words, textAlign: "center" },
  noteWide: { flexShrink: 1, textAlign: "right" },
  combos: { flexDirection: "row", alignItems: "center", gap: Spacing.lg },
  upright: { flexDirection: "column-reverse" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GRID.gap },
  key: { flex: 1, ...Surface.key, borderRadius: Radius.key, padding: GRID.pad, borderWidth: GRID.ring, borderColor: "transparent" },
  keyShown: { borderColor: Enamel.ivory.lit },
  keyName: { height: GRID.name, justifyContent: "center" },
  keyWord: { fontFamily: Font.title, color: Enamel.slab.ink, textAlign: "center" },
  shown: { justifyContent: "center", alignItems: "center", gap: Spacing.xs },
  words: { alignSelf: "stretch", gap: Spacing.xs },
  name: { fontFamily: Font.display, color: Menu.words, textAlign: "center" },
  says: { ...Type.body, fontSize: FontSize.md, color: Menu.words, textAlign: "center" },
  beats: { fontFamily: Font.title },
});
