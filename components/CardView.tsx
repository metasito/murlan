import React, { useContext } from "react";
import { View, StyleSheet, Pressable, Image, Platform, type KeyDownEvent, type StyleProp, type ViewStyle } from "react-native";
import { TableText } from "@/components/table/TableText";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { Felt } from "@/components/table/cardRects";
import { Asset } from "expo-asset";
import Svg, { Path, G } from "react-native-svg";
import { Card, Suit, getCardDisplayRank } from "@/lib/game/gameEngine";
import {
  cardContact,
  cardShadow,
  Colors,
  Font,
  Layer,
  withAlpha,
} from "@/lib/theme";
import { CardCastContext, cardContacts, useCardShadowsOn } from "@/components/table/feltReady";
import { contactPose, shadowKind } from "@/components/table/cardShadows";
import { useCardTable } from "@/components/table/useCardRects";
import { FOIL_ART, GLINT_ART, GLOSS_SPOT_ART, LampGloss, LevelShade } from "@/components/table/LampGloss";
import { FoilGlint } from "@/components/table/FoilGlint";
import type { OwnedRects } from "@/components/table/useCardRects";
import { cardBackId, getCardBack, useCardBackId, type CardBackId } from "@/lib/cosmetics";
import { useTranslation } from "@/lib/i18n";
import { useTableChoices } from "@/context/SettingsContext";
import { cardSpokenName } from "@/lib/cardNames";
import {
  CARD_BACK_H,
  CARD_BACK_W,
  CARD_H,
  CARD_W,
  cardRadius,
  COURT_RANKS,
  courtArtRect,
  faceMarks,
  INDEX_TEXT_W,
  INDEX_X,
  JOKER_INDEX,
  jokerArtRect,
  jokerIndex,
  LETTER_SPACING,
  rankFontSize,
  rankInset,
  SUIT_GLYPHS,
  suitMarksPath,
  ART_FILL,
} from "@/components/cardFaceModel";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { byId, propsEqualExcept } from "@/lib/memo";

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


// ─── Suit marks ───────────────────────────────────────────────────────────────
//
// Drawn as vector paths rather than as the Unicode ♠♥♦♣ glyphs: the system font
// that resolves those characters differs on every platform, so a text-based pip
// is a different shape on iOS, Android and web. These are one shape everywhere.
// The glyphs are `SUIT_GLYPHS`, in cardFaceModel.ts.

