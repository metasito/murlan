import React, { useEffect, useState } from "react";
import { View, StyleSheet, Pressable, Image, Platform, type AccessibilityActionEvent, type ImageStyle, type KeyDownEvent } from "react-native";
import { Asset } from "expo-asset";
import Svg, { Path } from "react-native-svg";
import { Card, Suit } from "@/lib/game/gameEngine";
import {
  cardShadow,
  Colors,
  Layer,
} from "@/lib/theme";
import { CARD_BACK_IDS, cardBackId, useCardBackId, type CardBackId } from "@/lib/cosmetics";
import { useTranslation } from "@/lib/i18n";
import { useTableChoices } from "@/context/SettingsContext";
import { cardSpokenName } from "@/lib/cardNames";
import {
  BAKED,
  CARD_BACK_H,
  CARD_BACK_W,
  CARD_H,
  CARD_W,
  cardRadius,
  faceMarks,
  INDEX_X,
  jokerIndex,
  jokerPath,
  jokerStarPath,
  PICTURE_RANKS,
  rankPath,
  suitMarksPath,
  ART_FILL,
} from "@/components/cardFaceModel";
import { a11yHidden, a11yState, a11yTabStop, useA11yHint } from "@/lib/a11y";
import { byId, propsEqualExcept } from "@/lib/memo";
import { fetchInTurn, usePicture } from "@/lib/pictures";
import { inDensities, useSharp, type Copy } from "@/lib/sharp";

// Suit → colour. `Suit` is plural ("spades") while the theme tokens are singular
// ("spade"), so the mapping has to be explicit. Typed as Record<Suit, string> so
// the compiler catches a missing or misspelled suit instead of silently
// yielding undefined.
export const SUIT_COLORS: Record<Suit, string> = {
  spades: Colors.spade,
  hearts: Colors.heart,
  diamonds: Colors.diamond,
  clubs: Colors.club,
};

export const FOUR_COLOUR_SUIT_COLORS: Record<Suit, string> = {
  ...SUIT_COLORS,
  diamonds: Colors.diamondBlue,
  clubs: Colors.clubGreen,
};

export function useSuitColors(): Record<Suit, string> {
  return useTableChoices().fourColourSuits ? FOUR_COLOUR_SUIT_COLORS : SUIT_COLORS;
}

// ─── Card face art ────────────────────────────────────────────────────────────

/** A face's marks drawn flat, where its picture has yet to come: a card is never without its rank. */
function FlatMarks({ card, w, h }: { card: Card; w: number; h: number }) {
  const suitColors = useSuitColors();
  const { suit, rank } = card;
  const color = suit ? suitColors[suit] : rank === "joker_colored" ? Colors.heart : Colors.cardInk;
  const { starSize, starY } = jokerIndex(w, h);
  const d = suit
    ? `${rankPath(rank, w, h)} ${suitMarksPath(suit, faceMarks(rank, w, h))}`
    : `${jokerPath(w, h)} ${jokerStarPath(w * INDEX_X, starY, starSize, rank === "joker_colored")}`;
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path testID="card-marks" d={d} fill={color} />
    </Svg>
  );
}

