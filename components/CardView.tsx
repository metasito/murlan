import React, { useEffect } from "react";
import { View, StyleSheet, Pressable, Image, Platform, type AccessibilityActionEvent, type KeyDownEvent } from "react-native";
import { Asset } from "expo-asset";
import Svg, { Path, G } from "react-native-svg";
import { Card, Suit } from "@/lib/game/gameEngine";
import {
  cardShadow,
  Colors,
  Layer,
  TableLook,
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
  HAND_NEAR_RATIO,
  INDEX_X,
  jokerIndex,
  jokerPath,
  PICTURE_RANKS,
  pictureRect,
  rankPath,
  suitMarksPath,
  ART_FILL,
} from "@/components/cardFaceModel";
import { a11yHidden, a11yState, a11yTabStop, useA11yHint } from "@/lib/a11y";
import { byId, propsEqualExcept } from "@/lib/memo";
import { fetchInTurn } from "@/lib/pictures";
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

function CardFaceArtBase({
  card,
  color,
  w,
  h,
  compact,
}: {
  card: Card;
  color: string;
  w: number;
  h: number;
  /** Too small for a pip field — one centred mark instead. */
  compact: boolean;
}) {
  const suit = card.suit;
  const indexX = w * INDEX_X;
  const { starSize, starY } = jokerIndex(w, h);
  const filled = card.rank === "joker_colored";

  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
      {suit && <Path testID="card-marks" d={`${rankPath(card.rank, w, h)} ${suitMarksPath(suit, faceMarks(card.rank, w, h, compact))}`} fill={color} />}
      {card.isJoker && (
        <>
          <Path d={jokerPath(w, h)} fill={color} />
          <JokerStar x={indexX} y={starY} size={starSize} color={color} filled={filled} />
        </>
      )}
    </Svg>
  );
}

const CardFaceArt = React.memo(
  CardFaceArtBase,
  (a, b) => a.card.id === b.card.id && a.color === b.color && a.w === b.w && a.h === b.h && a.compact === b.compact
);

// Red and black Joker differ by fill as well as by colour, so the two are still
// distinguishable without colour vision.
function JokerStar({
  x, y, size, color, filled,
}: { x: number; y: number; size: number; color: string; filled: boolean }) {
  const k = size / 10;
  return (
    <G transform={`translate(${x},${y}) scale(${k})`}>
      <Path
        d="M0,-5 L1.5,-1.5 L5,-1.2 L2.3,1.3 L3.1,4.8 L0,2.8 L-3.1,4.8 L-2.3,1.3 L-5,-1.2 L-1.5,-1.5 Z"
        fill={filled ? color : "none"}
        stroke={color}
        strokeWidth={filled ? 0 : 1.2}
      />
    </G>
  );
}

// ─── Pictures ─────────────────────────────────────────────────────────────────
//
// One flat picture per court, ace and joker (docs/CARD-ART.md). Its
// enamel is the suit's, so a four-colour deck has its own clubs and diamonds.
//
// Each key is a function so Metro can statically resolve the require() calls,
// the same shape lib/device/soundAssets.ts uses.
const FACE_PICTURES: Record<string, () => number> = {
  J_clubs: () => require("../assets/images/cards/faces/jack_of_clubs.webp") as number,
  J_diamonds: () => require("../assets/images/cards/faces/jack_of_diamonds.webp") as number,
  J_hearts: () => require("../assets/images/cards/faces/jack_of_hearts.webp") as number,
  J_spades: () => require("../assets/images/cards/faces/jack_of_spades.webp") as number,
  Q_clubs: () => require("../assets/images/cards/faces/queen_of_clubs.webp") as number,
  Q_diamonds: () => require("../assets/images/cards/faces/queen_of_diamonds.webp") as number,
  Q_hearts: () => require("../assets/images/cards/faces/queen_of_hearts.webp") as number,
  Q_spades: () => require("../assets/images/cards/faces/queen_of_spades.webp") as number,
  K_clubs: () => require("../assets/images/cards/faces/king_of_clubs.webp") as number,
  K_diamonds: () => require("../assets/images/cards/faces/king_of_diamonds.webp") as number,
  K_hearts: () => require("../assets/images/cards/faces/king_of_hearts.webp") as number,
  K_spades: () => require("../assets/images/cards/faces/king_of_spades.webp") as number,
  A_clubs: () => require("../assets/images/cards/faces/ace_of_clubs.webp") as number,
  A_diamonds: () => require("../assets/images/cards/faces/ace_of_diamonds.webp") as number,
  A_hearts: () => require("../assets/images/cards/faces/ace_of_hearts.webp") as number,
  A_spades: () => require("../assets/images/cards/faces/ace_of_spades.webp") as number,
  joker_colored: () => require("../assets/images/cards/faces/joker_colored.webp") as number,
  joker_bw: () => require("../assets/images/cards/faces/joker_bw.webp") as number,
};