export function SuitShape({ suit, color }: { suit: Suit; color: string }) {
  return <Path d={SUIT_GLYPHS[suit]} fill={color} />;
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
  const { starSize, starY } = jokerIndex(h);
  const filled = card.rank === "joker_colored";

  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
      {suit && <Path d={suitMarksPath(suit, faceMarks(card.rank, w, h, compact))} fill={color} />}
      {card.isJoker && (
        <>
          <JokerStar x={indexX} y={starY} size={starSize} color={color} filled={filled} />
          <JokerStar x={w - indexX} y={h - starY} size={starSize} color={color} filled={filled} />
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

// ─── Court art ────────────────────────────────────────────────────────────────
//
// The twelve court figures are real engraved artwork, not drawing code: a J, Q
// or K is a specific figure that people recognise, and hand-written paths at
// this size produced shapes that read as neither. Public domain, from Byron
// Knoll's vector-playing-cards via hayeah/playing-cards-assets — provenance and
// regeneration are recorded in assets/images/cards/README.md.
//
// Each key is a function so Metro can statically resolve the require() calls,
// the same shape lib/device/soundAssets.ts uses.
const COURT_ART: Record<string, () => number> = {
  J_clubs:      () => require("../assets/images/cards/jack_of_clubs.png") as number,
  J_diamonds:   () => require("../assets/images/cards/jack_of_diamonds.png") as number,
  J_hearts:     () => require("../assets/images/cards/jack_of_hearts.png") as number,
  J_spades:     () => require("../assets/images/cards/jack_of_spades.png") as number,
  Q_clubs:      () => require("../assets/images/cards/queen_of_clubs.png") as number,
  Q_diamonds:   () => require("../assets/images/cards/queen_of_diamonds.png") as number,
  Q_hearts:     () => require("../assets/images/cards/queen_of_hearts.png") as number,
  Q_spades:     () => require("../assets/images/cards/queen_of_spades.png") as number,
  K_clubs:      () => require("../assets/images/cards/king_of_clubs.png") as number,
  K_diamonds:   () => require("../assets/images/cards/king_of_diamonds.png") as number,
  K_hearts:     () => require("../assets/images/cards/king_of_hearts.png") as number,
  K_spades:     () => require("../assets/images/cards/king_of_spades.png") as number,
};

let cardArtWarmed: Promise<void> | null = null;

/**
 * Fetches the court, back and stock bitmaps once per session, so a card
 * arriving from an opponent's hand is already decoded when it lands rather
 * than popping in a beat later (#838). Fire-and-forget: a rejected load leaves
 * a card with no art rather than throwing into the table.
 */
export function warmCardArt(): void {
  if (cardArtWarmed) return;
  const art = [...Object.values(COURT_ART), ...Object.values(JOKER_ART), ...Object.values(BACK_ART), ...Object.values(Platform.OS === "web" ? FOIL_ART : GLINT_ART), STOCK_ART, GLOSS_SPOT_ART];
  cardArtWarmed = Asset.loadAsync(art.map((load) => load()))
    .then(() => undefined)
    .catch(() => undefined);
}

const JOKER_ART: Record<string, () => number> = {
  joker_colored: () => require("../assets/images/cards/jokers/joker_colored.webp") as number,
  joker_bw:      () => require("../assets/images/cards/jokers/joker_bw.webp") as number,
};

function JokerArt({ card, w, h }: { card: Card; w: number; h: number }) {
  const source = JOKER_ART[card.rank];
  if (!source) return null;
  return <Image source={source()} style={[styles.courtArt, jokerArtRect(w, h)]} resizeMode="contain" {...a11yHidden()} />;
}

function CourtArt({ card, w, h }: { card: Card; w: number; h: number }) {
  const source = card.suit ? COURT_ART[`${card.rank}_${card.suit}`] : undefined;
  if (!source) return null;
  const rect = courtArtRect(w, h);
  return (
    <Image
      source={source()}
      style={[styles.courtArt, rect]}
      resizeMode="contain"
      {...a11yHidden()}
    />
  );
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

const STOCK_ART = () => require("../assets/images/cards/stock.webp") as number;

/**
 * The gold glow under a selected or catching card, until the felt draws it. Its own component: a
 * card that read the cast would re-render as the lamp moves and restart its rectangle's mapper.
 */
export function FallbackGlow({ style }: { style: React.ComponentProps<typeof Animated.View>["style"] }) {
  return useContext(CardCastContext) === "felt" ? null : <Animated.View pointerEvents="none" style={style} />;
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
  /** Multiplies the base card size (face 64×90, back 27×48 at scale 1). */
  scale?: number;
  /** Too small for a pip field — one centred mark instead, no court bitmap. */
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
  /** The key this view is drawn as in `rects`, its publisher's own: the lamp's gloss reads its centre there. */
  rectKey?: string;
  rects?: OwnedRects;
  /** The fan it is in lights this back as one (`FanGlossSlot`). */
  tracked?: boolean;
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
  /** Which action each arrow key takes, on web. */
  a11yActionKeys?: Record<string, string>;
}

/** Outside the card's box, which clips to its corners; an outset shadow paints nothing under the card it is cast by. */
const CardContact = React.memo(function CardContact({ kind, rectKey, rects, width, height }: { kind: "face" | "back"; rectKey: string; rects: OwnedRects | undefined; width: number; height: number }) {
  const table = useCardTable();
  const shadowsOn = useCardShadowsOn();
  const contact = table && shadowsOn ? cardContact(kind, table.felt.s) : null;
  if (!table || !contact) return null;
  return <RestingContact felt={table.felt} rectKey={rectKey} rects={rects} style={[styles.contact, { width, height, borderRadius: cardRadius(width) }, contact]} width={width} />;
});

// One array for every run that leaves the contact under its card: an equal style writes nothing.
const UNDER_CARD = [{ translateX: 0 }, { translateY: 0 }, { rotate: "0deg" }, { scale: 1 }];

/** At the card's rest pose while its landing wobbles it (`rect.shadow`), where the felt draws its contact. */
function RestingContact({ felt, rectKey, rects, style, width }: { felt: Felt; rectKey: string; rects: OwnedRects | undefined; style: StyleProp<ViewStyle>; width: number }) {
  const pose = useAnimatedStyle(() => {
    const p = contactPose(rects?.value[rectKey], felt, width);
    return { transform: p ? [{ translateX: p.x }, { translateY: p.y }, { rotate: `${p.rot}deg` }, { scale: p.scale }] : UNDER_CARD };
  });
  return <Animated.View testID="card-contact" pointerEvents="none" style={[style, pose]} {...a11yHidden()} />;
}

function CardViewBase({
  card,
  selected = false,
  onActivate,
  scale = 1,
  compact = false,
  faceDown = false,
  backId,
  disabled = false,
  style,
  decorative = false,
  rectKey,
  rects,
  tracked,
  hitWidth,
  testID,
  hint,
  a11yActions,
  onA11yAction,
  a11yActionKeys,
}: CardViewProps) {
  const { t } = useTranslation();
  const suitColors = useSuitColors();
  const selectedHint = useA11yHint(
    decorative ? undefined : (hint ?? (selected ? t("cardView.selectedA11yHint") : undefined))
  );
  const chosenBack = useCardBackId();
  const backKey = backId ? cardBackId(backId) : chosenBack;
  const back = getCardBack(backKey);

  const interactive = !!onActivate && !disabled;
  const handleActivate = () => {
    if (interactive) onActivate?.();
  };

  const w = faceDown ? CARD_BACK_W(scale) : CARD_W(scale);
  const h = faceDown ? CARD_BACK_H(scale) : CARD_H(scale);
  const cast = useContext(CardCastContext);
  const shadow = cast === "felt" ? null : cardShadow(faceDown ? "back" : selected ? "lifted" : "face", cast);
  const contactKind = cast === "felt" && rectKey ? cardContacts().view(shadowKind(rectKey, { back: faceDown })) : null;
  const contact = contactKind && <CardContact kind={contactKind} rectKey={rectKey as string} rects={rects} width={w} height={h} />;

  if (faceDown) {
    const backStyle = {
      borderRadius: cardRadius(w),
      borderColor: withAlpha(back.ink, 0.32),
      ...shadow,
    };
    return (
      <View style={style}>
        {contact}
        <View
          testID="card-box-back"
          style={[styles.card, { width: w, height: h }, styles.cardBack, backStyle]}
        >
          <Image source={BACK_ART[backKey]()} style={ART_FILL} resizeMode="stretch" {...a11yHidden()} />
          <LampGloss rectKey={rectKey} rects={rects} width={w} height={h} tracked={tracked} />
          <FoilGlint backKey={backKey} rectKey={rectKey} rects={rects} width={w} height={h} tracked={tracked} />
        </View>
        <LevelShade rectKey={rectKey} rects={rects} width={w} height={h} tracked={tracked} />
      </View>
    );
  }

  const stockStyle = { borderRadius: cardRadius(w), ...shadow };

  const rankText = card.isJoker ? JOKER_INDEX.split("").join("\n") : getCardDisplayRank(card.rank);
  // "10" is the only two-glyph rank. At the single-glyph size it renders wider
  // than the index column and collides with the left pip column; the wide
  // ratio in cardFaceModel is the one that fits.
  const rankFont = rankFontSize(rankText, h);
  const inset = rankInset(h);
  const joker = jokerIndex(h);
  const rankBox = card.isJoker
    ? { fontSize: joker.fontSize, lineHeight: joker.lineHeight, width: w * INDEX_TEXT_W, top: inset }
    : { fontSize: rankFont, lineHeight: rankFont, width: w * INDEX_TEXT_W, top: inset };
  const color = card.isJoker
    ? card.rank === "joker_colored" ? Colors.heart : Colors.cardInk
    : card.suit ? suitColors[card.suit] : Colors.spade;

  // react-native-web forwards `onKeyDown` straight to the DOM, and forwards
  // `accessibilityActions` nowhere at all — so on web this is the only
  // equivalent of the drag there is. Native reaches the same two actions
  // through VoiceOver's and TalkBack's own rotor.
  const webActionKeys =
    Platform.OS === "web" && (onActivate !== undefined || (a11yActionKeys !== undefined && onA11yAction !== undefined))
      ? {
          onKeyDown: (e: KeyDownEvent) => {
            const { key } = e.nativeEvent;
            if (onActivate !== undefined && ACTIVATE_KEYS.has(key)) {
              e.preventDefault();
              handleActivate();
              return;
            }
            const action = a11yActionKeys?.[key];
            if (action === undefined || onA11yAction === undefined) return;
            e.preventDefault();
            onA11yAction(action);
          },
        }
      : {};
  const actions = onActivate ? [{ name: ACTIVATE }, ...(a11yActions ?? [])] : a11yActions;
  const onAction = (name: string) => {
    if (onActivate && name === ACTIVATE) handleActivate();
    else onA11yAction?.(name);
  };

  return (
    <View style={style}>
      <Pressable
        testID={testID}
        disabled={!interactive}
        {...a11yHidden(decorative)}
        accessibilityLabel={decorative ? undefined : cardSpokenName(card, t)}
        // No onActivate at all is information, not a control — it keeps its name
        // but claiming `button` would announce an action that does not exist.
        //
        // An onActivate that is momentarily disabled stays a button reporting
        // itself unavailable: dropping the role would make the hand vanish and
        // reappear in the button rotation every turn.
        {...a11yState({ role: onActivate ? "button" : undefined, selected, disabled: !interactive })}
        {...selectedHint.props}
        accessibilityActions={actions}
        onAccessibilityAction={
          onA11yAction || onActivate ? (e) => onAction(e.nativeEvent.actionName) : undefined
        }
        {...webActionKeys}
        // The pressable is the tap strip; the view inside it is the card. Two
        // boxes rather than one because `styles.card` clips to its own rounded
        // corners, and a strip narrower than the card would clip the art with it.
        style={{ width: hitWidth ?? w, height: h }}
      >
        {contact}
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
          style={[styles.card, styles.stock, { width: w, height: h }, stockStyle]}
        >
          {selectedHint.node}
          <Image source={STOCK_ART()} style={ART_FILL} resizeMode="stretch" {...a11yHidden()} />
          <CardFaceArt card={card} color={color} w={w} h={h} compact={compact} />
          {!compact && COURT_RANKS.has(card.rank) && <CourtArt card={card} w={w} h={h} />}
          {card.isJoker && <JokerArt card={card} w={w} h={h} />}
          <TableText
            {...a11yHidden()}
            style={[
              styles.rankText,
              rankBox,
              styles.rankTextTop,
              { color },
            ]}
          >
            {rankText}
          </TableText>
          <TableText
            {...a11yHidden()}
            style={[
              styles.rankText,
              rankBox,
              styles.rankTextBottom,
              { top: "auto", bottom: inset, color },
            ]}
          >
            {rankText}
          </TableText>
        </View>
        <LevelShade rectKey={rectKey} rects={rects} width={w} height={h} />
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
export const cardViewPropsEqual = propsEqualExcept<CardViewProps>({ card: byId });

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
    backgroundColor: Colors.felt,
    borderWidth: 1,
    zIndex: Layer.table,
  },
  contact: { position: "absolute", left: 0, top: 0, zIndex: Layer.felt },
  // A solid view under the card rather than a shadow layer: nothing to mask, on the felt or off it.
  stock: { zIndex: Layer.table },
  // The index characters sit in the drawn index column: the suit mark below
  // them comes from the SVG layer, so the two must agree on INDEX_X.
  courtArt: {
    position: "absolute",
  },
  rankText: {
    position: "absolute",
    fontFamily: Font.rajdhaniBold,
    letterSpacing: LETTER_SPACING,
    textAlign: "center",
  },
  // left only here: react-native-web keeps an earlier left: 0 against a later left: undefined,
  // which pinned the bottom index to the left edge.
  rankTextTop: { left: 0 },
  rankTextBottom: {
    right: 0,
    transform: [{ rotate: "180deg" }],
  },
});