// ─── Pictures ─────────────────────────────────────────────────────────────────
//
// One flat picture per card, paper, marks and figure (docs/CARD-ART.md), for every size it is drawn at.
// A four-colour deck has its own clubs and diamonds.
//
// Each key is a function so Metro can statically resolve the require() calls,
// the same shape lib/device/soundAssets.ts uses.
const FACE_PICTURES: Record<string, () => number> = {
  "2_clubs": () => require("../assets/images/cards/faces/2_of_clubs.webp") as number,
  "3_clubs": () => require("../assets/images/cards/faces/3_of_clubs.webp") as number,
  "4_clubs": () => require("../assets/images/cards/faces/4_of_clubs.webp") as number,
  "5_clubs": () => require("../assets/images/cards/faces/5_of_clubs.webp") as number,
  "6_clubs": () => require("../assets/images/cards/faces/6_of_clubs.webp") as number,
  "7_clubs": () => require("../assets/images/cards/faces/7_of_clubs.webp") as number,
  "8_clubs": () => require("../assets/images/cards/faces/8_of_clubs.webp") as number,
  "9_clubs": () => require("../assets/images/cards/faces/9_of_clubs.webp") as number,
  "10_clubs": () => require("../assets/images/cards/faces/10_of_clubs.webp") as number,
  J_clubs: () => require("../assets/images/cards/faces/jack_of_clubs.webp") as number,
  Q_clubs: () => require("../assets/images/cards/faces/queen_of_clubs.webp") as number,
  K_clubs: () => require("../assets/images/cards/faces/king_of_clubs.webp") as number,
  A_clubs: () => require("../assets/images/cards/faces/ace_of_clubs.webp") as number,
  "2_diamonds": () => require("../assets/images/cards/faces/2_of_diamonds.webp") as number,
  "3_diamonds": () => require("../assets/images/cards/faces/3_of_diamonds.webp") as number,
  "4_diamonds": () => require("../assets/images/cards/faces/4_of_diamonds.webp") as number,
  "5_diamonds": () => require("../assets/images/cards/faces/5_of_diamonds.webp") as number,
  "6_diamonds": () => require("../assets/images/cards/faces/6_of_diamonds.webp") as number,
  "7_diamonds": () => require("../assets/images/cards/faces/7_of_diamonds.webp") as number,
  "8_diamonds": () => require("../assets/images/cards/faces/8_of_diamonds.webp") as number,
  "9_diamonds": () => require("../assets/images/cards/faces/9_of_diamonds.webp") as number,
  "10_diamonds": () => require("../assets/images/cards/faces/10_of_diamonds.webp") as number,
  J_diamonds: () => require("../assets/images/cards/faces/jack_of_diamonds.webp") as number,
  Q_diamonds: () => require("../assets/images/cards/faces/queen_of_diamonds.webp") as number,
  K_diamonds: () => require("../assets/images/cards/faces/king_of_diamonds.webp") as number,
  A_diamonds: () => require("../assets/images/cards/faces/ace_of_diamonds.webp") as number,
  "2_hearts": () => require("../assets/images/cards/faces/2_of_hearts.webp") as number,
  "3_hearts": () => require("../assets/images/cards/faces/3_of_hearts.webp") as number,
  "4_hearts": () => require("../assets/images/cards/faces/4_of_hearts.webp") as number,
  "5_hearts": () => require("../assets/images/cards/faces/5_of_hearts.webp") as number,
  "6_hearts": () => require("../assets/images/cards/faces/6_of_hearts.webp") as number,
  "7_hearts": () => require("../assets/images/cards/faces/7_of_hearts.webp") as number,
  "8_hearts": () => require("../assets/images/cards/faces/8_of_hearts.webp") as number,
  "9_hearts": () => require("../assets/images/cards/faces/9_of_hearts.webp") as number,
  "10_hearts": () => require("../assets/images/cards/faces/10_of_hearts.webp") as number,
  J_hearts: () => require("../assets/images/cards/faces/jack_of_hearts.webp") as number,
  Q_hearts: () => require("../assets/images/cards/faces/queen_of_hearts.webp") as number,
  K_hearts: () => require("../assets/images/cards/faces/king_of_hearts.webp") as number,
  A_hearts: () => require("../assets/images/cards/faces/ace_of_hearts.webp") as number,
  "2_spades": () => require("../assets/images/cards/faces/2_of_spades.webp") as number,
  "3_spades": () => require("../assets/images/cards/faces/3_of_spades.webp") as number,
  "4_spades": () => require("../assets/images/cards/faces/4_of_spades.webp") as number,
  "5_spades": () => require("../assets/images/cards/faces/5_of_spades.webp") as number,
  "6_spades": () => require("../assets/images/cards/faces/6_of_spades.webp") as number,
  "7_spades": () => require("../assets/images/cards/faces/7_of_spades.webp") as number,
  "8_spades": () => require("../assets/images/cards/faces/8_of_spades.webp") as number,
  "9_spades": () => require("../assets/images/cards/faces/9_of_spades.webp") as number,
  "10_spades": () => require("../assets/images/cards/faces/10_of_spades.webp") as number,
  J_spades: () => require("../assets/images/cards/faces/jack_of_spades.webp") as number,
  Q_spades: () => require("../assets/images/cards/faces/queen_of_spades.webp") as number,
  K_spades: () => require("../assets/images/cards/faces/king_of_spades.webp") as number,
  A_spades: () => require("../assets/images/cards/faces/ace_of_spades.webp") as number,
  joker_colored: () => require("../assets/images/cards/faces/joker_colored.webp") as number,
  joker_bw: () => require("../assets/images/cards/faces/joker_bw.webp") as number,
};