const FOUR_COLOUR_PICTURES: Record<string, () => number> = {
  ...FACE_PICTURES,
  J_clubs: () => require("../assets/images/cards/faces/jack_of_clubs_green.webp") as number,
  J_diamonds: () => require("../assets/images/cards/faces/jack_of_diamonds_blue.webp") as number,
  Q_clubs: () => require("../assets/images/cards/faces/queen_of_clubs_green.webp") as number,
  Q_diamonds: () => require("../assets/images/cards/faces/queen_of_diamonds_blue.webp") as number,
  K_clubs: () => require("../assets/images/cards/faces/king_of_clubs_green.webp") as number,
  K_diamonds: () => require("../assets/images/cards/faces/king_of_diamonds_blue.webp") as number,
  A_clubs: () => require("../assets/images/cards/faces/ace_of_clubs_green.webp") as number,
  A_diamonds: () => require("../assets/images/cards/faces/ace_of_diamonds_blue.webp") as number,
};

const deckPictures = (fourColour: boolean) => (fourColour ? FOUR_COLOUR_PICTURES : FACE_PICTURES);
const useDeckPictures = () => deckPictures(useTableChoices().fourColourSuits);

const warmed = new Set<boolean>();
const WARM_AT_ONCE = 6;

/**
 * Fetches the pictures of a deck, the backs and the stock once per session, so
 * a card arriving from an opponent's hand is already decoded when it lands
 * rather than popping in a beat later (#838). Fire-and-forget: a rejected load
 * leaves a card with no art rather than throwing into the table.
 */
export function warmCardArt(fourColour: boolean): void {
  if (warmed.has(fourColour)) return;
  warmed.add(fourColour);
  // The stock first: every card thrown is drawn on it, whatever its face.
  const art = [STOCK_ART, ...HELD_STOCK_ART, ...Object.values(deckPictures(fourColour)), ...Object.values(BACK_ART)].map((load) => load());
  if (Platform.OS !== "web") {
    Asset.loadAsync(art).catch(() => undefined);
    return;
  }
  // The web's `Image` draws nothing on its first render for a picture its own loader has not had. A few at a time: all of them at once hold up a frame.
  const few = Array.from({ length: Math.ceil(art.length / WARM_AT_ONCE) }, (_, i) => art.slice(i * WARM_AT_ONCE, (i + 1) * WARM_AT_ONCE));
  void fetchInTurn(few, () => true);
}

/** Warms the deck in play, and the other one once the player turns to it. */
export function useWarmCardArt(): void {
  const { fourColourSuits } = useTableChoices();
  useEffect(() => warmCardArt(fourColourSuits), [fourColourSuits]);
}

function FacePicture({ card, w, h }: { card: Card; w: number; h: number }) {
  const source = useDeckPictures()[card.suit ? `${card.rank}_${card.suit}` : card.rank];
  if (!source) return null;
  return <Image source={source()} style={[styles.picture, pictureRect(w, h)]} resizeMode="contain" fadeDuration={0} {...a11yHidden()} />;
}

// ─── Card back and stock ──────────────────────────────────────────────────────
//
// Baked by scripts/bake-card-art.mjs; tests/tooling/cardArt.test.ts fails on a stale one.

const BACK_ART: Record<CardBackId, () => number> = {
  smeraldo:   () => require("../assets/images/cards/back_smeraldo.webp") as number,
  oro:        () => require("../assets/images/cards/back_oro.webp") as number,
  rubino:     () => require("../assets/images/cards/back_rubino.webp") as number,
  zaffiro:    () => require("../assets/images/cards/back_zaffiro.webp") as number,
  inchiostro: () => require("../assets/images/cards/back_inchiostro.webp") as number,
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
  { px: CARD_BACK_W(BAKED.largeBack), picture: LARGE_BACK[id] },
];
const BACK_COPIES = Object.fromEntries(CARD_BACK_IDS.map((id) => [id, backCopies(id)])) as Record<CardBackId, readonly Copy[]>;

/** Pixels a turned back is given for each it is drawn over: with one only, the turn blurs its gold line. */
const TURNED = 1.5;
/** The picture of a back standing in a fan, sharp where it is drawn `w` across. */
export const useBackArt = (id: CardBackId, w: number): number => useSharp(BACK_COPIES[id], w * TURNED);