const FOUR_COLOUR_PICTURES: Record<string, () => number> = {
  ...FACE_PICTURES,
  "2_clubs": () => require("../assets/images/cards/faces/2_of_clubs_green.webp") as number,
  "3_clubs": () => require("../assets/images/cards/faces/3_of_clubs_green.webp") as number,
  "4_clubs": () => require("../assets/images/cards/faces/4_of_clubs_green.webp") as number,
  "5_clubs": () => require("../assets/images/cards/faces/5_of_clubs_green.webp") as number,
  "6_clubs": () => require("../assets/images/cards/faces/6_of_clubs_green.webp") as number,
  "7_clubs": () => require("../assets/images/cards/faces/7_of_clubs_green.webp") as number,
  "8_clubs": () => require("../assets/images/cards/faces/8_of_clubs_green.webp") as number,
  "9_clubs": () => require("../assets/images/cards/faces/9_of_clubs_green.webp") as number,
  "10_clubs": () => require("../assets/images/cards/faces/10_of_clubs_green.webp") as number,
  J_clubs: () => require("../assets/images/cards/faces/jack_of_clubs_green.webp") as number,
  Q_clubs: () => require("../assets/images/cards/faces/queen_of_clubs_green.webp") as number,
  K_clubs: () => require("../assets/images/cards/faces/king_of_clubs_green.webp") as number,
  A_clubs: () => require("../assets/images/cards/faces/ace_of_clubs_green.webp") as number,
  "2_diamonds": () => require("../assets/images/cards/faces/2_of_diamonds_blue.webp") as number,
  "3_diamonds": () => require("../assets/images/cards/faces/3_of_diamonds_blue.webp") as number,
  "4_diamonds": () => require("../assets/images/cards/faces/4_of_diamonds_blue.webp") as number,
  "5_diamonds": () => require("../assets/images/cards/faces/5_of_diamonds_blue.webp") as number,
  "6_diamonds": () => require("../assets/images/cards/faces/6_of_diamonds_blue.webp") as number,
  "7_diamonds": () => require("../assets/images/cards/faces/7_of_diamonds_blue.webp") as number,
  "8_diamonds": () => require("../assets/images/cards/faces/8_of_diamonds_blue.webp") as number,
  "9_diamonds": () => require("../assets/images/cards/faces/9_of_diamonds_blue.webp") as number,
  "10_diamonds": () => require("../assets/images/cards/faces/10_of_diamonds_blue.webp") as number,
  J_diamonds: () => require("../assets/images/cards/faces/jack_of_diamonds_blue.webp") as number,
  Q_diamonds: () => require("../assets/images/cards/faces/queen_of_diamonds_blue.webp") as number,
  K_diamonds: () => require("../assets/images/cards/faces/king_of_diamonds_blue.webp") as number,
  A_diamonds: () => require("../assets/images/cards/faces/ace_of_diamonds_blue.webp") as number,
};

const deckPictures = (fourColour: boolean) => (fourColour ? FOUR_COLOUR_PICTURES : FACE_PICTURES);
const useDeckPictures = () => deckPictures(useTableChoices().fourColourSuits);

/** The faces whose picture can be drawn at once. */
const arrived = new Set<number>();

const warmed = new Set<boolean>();
const WARM_AT_ONCE = 6;

/**
 * Fetches the pictures of a deck and the backs once per session, so
 * a card arriving from an opponent's hand is already decoded when it lands
 * rather than popping in a beat later (#838). Fire-and-forget: a rejected load
 * leaves a card with its flat marks rather than throwing into the table.
 */
export function warmCardArt(fourColour: boolean): void {
  if (warmed.has(fourColour)) return;
  warmed.add(fourColour);
  const art = [...Object.values(deckPictures(fourColour)), ...Object.values(BACK_ART)].map((load) => load());
  if (Platform.OS !== "web") {
    Asset.loadAsync(art).catch(() => undefined);
    return;
  }
  // A picture the browser has not fetched yet is a hole in its first frame. A few at a time: all of them at once hold up a frame.
  const few = Array.from({ length: Math.ceil(art.length / WARM_AT_ONCE) }, (_, i) => art.slice(i * WARM_AT_ONCE, (i + 1) * WARM_AT_ONCE));
  void fetchInTurn(few, () => true, (picture) => arrived.add(picture));
}

/** Warms the deck in play, and the other one once the player turns to it. */
export function useWarmCardArt(): void {
  const { fourColourSuits } = useTableChoices();
  useEffect(() => warmCardArt(fourColourSuits), [fourColourSuits]);
}

function FacePicture({ card, w, h, corner }: { card: Card; w: number; h: number; corner: ImageStyle }) {
  const picture = useDeckPictures()[card.suit ? `${card.rank}_${card.suit}` : card.rank]();
  const { asked, onError, onLoad } = usePicture(picture);
  const [came, setCame] = useState<number | null>(null);
  // The compiler keeps what `arrived` answered until something this reads changes: the state has to say which came.
  const here = came === picture || arrived.has(picture);
  const land = () => {
    // The web's next `Image` of it draws at once only if its loader was asked for it, whatever this one has shown.
    if (Platform.OS === "web") void fetchInTurn([[picture]], () => true, (known) => arrived.add(known));
    else arrived.add(picture);
    setCame(picture);
    onLoad?.();
  };
  return (
    <>
      {!here && <FlatMarks card={card} w={w} h={h} />}
      <Image key={asked} source={picture} style={[styles.picture, corner, { width: w, height: h }]} resizeMode="stretch" fadeDuration={0} onLoad={here ? undefined : land} onError={onError} {...a11yHidden()} />
    </>
  );
}

// ─── Card back ────────────────────────────────────────────────────────────────
//
// Baked by scripts/bake-card-art.mjs; tests/tooling/cardArt.test.ts fails on a stale one.

const BACK_ART: Record<CardBackId, () => number> = {
  smeraldo:   () => require("../assets/images/cards/back_smeraldo.webp") as number,
  oro:        () => require("../assets/images/cards/back_oro.webp") as number,
  rubino:     () => require("../assets/images/cards/back_rubino.webp") as number,
  zaffiro:    () => require("../assets/images/cards/back_zaffiro.webp") as number,
  inchiostro: () => require("../assets/images/cards/back_inchiostro.webp") as number,
};

/** The backs at a table in a browser, which knows none of the densities above. */
const MID_BACK: Record<CardBackId, () => number> = {
  smeraldo:   () => require("../assets/images/cards/mid/back_smeraldo.webp") as number,
  oro:        () => require("../assets/images/cards/mid/back_oro.webp") as number,
  rubino:     () => require("../assets/images/cards/mid/back_rubino.webp") as number,
  zaffiro:    () => require("../assets/images/cards/mid/back_zaffiro.webp") as number,
  inchiostro: () => require("../assets/images/cards/mid/back_inchiostro.webp") as number,
};

/** The backs drawn past the table's own size: as a page's subject, and at the table of a large window. */
const LARGE_BACK: Record<CardBackId, () => number> = {
  smeraldo:   () => require("../assets/images/cards/large/back_smeraldo.webp") as number,
  oro:        () => require("../assets/images/cards/large/back_oro.webp") as number,
  rubino:     () => require("../assets/images/cards/large/back_rubino.webp") as number,
  zaffiro:    () => require("../assets/images/cards/large/back_zaffiro.webp") as number,
  inchiostro: () => require("../assets/images/cards/large/back_inchiostro.webp") as number,
};

const backCopies = (id: CardBackId): readonly Copy[] => [
  { px: inDensities(CARD_BACK_W(BAKED.table)), picture: BACK_ART[id] },
  { px: CARD_BACK_W(BAKED.midBack), picture: MID_BACK[id] },
  { px: CARD_BACK_W(BAKED.largeBack), picture: LARGE_BACK[id] },
];
const BACK_COPIES = Object.fromEntries(CARD_BACK_IDS.map((id) => [id, backCopies(id)])) as Record<CardBackId, readonly Copy[]>;

/** Pixels a turned back is given for each it is drawn over: with one only, the turn blurs its gold line. */
const TURNED = 1.5;
/** The picture of a back standing in a fan, sharp where it is drawn `w` across. */
export const useBackArt = (id: CardBackId, w: number): number => useSharp(BACK_COPIES[id], w * TURNED);

/**
 * Android decodes a picture off the main thread the first time it is drawn, so an opponent's king would leave
 * its fan without its crown. It draws at once a picture another view holds: this one holds every figure's.
 */