const STOCK_ART = () => require("../assets/images/cards/stock.webp") as number;
/** The stock a hand holds, darker by a step towards the hand's ends. */
const HELD_STOCK_ART = [
  () => require("../assets/images/cards/stock_held.webp") as number,
  () => require("../assets/images/cards/stock_held_out.webp") as number,
  () => require("../assets/images/cards/stock_held_end.webp") as number,
];
const LARGE_STOCK_ART = () => require("../assets/images/cards/large/stock.webp") as number;
const LARGE_HELD_STOCK_ART = [
  () => require("../assets/images/cards/large/stock_held.webp") as number,
  () => require("../assets/images/cards/large/stock_held_out.webp") as number,
  () => require("../assets/images/cards/large/stock_held_end.webp") as number,
];
const stockCopies = (small: () => number, large: () => number): readonly Copy[] => [
  { px: inDensities(CARD_W(BAKED.table)), picture: small },
  { px: CARD_W(BAKED.largeStock), picture: large },
];
const STOCK_COPIES = stockCopies(STOCK_ART, LARGE_STOCK_ART);
/** Brings the stock of a card about to be drawn face up at `scale`, so that the first one thrown is as sharp as the rest. */
export const useWarmStock = (scale: number): void => void useSharp(STOCK_COPIES, CARD_W(scale));
const HELD_STOCK_COPIES = HELD_STOCK_ART.map((small, i) => stockCopies(small, LARGE_HELD_STOCK_ART[i]));

/**
 * Android decodes a picture off the main thread the first time it is drawn, so an opponent's king would leave
 * its fan without one. It draws at once a picture another view holds: this one holds every face's, and the stock of a card drawn at `scale`.
 */
export function HeldCardArt({ scale }: { scale: number }) {
  const pictures = useDeckPictures();
  const stock = useSharp(STOCK_COPIES, CARD_W(scale));
  if (Platform.OS !== "android") return null;
  const art = [...Object.values(pictures).map((load) => load()), stock];
  return (
    <View pointerEvents="none" style={styles.unseen} {...a11yHidden()}>
      {art.map((source, i) => (
        <Image key={i} testID="held-art" source={source} resizeMode="stretch" fadeDuration={0} style={styles.unseen} />
      ))}
    </View>
  );
}

// ─── CardView ─────────────────────────────────────────────────────────────────

/** The turn, in degrees, a card has at the far end of a full hand, where it has lost the most light. */
const END_TURN = 7;
const heldStock = (turn: number) => HELD_STOCK_COPIES[Math.round((HELD_STOCK_COPIES.length - 1) * Math.min(1, Math.abs(turn) / END_TURN) ** 2)];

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
  /** The turn, in degrees, the viewer's hand holds this card at: it shades the card at its left and is lit by its place in the hand. */
  heldTurn?: number;
  /** Too small for a pip field — one centred mark instead, and no picture but a joker's. */
  compact?: boolean;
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
  heldTurn,
  compact = false,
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
  const suitColors = useSuitColors();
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
  const sheet = useSharp(
    faceDown ? BACK_COPIES[backKey] : heldTurn === undefined ? STOCK_COPIES : heldStock(heldTurn),
    heldTurn === undefined ? w : w * HAND_NEAR_RATIO
  );
  const shadow = cardShadow(faceDown ? "back" : selected ? "lifted" : heldTurn === undefined ? "face" : "held");

  if (faceDown) {
    const backStyle = {
      borderRadius: cardRadius(w),
      ...shadow,
    };
    return (
      <View style={style}>
        <View
          testID="card-box-back"
          style={[styles.card, { width: w, height: h }, styles.cardBack, backStyle]}
        >
          <Image source={sheet} style={ART_FILL} resizeMode="stretch" fadeDuration={0} {...a11yHidden()} />
        </View>
      </View>
    );
  }

  const stockStyle = { borderRadius: cardRadius(w), ...shadow };

  const color = card.isJoker
    ? card.rank === "joker_colored" ? Colors.heart : Colors.cardInk
    : card.suit ? suitColors[card.suit] : Colors.spade;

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
          style={[styles.card, styles.stock, heldTurn !== undefined && styles.heldStock, { width: w, height: h + tail }, stockStyle]}
        >
          {selectedHint.node}
          <Image source={sheet} style={ART_FILL} resizeMode="stretch" fadeDuration={0} {...a11yHidden()} />
          {(card.isJoker || (!compact && PICTURE_RANKS.has(card.rank))) && <FacePicture card={card} w={w} h={h} />}
          <CardFaceArt card={card} color={color} w={w} h={h} compact={compact} />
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
        // boxes rather than one because `styles.card` clips to its own rounded
        // corners, and a strip narrower than the card would clip the art with it.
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
    backgroundColor: Colors.cardPaper,
    borderWidth: 1,
    borderColor: Colors.cardEdge,
    overflow: "hidden",
    ...edgeAntialiased,
  },
  cardBack: {
    backgroundColor: TableLook.ivory,
    zIndex: Layer.table,
  },
  // A solid view under the card rather than a shadow layer: nothing to mask, on the felt or off it.
  stock: { zIndex: Layer.table },
  /** Its edge is in the picture. */
  heldStock: { borderWidth: 0 },
  picture: { position: "absolute" },
  /** With a size, or Android would ask for no picture. */
  unseen: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