export function HeldCardArt() {
  const pictures = useDeckPictures();
  if (Platform.OS !== "android") return null;
  const figures = Object.keys(pictures).filter((key) => PICTURE_RANKS.has(key.split("_")[0]) || key.startsWith("joker"));
  return (
    <View pointerEvents="none" style={styles.unseen} {...a11yHidden()}>
      {figures.map((key) => {
        const picture = pictures[key]();
        return <Image key={key} testID="held-art" source={picture} resizeMode="stretch" fadeDuration={0} style={styles.unseen} onLoad={() => arrived.add(picture)} />;
      })}
    </View>
  );
}

// ─── CardView ─────────────────────────────────────────────────────────────────

/** The finger-down acknowledgement: how far a pressed card rises, in points, and tips, in degrees. */
export const PRESS_RISE = -3;
export const PRESS_TILT = -1.5;
const ACTIVATE = "activate";
const ACTIVATE_KEYS = new Set(["Enter", " "]);

interface CardViewProps {
  card: Card;
  selected?: boolean;
  /**
   * A screen reader's activate, and Enter and Space, with no touch of its own: a hand card's
   * finger belongs to the row's tap (`components/table/hand.tsx`).
   */
  onActivate?: () => void;
  /** Multiplies the base card size (face 64×90, back 35×49 at scale 1). */
  scale?: number;
  /** Points of blank stock below a face laid out for `scale`: a hand's card runs on past the screen's edge. */
  tail?: number;
  faceDown?: boolean;
  /**
   * Draw a specific back rather than the one the player chose. For offering
   * the choice itself — a picker showing five backs cannot show five copies
   * of the current one.
   */
  backId?: CardBackId;
  disabled?: boolean;
  style?: object;
  /**
   * The width this card can be tapped on, when a neighbour is drawn over the
   * rest of it. A hand overlaps its cards, so all but the last expose a strip
   * narrower than they are, and a tap resolved at the card's own centre — where
   * a pointer driver aims — lands on the neighbour. Defaults to the full width.
   */
  hitWidth?: number;
  /**
   * Names the pressable rather than the card box inside it, because the two are
   * different targets: a driver aims at the centre of what it is given, and the
   * card's own centre is under the neighbour drawn over it. Only the strip
   * resolves to this card.
   */
  testID?: string;
  /**
   * The card is the visual content of an enclosing labelled control, so it
   * must not also announce itself — otherwise a screen reader reads the same
   * card twice, once for the wrapper and once for this.
   */
  decorative?: boolean;
  /**
   * What tapping this card does right now, when that is not the ordinary
   * "play it". Takes the place of the selected hint rather than joining it —
   * `accessibilityState.selected` already carries the selection.
   */
  hint?: string;
  /**
   * Discrete equivalents of a gesture this card also answers, for assistive
   * technology only (WCAG 2.5.7). They cost no pixels and appear to nobody
   * else — the same shape `Slider` and `ReplayControls` already use.
   *
   * `accessibilityActions` is half the answer and only the native half:
   * react-native-web forwards it nowhere, so on web the arrow keys below are
   * the whole of it. A drag with no keyboard equivalent fails the criterion
   * outright on the surface this app actually ships.
   */
  a11yActions?: { name: string; label?: string }[];
  onA11yAction?: (name: string) => void;
  /** In a row that is one tab stop, whether this card holds it. */
  tabStop?: boolean;
}

function CardViewBase({
  card,
  selected = false,
  onActivate,
  scale = 1,
  tail = 0,
  faceDown = false,
  backId,
  disabled = false,
  style,
  decorative = false,
  hitWidth,
  testID,
  hint,
  a11yActions,
  onA11yAction,
  tabStop,
}: CardViewProps) {
  const { t } = useTranslation();
  const selectedHint = useA11yHint(
    decorative ? undefined : (hint ?? (selected ? t("cardView.selectedA11yHint") : undefined))
  );
  const chosenBack = useCardBackId();
  const backKey = backId ? cardBackId(backId) : chosenBack;

  const interactive = !!onActivate && !disabled;
  const handleActivate = () => {
    if (interactive) onActivate?.();
  };

  const w = faceDown ? CARD_BACK_W(scale) : CARD_W(scale);
  const h = faceDown ? CARD_BACK_H(scale) : CARD_H(scale);
  const back = useSharp(BACK_COPIES[backKey], CARD_BACK_W(scale));
  const radius = cardRadius(w);
  /** The art is cut to the card's corners by itself: the card has a shadow, so it may not clip (components/parts/Frame.tsx). */
  const corner = { ...(tail > 0 ? { borderTopLeftRadius: radius, borderTopRightRadius: radius } : { borderRadius: radius }), ...edgeAntialiased };
  const stock = [styles.card, { width: w, height: h + tail, borderRadius: radius }, cardShadow(faceDown ? "back" : selected ? "lifted" : "face")];

  if (faceDown) {
    return (
      <View style={style}>
        <View
          testID="card-box-back"
          style={stock}
        >
          <Image source={back} style={[ART_FILL, corner]} resizeMode="stretch" fadeDuration={0} {...a11yHidden()} />
        </View>
      </View>
    );
  }

  const webKeys =
    Platform.OS === "web" && onActivate !== undefined
      ? {
          onKeyDown: (e: KeyDownEvent) => {
            if (!ACTIVATE_KEYS.has(e.nativeEvent.key)) return;
            e.preventDefault();
            handleActivate();
          },
        }
      : {};
  const actions = onActivate ? [{ name: ACTIVATE }, ...(a11yActions ?? [])] : a11yActions;
  const onAction = (name: string) => {
    if (onActivate && name === ACTIVATE) handleActivate();
    else onA11yAction?.(name);
  };

  const boxStyle = { width: hitWidth ?? w, height: h };
  const named = decorative ? undefined : cardSpokenName(card, t);
  const actionProps = {
    accessibilityActions: actions,
    onAccessibilityAction: onA11yAction || onActivate ? (e: AccessibilityActionEvent) => onAction(e.nativeEvent.actionName) : undefined,
  };
  const drawn = (
    <>
        {/* Named because it is not the same box as the pressable around it: in
            a hand, that one is only the strip this card exposes. Anything
            measuring what the player *sees* has to measure this.

            It takes no hits, which is what makes the strip above the only box
            deciding which card a tap belongs to. The ink overflows the strip,
            and the platforms do not agree about that overflow on their own: the
            web hit-tests it and lets paint order settle which card wins, while
            UIKit does not hit-test outside a view's bounds at all. */}
        <View
          testID="card-box"
          pointerEvents="none"
          style={stock}
        >
          {selectedHint.node}
          <FacePicture card={card} w={w} h={h} corner={corner} />
        </View>
    </>
  );

  if (!onActivate) {
    return (
      <View style={style}>
        <View
          testID={testID}
          accessible={!decorative}
          accessibilityRole={decorative ? undefined : "image"}
          accessibilityLabel={named}
          {...a11yHidden(decorative)}
          {...selectedHint.props}
          {...actionProps}
          style={boxStyle}
        >
          {drawn}
        </View>
      </View>
    );
  }

  return (
    <View style={style}>
      <Pressable
        testID={testID}
        disabled={!interactive}
        {...a11yHidden(decorative)}
        accessibilityLabel={named}
        // One momentarily disabled stays a button reporting itself unavailable:
        // dropping the role would make the hand vanish and reappear in the
        // button rotation every turn.
        {...a11yState({ role: "button", selected, disabled: !interactive })}
        {...selectedHint.props}
        {...actionProps}
        {...webKeys}
        {...a11yTabStop(tabStop)}
        // The pressable is the tap strip; the view inside it is the card. Two
        // boxes rather than one because a strip narrower than the card would
        // squeeze the art with it.
        style={boxStyle}
      >
        {drawn}
      </Pressable>
    </View>
  );
}

/**
 * A card id is `rank_suit` (lib/game/gameEngine.ts createDeck), so equal ids mean an
 * identical face. That is what lets this compare by id: every `game:state`
 * arrives as fresh JSON, so the card objects are new on every server message
 * even when nothing about the hand changed.
 */
const cardViewPropsEqual = propsEqualExcept<CardViewProps>({ card: byId });

export const CardView = React.memo(CardViewBase, cardViewPropsEqual);
CardView.displayName = "CardView";

// iOS antialiases only the edges of a layer whose own transform rotates, skews or has perspective
// (RCTViewComponentView.mm), never of the children of a rotated one, so a card's edge layers carry
// a perspective, which leaves a flat layer where it was.
const edgeAntialiased = Platform.select({ ios: { transform: [{ perspective: 1000 }] } });

const styles = StyleSheet.create({
  card: {
    // The paper's own foot, which a card's tail goes on from.
    backgroundColor: Colors.cardPaperEdge,
    zIndex: Layer.table,
    ...edgeAntialiased,
  },
  picture: { position: "absolute", left: 0, top: 0 },
  /** With a size, or Android would ask for no picture. */
  unseen: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
