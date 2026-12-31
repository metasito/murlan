// The one presentational game table.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  PixelRatio,
  View,
  StyleSheet,
  type AccessibilityProps,
  type GestureResponderEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeOut, useAnimatedReaction, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  roundUnplayed,
  openingIsPending,
  tableDemand,
  sortHand,
  type Card,
  type LastMove,
  type StartReason,
  placementPoints as pointsFor,
} from "@/lib/game/gameEngine";
import { useChosenFigures } from "@/lib/chosenFigures";
import type { Laid } from "@/lib/game/replay";
import { isOneWay, type ExchangeAnnounceData, type ExchangeHold } from "@/lib/game/sharedGameFlow";
import {
  handRaised,
  keyScale,
  handVisibleH,
  keyFoot,
  HAND_ZONE_ALIGN,
  arrangeOpponents,
  viewerOwnsSeat,
  OPPONENT_SIDES,
  type OpponentSide,
  seatDirection,
  topRowTouch,
  CLEAR,
  type FlyDirection,
} from "@/components/seatLayout";
import { handCountOf, vacatedOf, type ViewedGameState } from "@/shared/protocol";
import type { CardFrom } from "@/components/flightPose";
import { NO_LANDING, type LandingSignal } from "@/components/table/useFlightClock";
import { seatLines, sentencePlace, tableLayout, type Rect, type Seating, type TableLayout, type TableStage } from "@/components/tableLayout";
import { useTableExchange } from "@/components/table/useTableExchange";
import { FloatSlot } from "@/components/table/notices/floats";
import { useTableFloat } from "@/components/table/useTableFloat";
import { moveSince, turnOf } from "@/lib/game/moves";
import { tableVeils } from "@/components/table/tableVeils";
import type { ServerError } from "@/context/OnlineGameContext";
import { useTableNotice } from "@/context/NotificationContext";
import { trayPlace } from "@/components/trayPlace";
import {
  EndMatchCall,
  EndMatchVote,
  useEndMatchCall,
  LeftTable,
  LinkDown,
  type EndMatchVoteNote,
  type LeftTableNote,
  type RoundVoteNote,
} from "@/components/table/notices/netNotes";
import { FinishStand, FinishStatus } from "@/components/table/finishStand";
import { ExchangeLegs, type RingFlash } from "@/components/table/ExchangeLegs";
import { exchangeLamp, exchangeWord } from "@/components/table/exchangeModel";
import { ExchangeWords } from "@/components/table/ExchangeWords";
import { LineSlab } from "@/components/table/ClothSlab";
import { Watchers } from "@/components/table/Watchers";
import { clockIsActive, keysShown, passKeyOf, type TurnTimerConfig } from "@/components/turnTimerUi";
import { describeTableForA11y, type TableA11yExchange, type TableA11yLastPlay, type TableA11yOpponent, type TableNews } from "@/components/tableA11y";
import { TableAnnouncer } from "@/components/table/tableAnnouncer";
import { pillSays, ScorePill, standingName, standingsSpoken, usePillNeeds } from "@/components/table/scorePill";
import { matchStands } from "@/components/table/matchBoardModel";
import { matchPieces, tableRng, type ParticleEmitter } from "@/components/table/particles";
import { useRoomMode } from "@/components/roomMode";
import { useLookUp } from "@/components/table/lookUp";
import { LeavingRoom, useArrival, useStanding, useTableLit, type Leaving } from "@/components/table/arrival";
import { MatchBoard, matchGroups, MatchRoom, warmMatchBoard, type MatchBoardActions, type MatchRating, type RowFigures, type Seated } from "@/components/table/matchBoard";
import { MedalsWon } from "@/components/table/medalsSlot";
import { RoundPodium, seatOutOf, standsOf, useMakesWay, usePodium, warmPodium, type Stands } from "@/components/table/roundPodium";
import { PODIUM_FROM } from "@/components/table/roundPodiumModel";
import { matchEndingOnsets } from "@/lib/timeline/matchEnding";
import { measuredWords, pillAround, pillFit, pillOpen, pricedWords, scorePillBox, scorePillHitBox, type PillWords } from "@/components/table/scorePillModel";
import { matchBoardFor, pillRace, scorePillStandings } from "@/lib/game/scorePill";
import { useTranslation } from "@/lib/i18n";
import { WindowTurnChip } from "@/components/table/notices/hud";
import { chipConnection, linkIsDown, tableConnection, type ConnectionNote } from "@/components/table/connectionNote";
import type { CountdownClock } from "@/components/table/countdown";
import { useConnectionClaim, useDeviceOffline } from "@/components/OfflineBanner";
import {
  ControlRail,
  useFocusFade,
  useReachFade,
  useKeyLight,
  RailKnob,
  type KnobSize,
  sharedTableStyles,
  harnessState,
} from "@/components/table/chrome";
import { KnobGlyph } from "@/components/table/knobGlyph";
import { MenuGlyph } from "@/components/table/menuGlyph";
import { RoundResultSpoken, roundResultSpoken } from "@/components/table/notices/panels";
import { RoundOnward } from "@/components/table/roundOnward";
import { lastPlayLabel, tableStrings, topBarLabel } from "@/components/table/spokenLabels";
import { playerLabel } from "@/components/table/noticeModel";
import { canBeatPileOf, type TableFacts } from "@/lib/table/stagedPlay";
import {
  createSelectionStore,
  NO_SELECTION,
  press,
  settle,
  type Selection,
  type SelectionMode,
} from "@/components/table/selection";
import { useSelection } from "@/components/table/useSelection";
import { GiocaControl, settledSelection, useGiocaPress, type Refused } from "@/components/table/selectionLeaves";
import { passRefusalLabel } from "@/lib/table/playRefusal";
import { PassaButton } from "@/components/table/actions";
import { useLinkHold } from "@/components/table/useLinkHold";
import { linkHeld, type OwnLink } from "@/lib/ownLink";
import { CardTableProvider, useCardTableValue, type HandPoses } from "@/components/table/useCardRects";
import { designScale } from "@/components/table/designScale";
import { useAir, useTableTimeline } from "@/components/table/tableTimeline";
import { usePlayOutGate } from "@/components/table/usePlayOutGate";
import { useShownGate } from "@/components/table/useShownGate";
import { useRoundEnding } from "@/components/table/useRoundEnding";
import { ROUND_IDLE, roundVoteShown } from "@/lib/timeline/roundEnding";
import { roundOutcomeFor, matchOutcomeFor, onViewersSide, scoredOutcome } from "@/lib/game/matchState";
import { installInputStyles } from "@/components/table/inputStyles";
import { HAND_STOP } from "@/components/table/useTableKeys";
import { byTestId, restoreFocus } from "@/lib/focus";
import { HandRow } from "@/components/table/handRow";
import { RotateOverlay } from "@/components/table/rotateOverlay";
import { MenuSheet } from "@/components/table/menuSheet";
import { clipOverflow } from "@/lib/platform";
import { useShownTurn, useTableFeedback } from "@/components/useTableFeedback";
import { useHandOrder } from "@/components/useHandOrder";
import { useSameCards } from "@/components/useSameCards";
import { LivePile, PileBand, usePileFlight } from "@/components/table/pile";
import { topPlay } from "@/components/table/trick";
import { Later, MountsLater } from "@/components/Later";
import { HeldCardArt, useWarmCardArt } from "@/components/CardView";
import { PlayWord, playWordOf } from "@/components/table/playWord";
import { playGrade } from "@/lib/playGrade";
import { WhoStartsGate, WhoStartsWords, type WhoStarts } from "@/components/table/whoStarts";
import { Hurry, LastSeconds } from "@/components/table/keyClock";
import { useStandingPass } from "@/components/table/useStandingPass";
import { YourTurn } from "@/components/table/yourTurn";
import { useCloth } from "@/components/table/cloth";
import { ParticleLayer } from "@/components/table/particleLayer";
import { clothOf } from "@/components/table/clothRect";
import { useLampLevels } from "@/components/table/lamps";
import { TableTurnProvider, WithTurn, lampSide, type TableTurn } from "@/components/table/tableTurn";
import { RoyalSign } from "@/components/table/royalSign";
import { useShowClock } from "@/components/table/showClock";
import { MATCH_DARK, type Cue } from "@/components/table/playShow";
import { TableLamps } from "@/components/table/tableLamps";
import { MoodLight } from "@/components/table/moodLight";
import { ClothDark, ClothLight, TablePicture } from "@/components/table/tablePicture";
import { refuses } from "@/components/table/floatModel";
import { OpponentSeat, usePassedSeats } from "@/components/table/seats";
import { botDifficultyOf, figureOf, figuresAt, type AtTable } from "@/components/parts/figureModel";
import { seatView, type SeatTable } from "@/components/table/seatView";
import { DealFlights, useDeal, type DealSound } from "@/components/table/deal";
import { useRoundOutcome } from "@/components/table/useRoundOutcome";
import { traceOnset } from "@/lib/e2eTrace";
import { dealHeard, event, uiFeedback } from "@/lib/device/feedback";
import { askForRating } from "@/lib/device/storeReview";
import { useLandscapeLock, useOrientedWindow, usePortraitInterface } from "@/lib/device/orientation";
import { useDensity } from "@/lib/sharp";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import {
  Colors,
  Layer,
  Motion,
  TableLook,
  TablePlain,
  TOUCH_TARGET_MIN,
  withAlpha,
} from "@/lib/theme";
import { Pressable } from "@/components/parts/Pressable";
import { useTableChoices } from "@/context/SettingsContext";
import { A11yStatus, A11yVeil, a11yGroup, a11yHidden, a11yVeiled } from "@/lib/a11y";
import { useBenchHandle, useEffectsOff } from "@/lib/diagnostics";
import { boxStyle } from "@/components/boxStyle";

/** The banner band sits over the felt. */
const BANNER_BAND_Z = Layer.band;
/** The gold dot on the menu key while something in it waits for the player, in points of the furniture. */
const MENU_DOT = 9;
/**
 * The felt is decoration and everything else is the game, so the game is
 * always on top. Stated rather than left to sibling order: the pool paints
 * over the seats, the pile and the hand on the iOS renderer, which draws that
 * subtree above them however the tree is written (#209).
 *
 * They are the root's only two children.
 */
const FELT_Z = { zIndex: Layer.felt } as const;
const TABLE_Z = { zIndex: Layer.table } as const;
const RAIL_Z = { zIndex: Layer.rail } as const;
/**
 * The turn chip while the opening gate holds the table. Online the deadline is
 * the server's and keeps running under the hold, so the countdown rides over it
 * rather than being covered by it.
 */
const HELD_CLOCK_Z = { zIndex: Layer.clock } as const;

const FOCUS_AFTER = [`${byTestId("left-table")} [role="button"]`, `${byTestId("round-vote")} [role="button"]`, HAND_STOP];
/** The share of the cloth the words on it may take. */
const OPENING_ROOM = 0.92;
const NO_DISMISS = () => {};
/** With this many cards left somebody may soon be out, and the medals are fetched. */
const NEARLY_OUT = 4;
/** Longer than a press: the touch that settles the board may be on the key that leaves it. */
const RATING_ASK_MS = 1000;
const { landed: FRAME_LANDED } = matchEndingOnsets(0);
const NOBODY: readonly Leaving[] = [];
const NO_POINTS: Record<string, number> = {};
const NO_DISCONNECTS: Record<number, { seconds: number; resetKey: string }> = {};
const trickStart = () => event([{ kind: "trickStart" }]);

export interface ExchangeAnnouncementSlot {
  visible: boolean;
  data: ExchangeAnnounceData | null;
  onDismiss: () => void;
  /** Offline-only E2E override for how long the overlay holds (#915). */
  holdMsOverride?: ExchangeHold;
}

/**
 * What the bottom seat's hand is drawn as: its faces; backs, while nobody at a shared device holds it;
 * or backs under a cover asking for the next player, where the opening notice and the exchange wait too.
 */
export type TableHand = "faces" | "backs" | "covered";

/** The tray the reactions key opens. The settings sheet hangs off the menu key, and one of the two is open at most. */
export interface RailTray {
  open: boolean;
  /** The sheet is up, and the tray cannot open over it. */
  blocked: boolean;
  toggle: () => void;
  close: () => void;
}

export interface TablePerson {
  id: string;
  username: string;
  seat: number;
}

export interface GameTableProps {
  /**
   * The game, from whichever authority owns it. Offline this is the local
   * engine's state; online it is the server's, sanitized for this viewer
   * (opponents' hands blanked, `handCount` shipped alongside).
   */
  gameState: ViewedGameState;
  /**
   * Whether the *match* — the match, not this hand — is over. `MatchVerdict.over`
   * offline, `matchState.over` online: the same landing that empties a hand can
   * also be the one that closes the match, so this is read alongside
   * `gameState.roundOver` at the moment a play lands, never inferred from it.
   * Defaults false: replay, capture and reaction-preview callers hold no match.
   */
  matchOver?: boolean;
  matchWinners?: readonly string[];
  /**
   * What the round just played awarded, by engine player id — the score
   * pill's gains, fed to the table's own win/lose sting via `roundOutcomeFor`. Defaults empty
   * for the same callers `matchOver` defaults false for: with no scores to
   * read, the sting simply stays silent rather than guessing.
   */
  placementPoints?: Record<string, number>;
  /**
   * The match's running points by engine player id, and the target they race to — what
   * the score pill shows. Absent in a replay. A `single` round shows the pill only as its board.
   */
  matchScore?: { scores: Record<string, number>; target: number; single?: boolean };
  /** Present where a match ends on the table: the score pill becomes the board, with these. */
  matchActions?: MatchBoardActions;
  matchRating?: MatchRating;
  /** The achievements the viewer has just unlocked, said once the round's or the match's ending has been (online only). */
  unlocked?: readonly string[];
  /** Seat the table is drawn from. Always rendered at the bottom. */
  viewerSeat: number;
  /**
   * Watching, not playing. The bottom seat belongs to someone else, so its
   * cards are drawn face-down from `handCount` and the actions are absent.
   * An explicit prop rather than a null `viewerSeat`, which is read in a dozen
   * places and would put a branch in each of them.
   */
  spectating?: boolean;
  /** How many others watch this match. */
  watchers?: number;
  /** Who is spectating, for the portrait that stands in the room they open the table from. */
  watcher?: string;
  hand?: TableHand;

  /** Only ever called with a selection that is a legal play. */
  onPlay: (cardIds: string[]) => void;
  /** `turn` is the move the pass answers, where it was not pressed for on the spot: one the table has gone past passes nobody. False is a pass that was not taken. */
  onPass: (turn?: LastMove) => void | boolean | Promise<boolean>;
  onQuit: () => void;
  onExchangeGive: (cardId: string) => void;
  /** The exchange's choice opens: the received card has landed and been read. The offline bot winner gives on it. */
  onExchangeReady?: () => void;
  /** Whether a deal is in flight; the offline table holds the round's opener until it lands. */
  onDealing?: (dealing: boolean) => void;
  /** Whether the rail's settings sheet is open; the offline table holds the seat on move while it is. */
  onMenuOpen?: (open: boolean) => void;
  /**
   * Present where a round ends on the table: the score pill's payoff runs, and this hears the
   * landing that ended it, which the next round is timed from.
   */
  onRoundLanded?: (landsAt: number) => void;
  /**
   * Present while the offline bots play out a round no human is in any more: a bot's throw takes the
   * catch-up's timing and hands the turn on as it lands, and this hears each throw leave (true) and land (false).
   */
  onPlayOutThrow?: (inAir: boolean) => void;
  /** Hears the `seq` of each move once the table has shown it to its end. */
  onShown?: (seq: number) => void;
  /** Present where the viewer moves the table on from a round's result: it holds the pill open, and a tap no control takes, settling nothing, continues. `clock` is the time the table leaves them before it moves on by itself. */
  roundResult?: { onContinue: () => void; clock?: CountdownClock };

  turnTimer?: TurnTimerConfig;
  exchangeAnnouncement?: ExchangeAnnouncementSlot;
  /**
   * Seats mid disconnect grace, by seat — the countdown for the whole 60 s
   * window (docs/product/GAME-RULES.md § Decisions), driven from the server's own `seconds` the
   * same way `turnTimer` is. Empty offline, which disconnects nobody.
   */
  disconnectedSeats?: Record<number, { seconds: number; resetKey: string }>;

  /** The key at the table's top right (online: the reactions trigger), given what every corner key is drawn at and the tray it opens. */
  railExtra?: (knob: KnobSize, tray: RailTray) => React.ReactNode;
  /** The turn clock is the player's own to set, off included: the settings sheet offers it. */
  ownClock?: boolean;
  /** The other people at the table: a press on their seat opens what can be done about them (online only). */
  people?: { players: readonly TablePerson[]; onOpen: (player: TablePerson) => void };
  /** Transient strips under the top bar (the replay's transport). */
  banners?: React.ReactNode;
  /** What stands under the whole table, `h` high to the window's edge with the home bar's margin in it: the table is laid out over it, and beside `aside`, which has `side` of the window's right. */
  dock?: { h: number; margin: number; bar: React.ReactNode; side: number; aside: React.ReactNode };
  /** The server's refusal, floated while it stands (online only). */
  error?: ServerError | null;
  /** How many times the viewer's turn was passed for them: each new count floats the pass under its own title. */
  autoPassed?: number;
  /** Which trick is on, where more states can arrive than are drawn. */
  trickId?: number;
  /** The table that keeps its own clock is holding it: a standing pass waits with it, though the player keeps no clock. */
  passHeld?: boolean;
  /** The vote to end a match a seat has left, under the score pill (online only). */
  endMatchVote?: EndMatchVoteNote | null;
  /** Present where the next round waits on a vote: the round's ending holds the pill open with this at its foot. */
  roundVote?: RoundVoteNote | null;
  /** Present once the vote deadline gave the viewer's own seat to a bot: it takes the vote's place under the open pill. */
  leftTable?: LeftTableNote | null;
  /** The online connection, carried by the turn pill; the device being offline outranks it. Left out, the table needs no network and shows neither. */
  connection?: ConnectionNote | null;
  /** The table is being replayed after a reconnect: a throw takes the catch-up timing. */
  catchUp?: boolean;
  /** Mounting on a match restored from its save: the play on the pile was thrown before, so it mounts at rest. */
  restored?: boolean;
  /** A replay reached this state by a rewind or a jump, not a move: no pass or trick-won sound, and the felt holds nothing. */
  scrubbed?: boolean;
  /** With `scrubbed`: the trick that lies there, its newest play last. */
  laid?: readonly Laid[];
  /** The viewer's own link; anything but `up` holds the table (#1268). */
  ownLink?: OwnLink;
  /**
   * Full-screen layers above the table (game over, error toasts, waiting states).
   *
   * Takes the veil rather than returning plain nodes: whether the settings
   * sheet is open is this component's own state, and a layer that renders a
   * `<Modal>` is above the veil while one that does not is behind it — which
   * only the caller knows. `layout` is the one this table drew this render, and
   * `stage` what stands on it. `tray` is drawn here while it is open.
   */
  overlays?: (veiled: AccessibilityProps, layout: TableLayout, stage: TableStage, tray: RailTray, stands?: Stands) => React.ReactNode;

  /**
   * A layer in `overlays` covers the table and the player may not act. It
   * withdraws what is under it, and not the slot it is rendered in.
   */
  tableCovered?: boolean;
}

// ─── GameTable ────────────────────────────────────────────────────────────────

export function GameTable({
  gameState,
  matchOver = false,
  matchWinners,
  placementPoints = NO_POINTS,
  matchScore,
  matchActions,
  matchRating,
  unlocked,
  viewerSeat,
  spectating = false,
  watchers = 0,
  watcher,
  hand = "faces",
  onPlay,
  onPass,
  onQuit,
  onExchangeGive,
  onExchangeReady,
  onDealing,
  onMenuOpen,
  onRoundLanded,
  onPlayOutThrow,
  onShown,
  roundResult,
  turnTimer,
  exchangeAnnouncement,
  disconnectedSeats = NO_DISCONNECTS,
  railExtra,
  people,
  ownClock = false,
  banners,
  dock,
  error = null,
  autoPassed = 0,
  trickId,
  passHeld = false,
  endMatchVote = null,
  roundVote = null,
  leftTable = null,
  connection,
  catchUp = false,
  restored = false,
  scrubbed = false,
  laid,
  ownLink = "up",
  overlays,
  tableCovered = false,
}: GameTableProps) {
  const { t, tn, locale } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width: windowW, height: windowH } = useOrientedWindow();
  const portrait = usePortraitInterface();
  const dockH = dock && !portrait ? dock.h : 0;
  const H = windowH - dockH;
  const side = dockH > 0 ? dock!.side : 0;
  const W = windowW - side;
  // The dock and what stands beside the table keep those margins themselves.
  const rightInset = side ? 0 : insets.right;
  const bottomInset = dockH ? 0 : insets.bottom;
  const margin = dockH > 0 ? dock!.margin : undefined;
  const { playOnLeft, focusMode } = useTableChoices();
  const reactions = railExtra !== undefined;
  const layout = React.useMemo(
    () => tableLayout({ width: W, height: H, insets: { top: insets.top, bottom: bottomInset, left: insets.left, right: rightInset }, playOnLeft, reactions, watching: spectating, margin }),
    [W, H, insets.top, bottomInset, insets.left, rightInset, playOnLeft, reactions, spectating, margin]
  );
  const { scale, furniture, corners, buttons } = layout;
  const cloth = React.useMemo(() => clothOf(layout.rim), [layout.rim]);
  const { dust } = TablePlain[useCloth()];
  const mode = useRoomMode();
  const [scoreWidths, setScoreWidths] = useState<PillWords>({});
  const measureScore = useCallback((word: keyof PillWords, width: number) => setScoreWidths((w) => (w[word] === width ? w : { ...w, [word]: width })), []);
  // What the player sees of a hand card, and how tall PASSA and GIOCA are —
  // the row reads as one band even though only the cards are cropped.
  const actionBtn = buttons.gioca.h;
  const knob: KnobSize = { size: corners.menu.w, scale };
  const reduceMotion = usePrefersReducedMotion();
  const deviceOffline = useDeviceOffline();
  const connectionNote = tableConnection(connection, deviceOffline, t);

  const [offRail, setOffRail] = useState<"sheet" | "tray" | null>(null);
  const settingsOpen = offRail === "sheet";
  const touchSpent = useRef(false);
  const [scoreAsked, setScoreOpen] = useState(false);
  const scoreOpen = scoreAsked && leftTable === null;
  const panelFit = useSharedValue(1);
  const toggleScore = () => setScoreOpen((open) => !open);
  const [refusedGives, setRefusedGives] = useState(0);
  // Who opens the round, held over the table for as long as that opening has
  // yet to be played. The opening ending is what turns the sentence into a
  // statement about the past, so it is a condition of showing it at all rather
  // than something a timer happens to outrun.
  const startReason = gameState.startReason;
  const openingPending =
    openingIsPending(gameState) &&
    // The exchange ceremony owns the table first; the two sequence rather than
    // stacking, and this is the second of them.
    exchangeAnnouncement?.visible !== true;
  const [openingSpent, setOpeningSpent] = useState(false);
  // Spent for this opening only, and cleared by the opening itself passing —
  // the play that ends it, or the round that replaces it. Online this component
  // is never unmounted between rounds, and nothing in the state names which
  // round is which, so a flag that outlived the opening would swallow the next
  // one whenever two rounds ran the same way.
  const [spentForPending, setSpentForPending] = useState(openingPending);
  if (openingPending !== spentForPending) {
    setSpentForPending(openingPending);
    if (!openingPending) setOpeningSpent(false);
  }
  const holdingForStart = openingPending && !openingSpent;

  const { withdrawn: tableWithdrawn, inView: tableInView, veil } = tableVeils({ settingsOpen, tableCovered, portrait, holdingForStart, inert: Platform.OS === "web" });
  const tableNotice = useTableNotice(tableInView || (settingsOpen && !tableCovered && !portrait), settingsOpen);
  const behindVeil = a11yVeiled(veil.table);
  const behindSheetOnly = a11yVeiled(veil.sheetOnly);
  const behindCoverOnly = a11yVeiled(veil.coverOnly);
  const clockVeil = a11yVeiled(veil.clock);
  const refuseGive = useCallback(() => {
    event([{ kind: "reject" }]);
    setRefusedGives((n) => n + 1);
  }, []);
  const closeSettings = useCallback(() => setOffRail(null), []);
  const closeTray = useCallback(() => setOffRail((at) => (at === "tray" ? null : at)), []);
  const toggleTray = useCallback(() => setOffRail((at) => (at === "sheet" ? at : at === "tray" ? null : "tray")), []);
  const tray: RailTray = { open: offRail === "tray", blocked: settingsOpen, toggle: toggleTray, close: closeTray };

  const focusFadeStyle = useFocusFade(focusMode);
  const ownPill = connection?.state === "reconnecting" || connection?.state === "lost" || connection?.state === "back";
  const stackFocused = focusMode && !ownPill;
  const stackFadeStyle = useFocusFade(stackFocused);
  useConnectionClaim(!stackFocused && !tableCovered);

  // ── Derived view of the game ────────────────────────────────────────────────

  const players = gameState.players;
  const viewer = players[viewerSeat];
  const sideId = spectating ? undefined : viewer?.id;
  /** Everybody looks at the endings of a phone that goes round, so its words name each and call nobody "you". */
  const shared = mode === "passAndPlay";
  const ownId = shared ? undefined : sideId;
  // Nobody may see this seat's cards, so nobody may act for it either.
  const concealed = spectating || hand !== "faces";
  const isMyTurn = viewerOwnsSeat(gameState.currentTurnIndex, viewerSeat, concealed);
  const isFinished = viewer?.finishPosition !== undefined;
  // The round's end places the last player too, still holding cards: they keep their hand, untold.
  const wentOut = viewer?.finishPosition !== undefined && handCountOf(viewer) === 0;
  // Whoever only watches is told nothing of a place: the player keeps their seat, its medal on it, as the others do.
  const ownPlace = wentOut && !spectating ? viewer.finishPosition! : null;
  const [resumedOut, setResumedOut] = useState(wentOut);
  if (resumedOut && !wentOut) setResumedOut(false);
  const isNewTrick = gameState.lastPlayedCombination === null;

  // A spectator receives every hand blanked, so the bottom seat's cards come
  // from its count. They carry synthetic ids because nothing may identify a
  // card the watcher is not entitled to see. A hand waiting for its player to
  // take the device is as private from whoever still holds it.
  const dealtHand = React.useMemo(() => {
    if (concealed) {
      const count = viewer ? handCountOf(viewer) : 0;
      return Array.from({ length: count }, (_, i) => ({
        id: `hidden-${i}`,
        rank: "3",
        suit: "spades",
        isJoker: false,
      })) as Card[];
    }
    return sortHand(viewer?.hand ?? []);
  }, [concealed, viewer]);
  const sortedHand = useSameCards(dealtHand);
  // The engine's order is the fallback; what the player sees is whatever they
  // have arranged on top of it (#531). Spectated hands are excluded by the
  // seat's own cards being synthetic above — there is nothing there to arrange.
  const handOrder = useHandOrder(viewerSeat, sortedHand);
  const {
    exchange,
    shownExchange,
    stages,
    onExchangeStage,
    onExchangeLegsReady,
    exchangeLit,
    exchangeShift,
    exchangeIsWinners,
    exchangeIsMine,
    giveableIds,
    exchangeLoserName,
    choiceOpen,
    exchangeChip,
    exchangeSpoken,
    pillNote,
    exchangePrompt,
  } = useTableExchange({
    gameState,
    viewerSeat,
    spectating: concealed,
    announcement: exchangeAnnouncement?.visible ? exchangeAnnouncement.data : null,
    onExchangeReady,
    sortedHand,
  });
  const ringFlash = useSharedValue<RingFlash>({ seq: 0, seat: -1 });
  const lifted = useSharedValue<string[]>([]);
  /** Whether the cards a finger holds over the cloth would be played if it let go now. */
  const dropArmed = useSharedValue(false);
  const selectionMode: SelectionMode = exchangeIsMine ? "exchange" : "play";
  // Nothing here subscribes to the selection: a tap renders only the leaves that show it.
  const [selection] = useState(() => createSelectionStore());
  const heldIds = React.useMemo(() => sortedHand.map((c) => c.id), [sortedHand]);
  const shownSelection = React.useMemo(
    () => settledSelection(selection, heldIds, selectionMode),
    [selection, heldIds, selectionMode]
  );
  // A memo so the compiler sees `isMyTurn` frozen before an object carries it into a call: bare,
  // every later memo on `isMyTurn` fails to preserve and GameTable goes uncompiled.
  const passStands = useStandingPass({ table: gameState, trickId, seat: concealed || linkHeld(ownLink) ? null : viewerSeat, held: passHeld, selection, onPass });
  const passKey = React.useMemo(
    () => passKeyOf({ isMyTurn, isFinished, isNewTrick, exchangeOpen: exchange.open }),
    [isMyTurn, isFinished, isNewTrick, exchange.open]
  );
  const canPass = passKey === "pass";
  const { lastPlayedCombination, openingCard } = gameState;
  const grade = lastPlayedCombination && playGrade(lastPlayedCombination);
  const facts = React.useMemo<TableFacts>(
    () => ({
      hand: sortedHand,
      demand: tableDemand({ lastPlayedCombination, openingCard }),
      isMyTurn,
      isFinished,
    }),
    [sortedHand, lastPlayedCombination, openingCard, isMyTurn, isFinished]
  );
  const onlyPass = React.useMemo(() => canPass && !canBeatPileOf(facts), [canPass, facts]);
  const passed = usePassedSeats(
    gameState.currentTurnIndex,
    gameState.lastPlayedBy,
    gameState.lastPlayedCombination,
    players
  );
  const { float, raise: raiseFloat, noteGone, said } = useTableFloat({
    gameState,
    error,
    autoPassed,
    withdrawn: tableWithdrawn,
    viewerSeat,
    spectating,
    notice: tableNotice.notice,
    takeNotice: tableNotice.take,
  });

  const opponents = React.useMemo(
    () => arrangeOpponents(players, viewerSeat),
    [players, viewerSeat]
  );

  const seating = React.useMemo<Seating>(() => ({ viewerSeat, players, opponents }), [viewerSeat, players, opponents]);
  const { frame, handCardH } = layout;
  const seated = JSON.stringify(players.map((p): AtTable => ({ name: p.name, type: p.type, vacated: vacatedOf(p), guest: mode === "passAndPlay" })));
  const chosenFigures = useChosenFigures();
  const looks = useMemo(() => figuresAt(JSON.parse(seated) as AtTable[], chosenFigures), [seated, chosenFigures]);
  const seatFigures = useMemo(() => players.map((p, seat): Seated => ({ name: p.name, look: looks[seat], difficulty: botDifficultyOf(p.name), mine: p.id === ownId })), [players, looks, ownId]);
  const rowFigures: RowFigures = useMemo(() => {
    const rows: Record<string, Seated[]> = {};
    players.forEach((p, seat) => {
      const key = gameState.gameMode === "teams" ? (p.team ?? "") : p.id;
      rows[key] = [...(rows[key] ?? []), seatFigures[seat]];
    });
    return rows;
  }, [players, seatFigures, gameState.gameMode]);
  const pillStandings =
    matchScore &&
    scorePillStandings({
      players,
      teams: gameState.gameMode === "teams",
      scores: matchScore.scores,
      placementPoints,
      finishingOrder: gameState.finishingOrder,
      viewerId: ownId,
      winners: matchOver ? matchWinners : undefined,
    });
  const fontScale = PixelRatio.getFontScale();
  const pillNeed = usePillNeeds(pillStandings);
  const matchOnTable = gameState.roundOver && matchOver && matchActions !== undefined;
  const headlined = shared ? gameState.finishingOrder[0] : sideId;
  const roundPlace = headlined && gameState.roundOver && !matchOver ? gameState.finishingOrder.indexOf(headlined) + 1 : 0;
  const roundName = shared ? players.find((p) => p.id === headlined)?.name : undefined;
  const resultOnTable = !leftTable && (roundVote !== null || (roundResult !== undefined && roundPlace > 0));
  const stage: TableStage = matchOnTable ? "board" : resultOnTable ? "result" : "play";
  const ended =
    pillStandings && matchScore && matchActions
      ? matchBoardFor({
          standings: pillStandings,
          players,
          winners: matchWinners ?? [],
          actions: matchActions,
          rating: matchRating,
          t,
        })
      : null;
  const theirs = pillStandings?.teams === true && pillStandings.mine !== null && !!ended?.winner.name && !ended.winner.mine && !ended.winner.draw;
  const matchBoard = ended && { ...ended, winner: { ...ended.winner, theirs } };
  const pillDrawn = pillStandings !== undefined && !matchScore?.single;
  const total = pillStandings?.mine?.total;
  const place = pillStandings?.rows.some((row) => row.total > 0) ? pillStandings.mine?.place : null;
  const them = pillStandings?.teams ? pillStandings.rows.find((row) => !row.mine)?.total : undefined;
  const target = matchScore?.target;
  const scoreAtRest = React.useMemo(() => {
    const { brief } = layout.pill;
    const says = pillSays(total === undefined || target === undefined || place === undefined ? undefined : { place, total, target, them }, brief, t);
    const priced = pillDrawn ? pricedWords(layout.pill.scale, locale, says, fontScale) : {};
    return pillAround(layout.pill, measuredWords(priced, scoreWidths));
  }, [layout, scoreWidths, pillDrawn, total, target, place, them, locale, t, fontScale]);
  const pillRows = pillStandings ? pillStandings.rows.length : layout.pill.rows;
  const liveFit = pillFit(scoreAtRest, layout.standings.right, layout.standings.foot, pillRows);
  const scoreBox = scorePillBox(0, scoreAtRest);
  const pillAnchor = pillNeed ? pillOpen({ ...scoreAtRest, rows: pillRows, fit: liveFit }, layout.standings.right, pillNeed) : scoreAtRest;

  const arrival = useArrival();
  const lit = useTableLit(arrival);
  const standing = useStanding(arrival);
  const comings = useMemo(() => {
    if (!arrival) return null;
    const { clock, seats: places } = arrival;
    return players.map((_, seat) => {
      const from = spectating ? null : places[seat];
      const sits = OPPONENT_SIDES.find((side) => opponents[side]?.seat === seat);
      return from && sits ? { clock, sits, from } : undefined;
    });
  }, [arrival, opponents, players, spectating]);
  /** Nobody who sits here was seen in the room that lies down into the table, so all that is on it comes with its light. */
  const bare = comings !== null && !comings.some(Boolean);
  // The room stays until it lies down into the next match's table.
  const [roomUp, setRoomUp] = useState(false);
  if (matchOnTable && !roomUp) setRoomUp(true);
  const dealFresh = roundUnplayed(gameState);
  const deal = useDeal({
    layout,
    seating,
    fresh: dealFresh,
    arrives: roomUp,
    reduceMotion,
  });
  // What the table shows, and what Gioca follows; `canPass` and the clock keep the true turn.
  // The exchange's loser is on move before the card given back has landed, and in a one-way one from the deal, but leads once it has all been told.
  const exchangeTold = shownExchange !== null && !exchange.open;
  const turnShown = isMyTurn && !deal.dealing && !exchangeTold;
  /** A turn the standing pass will answer asks nothing of the viewer. */
  const turnCalls = turnShown && !passStands.armed;
  /** The hand takes its size for the turn before its keys: grown as the exchange ends, it would jump under the card just received. */
  const handOnTurn = isMyTurn && !passStands.armed && !deal.dealing && shownExchange?.oneWay !== true;
  useEffect(() => {
    onDealing?.(deal.dealing);
  }, [onDealing, deal.dealing]);
  useEffect(() => {
    onMenuOpen?.(settingsOpen);
  }, [onMenuOpen, settingsOpen]);
  const giocaFacts = React.useMemo<TableFacts>(() => ({ ...facts, isMyTurn: turnShown }), [facts, turnShown]);
  const onDealt = useCallback(() => traceOnset("moment", "dealt"), []);

  // ── Screen-reader table description ─────────────────────────────────────────
  //
  // describeTableForA11y (tableA11y.ts) does the ordering; this just
  // gathers the translated pieces it asks for.

  const tableA11yStrings = React.useMemo(() => tableStrings(t, tn), [t, tn]);

  const tableNews = React.useMemo<TableNews>(() => {
    const combo = gameState.lastPlayedCombination;
    const lastPlay: TableA11yLastPlay | null = combo
      ? {
          label: lastPlayLabel(combo, t),
          byViewer: viewerOwnsSeat(gameState.lastPlayedBy, viewerSeat, spectating),
          byName: players[gameState.lastPlayedBy]?.name ?? "",
        }
      : null;
    const opponentsA11y: TableA11yOpponent[] = players
      .filter((_, seat) => spectating || seat !== viewerSeat)
      .map((p) => ({ name: p.name, cardCount: handCountOf(p) }));
    const exchangeA11y: TableA11yExchange | undefined = exchange.open
      ? {
          open: true,
          viewerIsWinner: exchange.viewerIsWinner,
          viewerIsLoser: exchange.viewerIsLoser,
          winnerName: exchange.winner?.name ?? "",
          loserName: exchange.loser?.name ?? "",
        }
      : undefined;

    const move = gameState.lastMove;
    const moverSeat = move.kind === "deal" ? -1 : move.seat;
    const mover = players[moverSeat];
    return {
      isMyTurn: turnShown,
      turnAnswered: turnShown && !turnCalls,
      currentTurnName: players[gameState.currentTurnIndex]?.name ?? "",
      myCardCount: spectating ? null : sortedHand.length,
      lastPlay,
      opponents: opponentsA11y,
      exchange: exchangeA11y,
      roundOver: gameState.roundOver,
      matchOver,
      dealing: deal.dealing,
      move,
      viewerSeat,
      mover: { name: mover?.name ?? "", isViewer: viewerOwnsSeat(moverSeat, viewerSeat, spectating), cardCount: mover ? handCountOf(mover) : 0 },
    };
  }, [
    gameState.roundOver,
    matchOver,
    gameState.lastPlayedCombination,
    gameState.lastPlayedBy,
    gameState.lastMove,
    gameState.currentTurnIndex,
    players,
    viewerSeat,
    sortedHand.length,
    turnShown,
    turnCalls,
    deal.dealing,
    spectating,
    exchange,
    t,
  ]);
  const tableA11yLabel = React.useMemo(() => describeTableForA11y(tableNews, tableA11yStrings), [tableNews, tableA11yStrings]);

  const landingSignal = useSharedValue<LandingSignal>(NO_LANDING);
  const timeline = useTableTimeline();
  usePlayOutGate(onPlayOutThrow, timeline);
  const isTeamMode = gameState.gameMode === "teams";
  const outcome = roundOutcomeFor(players, gameState.finishingOrder, placementPoints, headlined, isTeamMode);
  const matchOutcome = matchOutcomeFor(players, matchOver ? matchWinners : undefined, shared ? matchWinners?.[0] : sideId, isTeamMode);
  const {
    passaFlashStyle,
    giocaRejectX,
    rejectPlay,
    passaRejectX,
    rejectPass,
    shakeStyle,
    tableMotion,
  } = useTableFeedback({
    isMyTurn: turnCalls,
    isFinished,
    canPass: canPass && !passStands.armed,
    lastMove: gameState.lastMove,
    viewerSeat,
    spectating,
    pileIsOurs: onViewersSide(players, players[gameState.lastPlayedBy]?.id, sideId, isTeamMode),
    scrubbed,
    roundOver: gameState.roundOver,
    outcome: scoredOutcome(outcome, gameState.finishingOrder, placementPoints),
    matchOutcome,
    scale,
    landing: landingSignal,
    timeline,
  });

  const handUp = handRaised({ turnShown: turnCalls, isFinished, exchangeOpen: exchange.open, exchangeIsMine });

  // Merged, never replaced: by the throw's commit the hand has already redrawn without the thrown cards.
  const handOrigins = useRef(new Map<string, CardFrom>());
  const [handPoses] = useState<HandPoses>(() => new Map());
  const onHandOrigins = useCallback((drawn: ReadonlyMap<string, CardFrom>) => {
    drawn.forEach((from, id) => handOrigins.current.set(id, from));
  }, []);
  const {
    pile,
    trick,
    endSweep,
    taken,
    onFlightStart,
    onFlightContact,
    onFlightDone,
    onFlightClock,
    ending,
  } = usePileFlight({
    lastPlayedCombination: gameState.lastPlayedCombination,
    lastPlayedBy: gameState.lastPlayedBy,
    lastMove: gameState.lastMove,
    scrubbed,
    laid,
    roundOver: gameState.roundOver,
    matchOver,
    viewerWon: (matchOver ? matchOutcome : outcome) === "won",
    winner: players.findIndex((p) => p.id === gameState.finishingOrder[0]),
    layout,
    seating,
    timeline,
    playTrickStart: trickStart,
    handOrigins,
    handPoses,
    roomW: frame.fieldRoomW,
    catchUp,
    playingOut: onPlayOutThrow !== undefined,
    restored,
  });
  const landed = ending?.landedAt ?? null;
  const roundEnds = gameState.roundOver && !matchOver && (onRoundLanded !== undefined || roundVote !== null || leftTable !== null);
  const podiumUp = roundEnds && !leftTable;
  const pointsWon = gameState.roundOver && pillStandings ? pillStandings.rows.find((row) => row.mine)?.gain || Math.max(0, ...pillStandings.rows.map((row) => row.gain)) : 0;
  const roundEnding = useRoundEnding({
    ended: roundEnds,
    clearsAt: podiumUp ? PODIUM_FROM : undefined,
    landed,
    hold: roundVote !== null || leftTable !== null || roundResult !== undefined,
    pileEmpty: trick.plays.length === 0,
    points: pointsWon,
    rows: pillStandings?.rows.length,
    onLanded: onRoundLanded,
  });
  const { now: podiumNow, shown: podium } = usePodium(
    podiumUp
      ? {
          players,
          looks,
          finishingOrder: gameState.finishingOrder,
          sides: opponents,
          viewerId: ownId,
          teams: isTeamMode,
          rows: pillStandings?.rows,
          target: matchScore?.target,
          layout,
          keyed: !spectating,
          cloth,
          noteFrom: scoreBox.x + scoreBox.w,
          you: t("gameShared.you"),
          disconnectedSeats,
        }
      : null,
    roundEnding.clock,
    leftTable !== null
  );
  const roundShown = useRoundOutcome({ ended: gameState.roundOver && !matchOver, outcome, landed });
  const matchShown = useRoundOutcome({ ended: gameState.roundOver && matchOver, outcome: matchOutcome, landed });
  const shown = matchShown ?? roundShown;
  const matchEnding = useRoundEnding({
    ended: matchOnTable,
    landed,
    match: true,
    pileEmpty: trick.plays.length === 0,
    points: pointsWon,
  });
  const density = useDensity();
  const boardUnit = layout.matchBoard.unit;
  // The match may end with the round under way once somebody has gone out.
  const nearlyOver = matchActions !== undefined && gameState.finishingOrder.length > 0;
  const nearlyOut = players.some((p) => handCountOf(p) <= NEARLY_OUT);
  useEffect(() => {
    if (nearlyOut) warmPodium(players.length, furniture, density);
  }, [nearlyOut, players.length, furniture, density]);
  useEffect(() => {
    if (nearlyOver) warmMatchBoard(mode, locale, { width: W, height: H }, boardUnit, density);
  }, [nearlyOver, mode, locale, W, H, boardUnit, density]);
  useAnimatedReaction(
    () => matchEnding.clock.value === ROUND_IDLE,
    (down, was) => {
      if (down && was === false) scheduleOnRN(setRoomUp, false);
    }
  );
  const leaving = useLookUp(matchEnding.clock, matchOnTable);
  const effects = useRef<ParticleEmitter>(null);
  const effectsOff = useEffectsOff();
  const wonMatch = matchOnTable && matchOutcome === "won";
  const rainPieces = () => {
    if (!matchBoard || !pillStandings) return;
    const [won] = matchStands(layout.matchBoard, matchGroups(pillStandings.rows, rowFigures, matchBoard.winnerKeys)).stands;
    const [{ frame }, last] = [won[0], won[won.length - 1].frame];
    effects.current?.emit(matchPieces({ x: (frame.x + last.x + last.w) / 2, y: frame.y + frame.h / 2 }, layout.window.width, scale, tableRng()));
  };
  useAnimatedReaction(
    () => matchEnding.clock.value >= FRAME_LANDED,
    (landed, before) => {
      if (landed && before === false && wonMatch) scheduleOnRN(rainPieces);
    }
  );
  const boardSettled = matchEndingOnsets(players.length).settled;
  const [boardRead, setBoardRead] = useState(false);
  useAnimatedReaction(
    () => matchEnding.clock.value >= boardSettled,
    (settled, before) => {
      if (before !== null && settled !== before) scheduleOnRN(setBoardRead, settled);
    }
  );
  // A shared device's table has no viewer: the winner it celebrates may be anybody.
  const ratingDue = boardRead && wonMatch && !shared && !leaving && !matchActions?.again?.tally?.voted;
  useEffect(() => {
    if (!ratingDue) return;
    const ask = setTimeout(() => {
      setBoardRead(false);
      askForRating();
    }, RATING_ASK_MS);
    return () => clearTimeout(ask);
  }, [ratingDue]);
  const roundSpoken = roundPlace > 0 ? roundResultSpoken(roundPlace, pillStandings?.rows.find((r) => r.mine), t, tn, roundName) : "";
  const [leftTableLive, setLeftTableLive] = useState(false);
  useAnimatedReaction(
    () => roundVoteShown(roundEnding.clock.value) >= 1,
    (live, prev) => {
      if (live !== prev) scheduleOnRN(setLeftTableLive, live);
    }
  );
  const wayBack = leftTableLive || !gameState.roundOver ? leftTable : null;
  // The ordinary hand-off would reach a seat only as its bot moves on, so a quick turn passes with the landing.
  const shownTurn = useShownTurn(gameState.currentTurnIndex, timeline, onPlayOutThrow !== undefined);

  const { anchors } = layout;
  // Capture, returning false: every touch on the table closes the pill on its way to
  // whatever it was for, so the pill never costs a play. The pill's own box is left to
  // the pill, whose press toggles it.
  /** The turn to call for once the table shows it. */
  const turnCalled = turnCalls && !isFinished && !gameState.roundOver && !exchange.open && !holdingForStart ? turnOf(gameState) : null;
  const pileOpen = gameState.lastPlayedCombination === null;
  const touchedTurn = useRef<string | null>(null);
  const closeScoreElsewhere = (e: GestureResponderEvent) => {
    touchedTurn.current = viewerOwnsSeat(shownTurn.now(), viewerSeat, concealed) ? turnCalled : null;
    touchSpent.current = roundEnding.skip() || scoreOpen;
    matchEnding.skip();
    if (startGated) setOpeningSpent(true);
    if (deal.dealing) deal.hurry();
    if (scoreOpen) {
      const hit = scorePillHitBox(1, { ...pillAnchor, fit: panelFit.get() }, topRowTouch(furniture));
      const { pageX: x, pageY: y } = e.nativeEvent;
      if (x < hit.x || x > hit.x + hit.w || y < hit.y || y > hit.y + hit.h) setScoreOpen(false);
    }
    return false;
  };
  // Bubble, returning false: reached only by a touch no control claimed, so a knob, the
  // pill or a sheet row never deals the next round on its way to what it was for, nor does
  // the touch that settled the count or closed the opened panel.
  const continueFromBareTable = () => {
    if (!touchSpent.current && !settingsOpen) roundResult?.onContinue();
    return false;
  };
  const cardTable = useCardTableValue(
    {
      pile: anchors.pile,
      hand: anchors.bottom,
      handWindow: { x: layout.handWindow.x, w: layout.handWindow.w },
      seats: { top: anchors.top, left: anchors.left, right: anchors.right },
      felt: {
        ...designScale(W, H),
        s: scale,
        kickAt: { x: W / 2, y: H / 2 },
        shakeAt: layout.tableCentre,
      },
    },
    tableMotion,
    handPoses
  );
  const missedInFlight = useAir(timeline, ({ inFlight }) => catchUp && inFlight);
  const { greyStyle, edgeGreyStyle, darkenStyle, greyed: linkGreyed, frozen: clockHeld } = useLinkHold(ownLink, missedInFlight);

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  useWarmCardArt();
  useEffect(installInputStyles, []);
  useLandscapeLock();
  const firstDownMs = (deal.heard[0]?.at ?? deal.startMs) - deal.startMs;
  const dealCue = useCallback((at: number) => event([{ kind: "deal", endsAt: at + firstDownMs }], Math.max(performance.now(), at)), [firstDownMs]);
  const onDealHeard = useCallback((sound: DealSound, at: number) => dealHeard({ ...sound, felt: sound.felt && !spectating }, at), [spectating]);
  // Under reduced motion no deal flies to start the cue, and sound is not motion.
  useEffect(() => {
    if (dealFresh && reduceMotion) dealCue(performance.now());
  }, [dealFresh, reduceMotion, dealCue]);

  // ── Handlers ────────────────────────────────────────────────────────────────

  // The tap handlers reach the memoized hand as props, so they are stabilized
  // by hand: a fresh arrow per render defeats every card's memo comparator.
  // Staging a play while an opponent thinks is how every game in this family
  // works, and it is what stops the turn clock starting from a blank hand.
  // Only the *submission* is gated on the turn, by `GiocaControl`'s staged
  // play, so GIOCA lights on its own the moment the turn arrives.
  const tapsReach = !(isFinished || concealed || (exchangeIsWinners && !exchangeIsMine));
  const announceTap = useCallback(
    (next: Selection, id: string) => {
      event([{ kind: next.ids.includes(id) ? "select" : "deselect" }]);
      selection.set(next);
    },
    [selection]
  );
  const handleCardPress = useCallback(
    (id: string) => {
      if (!tapsReach) return;
      announceTap(press(settle(selection.get(), heldIds, selectionMode), id), id);
    },
    [tapsReach, announceTap, selection, heldIds, selectionMode]
  );
  const uiSelection = useSelection(selection, heldIds, selectionMode, tapsReach, announceTap);
  useBenchHandle("cardPress", uiSelection.tapFromJs);
  const clearSelection = useCallback(() => {
    event([{ kind: "deselect" }]);
    selection.set({ ...settle(selection.get(), heldIds, selectionMode), ids: [] });
  }, [selection, heldIds, selectionMode]);
  // The turn went by without them: what they had chosen for it, and the mates of a card played for them, go down.
  const clearedAt = useRef(autoPassed);
  useEffect(() => {
    if (clearedAt.current === autoPassed) return;
    clearedAt.current = autoPassed;
    selection.set(NO_SELECTION);
  }, [autoPassed, selection]);
  const [refused, setRefused] = useState<Refused | null>(null);
  const showRefusal = useCallback(
    (text: string, need?: string) => {
      raiseFloat("reject", text);
      // A bare cloth has room for the whole reason; over a play, or while the exchange is speaking there, the key says what is needed.
      setRefused(need === undefined || (pileOpen && !exchangeIsMine) ? null : { need });
    },
    [raiseFloat, pileOpen, exchangeIsMine]
  );
  const saidOnCloth = refuses(float) && refused === null;
  // Asked again rather than closing over `canPass`: with `canPass` as the
  // dependency, `react-hooks/preserve-manual-memoization` refuses this memo and
  // React Compiler skips the whole component.
  const pressStanding = passStands.press;
  const handlePass = useCallback(() => {
    if (pressStanding()) return;
    const key = passKeyOf({ isMyTurn, isFinished, isNewTrick, exchangeOpen: exchange.open });
    if (key === "idle") return;
    if (key === "lead") {
      event([{ kind: "reject" }]);
      showRefusal(passRefusalLabel(t));
      rejectPass();
      return;
    }
    // Haptic only: the pass sound follows the committed state, so firing it
    // here as well would double the viewer's own pass.
    uiFeedback("light");
    selection.set({ ...settle(selection.get(), heldIds, selectionMode), ids: [] });
    onPass();
  }, [pressStanding, isMyTurn, isFinished, isNewTrick, exchange.open, onPass, selection, heldIds, selectionMode, showRefusal, rejectPass, t]);

  const giveTo = exchangeIsMine ? exchangeLoserName : null;
  const handleGioca = useGiocaPress({ store: shownSelection, facts: giocaFacts, giveTo, onPlay, onRefuse: showRefusal, rejectPlay, onGive: onExchangeGive });

  // The keys are drawn a little behind the table: a press must meet the turn as it is, or a second tap would pass for the next player and one just as the turn comes be refused.
  const pressNow = useRef({ passa: handlePass, gioca: handleGioca });
  useLayoutEffect(() => {
    pressNow.current = { passa: handlePass, gioca: handleGioca };
  });
  const pressPassa = useCallback(() => pressNow.current.passa(), []);
  const pressGioca = useCallback(() => pressNow.current.gioca(), []);

  // ── Render ──────────────────────────────────────────────────────────────────

  const top = topPlay(trick.plays);
  const onTop = top?.combo ?? null;
  const closer = top ? players[top.playedBy] : undefined;
  const closedByWinners =
    roundShown === "won" && onViewersSide(players, closer?.id, headlined, isTeamMode);

  // Named off the trick, not `gameState.lastPlayedBy` — the pile lags the
  // game state by the flight animation, and reading the seat straight off the
  // game state would name the *new* player over the *old* combination for the
  // length of one throw. Spectating, the bottom seat is someone else's, so no
  // play on the felt is the watcher's own.
  const playedByViewer = viewerOwnsSeat(top?.playedBy ?? null, viewerSeat, spectating);
  const lastPlayName = top === null ? "" : playerLabel(playedByViewer, players[top.playedBy]?.name ?? "", t);

  const topBarA11yLabel = pillNote?.text ?? topBarLabel(onTop, playedByViewer, lastPlayName, t);

  const seatNames = players.map((p) => p.name);
  const turnFacts = {
    roundOver: gameState.roundOver,
    matchOver,
    dealing: deal.dealing,
    exchange: { spoken: exchangeSpoken, open: exchange.open, winnerSeat: exchange.open ? exchange.winnerSeat : null },
    timer: turnTimer,
    isBot: (seat: number) => players[seat]?.type === "bot" || (!!players[seat] && vacatedOf(players[seat])),
    vote: !spectating && roundVote?.deadline ? { ...roundVote.deadline, voted: roundVote.voted } : null,
    isMyTurn,
    isFinished,
    isNewTrick,
    holdingForStart,
    held: clockHeld,
    turnToken: turnOf(gameState),
    t,
  };
  const held = shownExchange ? { lamp: exchangeLamp(shownExchange, stages) } : shown !== null ? { lamp: null } : null;
  const clockActive = clockIsActive(turnFacts);
  const linkDown = linkIsDown(connectionNote) ? connectionNote : null;
  /** A note stands between the pile and the hand, where the cloth's own words are. */
  const noteUp = tableNotice.notice !== null && !tableWithdrawn;
  const link = chipConnection(connectionNote, clockActive || choiceOpen);
  const keys = keysShown({ asked: handUp, roundOver: gameState.roundOver, isFinished, exchangeOpen: exchange.open, isNewTrick, matchOnTable });
  const linkLost = connectionNote?.state === "lost";
  const passaUp = keys.passa || passStands.armed || passStands.offered;
  const passaLight = useKeyLight(passaUp && !linkLost, keys.keysStand);
  const giocaLight = useKeyLight(keys.gioca && !linkLost, keys.keysStand);
  const handFade = useReachFade(keys.hand);
  const handAway = useMakesWay(podiumUp, roundEnding.clock, layout.handZoneH + layout.handRaise);
  const handVeil = a11yVeiled(!keys.hand || podiumUp);

  const startCardDue = gameState.openingCard !== null;
  const whoStarts: StartReason | undefined =
    startReason ??
    (gameState.openingCard
      ? { type: "start_card", card: gameState.openingCard, playerIdx: gameState.currentTurnIndex }
      : undefined);
  const startGated = holdingForStart && !!startReason;
  const oneWayPhase = isOneWay(gameState.exchangePhase) ? gameState.exchangePhase : null;
  const nothingBack =
    oneWayPhase && whoStarts?.type === "lost_round"
      ? { name: players[oneWayPhase.winnerIdx]?.name ?? "", isViewer: viewerOwnsSeat(oneWayPhase.winnerIdx, viewerSeat, spectating) }
      : undefined;

  const opening: WhoStarts | null =
    hand !== "covered" && !gameState.roundOver && (startGated || startCardDue) && whoStarts
      ? {
          reason: whoStarts,
          starterName: players[whoStarts.playerIdx]?.name ?? "",
          starterIsViewer: viewerOwnsSeat(whoStarts.playerIdx, viewerSeat, spectating),
          nothingBack,
        }
      : null;

  const seatTable: Omit<SeatTable, "onMoveSeat"> = {
    passed,
    disconnectedSeats,
    exchangeLit,
    exchangeShift,
  };
  const inPile = (r: Rect): Rect => ({ ...r, x: r.x - layout.pile.x, y: r.y - layout.pile.y });
  const exchangePlaces = { pass: inPile(layout.exchangeWords.pass), ask: inPile(layout.exchangeWords.ask) };
  const underAsk = { ...layout.turnWord.open, y: anchors.pile.y };
  const word = exchangeWord(shownExchange, stages, { chip: exchangeChip, pillNote, prompt: exchangePrompt });
  const { watched } = layout;
  const voteCalls = useEndMatchCall(endMatchVote, link !== null);
  // Between two rounds they wait as somebody who went out does: the players say when it goes on.
  // Without the round's points it is not known yet whether there is another.
  const watchingText = t(gameState.roundOver && placementPoints !== NO_POINTS ? "gameTable.waitingOthers" : "gameTable.watching");
  const watching = spectating && !link && !matchOver ? sentencePlace(layout, watchingText) : null;
  const votePlace = endMatchVote?.voted ? layout.sentence : layout.voteCall;
  const heard = voteCalls ? votePlace : (watching ?? (link !== null && !linkIsDown(link) ? layout.sentence : null));
  const seatWords = { top: seatLines(layout, "top", heard), left: seatLines(layout, "left"), right: seatLines(layout, "right") };
  const lasts = OPPONENT_SIDES.filter((side) => opponents[side] && handCountOf(opponents[side].player) === 1).join(" ");
  const lamps = useLampLevels(lampSide(held, gameState.currentTurnIndex, viewerSeat, players.length));
  // The most one round is worth to a side, and who would win the match with it.
  const most = pointsFor(0, players.length) + (isTeamMode ? pointsFor(1, players.length) : 0);
  const callsMatch = matchScore && !matchScore.single && !gameState.roundOver
    ? players.flatMap((p, seat) => ((matchScore.scores[isTeamMode ? (p.team ?? "") : p.id] ?? 0) + most >= matchScore.target ? [seatDirection(seat, viewerSeat, players.length)] : []))
    : [];
  const oneLeft = gameState.roundOver ? [] : OPPONENT_SIDES.filter((side) => lasts.includes(side));
  const show = useShowClock(landingSignal, lamps, callsMatch.length > 0 ? MATCH_DARK : 0);
  const lights = (of: Cue, by: FlyDirection) => {
    if (show.cue(of, by)) effects.current?.cue(of, by);
  };
  const { swept } = trick;
  const litFor = useRef(swept);
  useEffect(() => {
    if (swept === litFor.current) return;
    litFor.current = swept;
    const by = swept && topPlay(swept.plays)?.dir;
    if (by && !reduceMotion) lights("taken", by);
  });
  const moved = useRef(gameState.lastMove);
  useEffect(() => {
    const move = moveSince(moved.current, gameState.lastMove);
    moved.current = gameState.lastMove;
    if (move?.kind === "pass" && !scrubbed) lights("pass", seatDirection(move.seat, viewerSeat, players.length));
  });
  useShownGate(onShown, { seq: gameState.lastMove.seq, currentTurnIndex: gameState.currentTurnIndex, turn: shownTurn, timeline, landing: landingSignal, show });
  const seatOnTurn = (place: OpponentSide, { onMoveSeat, clockOf }: TableTurn) => {
    const opponent = opponents[place];
    return (
      opponent && (
        <OpponentSeat
          place={place}
          player={opponent.player}
          look={looks[opponent.seat]}
          partner={onViewersSide(players, opponent.player.id, sideId, isTeamMode)}
          {...seatView(opponent.seat, opponent.player, { ...seatTable, onMoveSeat })}
          holds={!spectating}
          dealArrivals={deal.arrivalsFor(opponent.seat)}
          at={layout.seats[place]}
          stands={layout.stands[place]}
          rises={layout.rises[place]}
          nameLine={seatWords[place].name}
          markLine={seatWords[place].mark}
          nameless={tray.open && place === "right" && trayPlace(layout, locale).covers}
          scale={scale}
          countdown={clockOf(opponent.seat)}
          focusMode={focusMode && !spectating}
          ending={roundEnding.clock}
          seats={players.length}
          coming={comings?.[opponent.seat]}
          out={seatOutOf(podium, place, roundEnding.clock)}
          flash={ringFlash}
          landing={landingSignal}
          taken={taken}
          lamps={lamps}
        />
      )
    );
  };
  const opponentSeat = (place: OpponentSide) => <WithTurn>{(turn) => seatOnTurn(place, turn)}</WithTurn>;

  const nearSide = ({ w }: { w: number }) => ({ x: W / 2, y: H + w, w });
  const watches = spectating && arrival?.seats[0];
  const leavers = !arrival
    ? NOBODY
    : spectating
    ? watches && watcher ? [{ name: watcher, look: figureOf(watcher, chosenFigures), from: watches, to: nearSide(watches), sits: "bottom" as const }] : NOBODY
    : players.flatMap((p, seat): Leaving[] => {
        const from = arrival.seats[seat];
        const place = OPPONENT_SIDES.find((side) => opponents[side]?.seat === seat);
        if (!from || (seat !== viewerSeat && !place)) return [];
        const at = place && layout.seats[place];
        const to = at ? { x: at.x + at.w / 2, y: at.y + at.h / 2, w: at.w } : nearSide(from);
        return [{ name: p.name, look: looks[seat], from, to, sits: place ?? "bottom" }];
      });

  // A key or a card that held focus is withdrawn by the move it made; the next thing to act on takes it.
  useEffect(() => restoreFocus(FOCUS_AFTER), [gameState, concealed, deal.dealing, tableWithdrawn, leftTableLive]);

  // The last hook: effects run in declaration order, so every producer above has queued its moments.
  useEffect(() => timeline.flush());

  return (
    <CardTableProvider value={cardTable}>
    <TableTurnProvider shown={shownTurn} held={held} facts={turnFacts} names={seatNames} viewerSeat={viewerSeat} concealed={concealed} currentTurnIndex={gameState.currentTurnIndex} lamps={lamps} lasts={lasts}>
    <View testID="game-root" role="main" style={[styles.root, clipOverflow]} onStartShouldSetResponderCapture={closeScoreElsewhere} onStartShouldSetResponder={continueFromBareTable}>
      <Animated.View testID="table-felt" style={[StyleSheet.absoluteFill, { bottom: dockH, right: side }, FELT_Z, edgeGreyStyle]} pointerEvents="none" {...a11yHidden()}>
        <Animated.View style={[StyleSheet.absoluteFill, shakeStyle]}>
          <TablePicture rim={layout.rim}>
            <WithTurn>{({ on }) => <TableLamps rim={layout.rim} places={layout.turnLight} lamps={lamps} on={on} watched={spectating} />}</WithTurn>
            <RoyalSign royal={grade?.suit ?? null} rim={layout.rim} lamps={lamps} landing={landingSignal} show={show} />
          </TablePicture>
          <ClothDark dark={show.dark} />
          {/* `Later` inside: around it, it would hold back the table's side of what they draw and not the turn's. */}
          <WithTurn>
            {({ on, countdown }) => (
              <Later>
                <MoodLight rim={layout.rim} places={layout.turnLight} lamps={lamps} lasts={oneLeft} match={callsMatch} on={on} late={show.late} />
                <Hurry clock={countdown} tell={show.hurry} />
              </Later>
            )}
          </WithTurn>
          <ClothLight rim={layout.rim} pile={anchors.pile} show={show} armed={dropArmed} deal={deal} />
          <WhoStartsWords at={layout.turnWord.under} room={cloth.w * OPENING_ROOM} scale={furniture} who={linkDown || deal.dealing || noteUp ? null : opening} arriving={arrival ? standing : undefined} />
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, arrival && standing]}>
            <WithTurn>
              {({ mine, countdown }) => (
                <>
            <YourTurn at={layout.turnWord[pileOpen ? "open" : "under"]} chosen={pileOpen ? null : uiSelection.shown} refused={pileOpen ? saidOnCloth : noteUp} scale={furniture} turn={mine ? turnCalled : null} stuck={onlyPass} taken={opening !== null || shownExchange !== null} after={top && playWordOf(top.combo.type, playGrade(top.combo)) !== null ? top.key : null} landing={landingSignal} clock={countdown} timed={clockActive} touched={touchedTurn} />
            {keys.gioca && clockActive && (mine || exchange.open) && <LastSeconds clock={countdown} at={exchange.open ? underAsk : layout.turnWord[pileOpen ? "open" : "under"]} scale={furniture} />}
                </>
              )}
            </WithTurn>
          </Animated.View>
        </Animated.View>
      </Animated.View>

      {arrival && <LeavingRoom arrival={arrival} rim={layout.rim} portraits={leavers} />}

      <Animated.View testID="game-layer" style={[styles.game, { bottom: dockH, right: side }, clipOverflow, TABLE_Z]}>
        <TableAnnouncer news={tableNews} strings={tableA11yStrings} veiled={tableWithdrawn} />
        <A11yStatus testID="table-summary" live="off" label={tableA11yLabel} veiled={tableWithdrawn} />
        {/* Drawn by the pile alone: a reader finds the last play where it lies. */}
        <Animated.View
          testID="game-top-bar"
          {...a11yGroup(topBarA11yLabel)}
          pointerEvents="none"
          {...behindVeil}
          style={[styles.pileSaid, boxStyle(layout.pile), focusFadeStyle, greyStyle]}
        />

        <Animated.View
          testID="game-hud-stack"
          pointerEvents={stackFocused ? "none" : "box-none"}
          {...clockVeil}
          style={[
            styles.sentence,
            { left: layout.sentence.x, top: layout.sentence.y, width: layout.sentence.w },
            (holdingForStart || (darkenStyle && linkGreyed)) && HELD_CLOCK_Z,
            stackFadeStyle,
          ]}
        >
          <A11yVeil veil={clockVeil}>
            <WithTurn>
              {({ spoken, countdown, clock }) => (
                <WindowTurnChip
                  scale={furniture}
                  room={layout.sentence.w}
                  spokenSeat={spoken}
                  countdown={countdown}
                  {...clock}
                  connection={settingsOpen && !linkDown ? null : link}
                />
              )}
            </WithTurn>
          </A11yVeil>
        </Animated.View>

        {/* Before the score in the tree, on its layer: the open standings lie over the players. */}
        {podium && <RoundPodium podium={podium} seats={layout.seats} watched={watched?.at} clock={roundEnding.clock} veil={behindVeil} />}

        {people && !podium && !matchOnTable && !leaving && (
          <View {...behindVeil} pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.seatKeys]}>
            <A11yVeil veil={behindVeil}>
              {people.players.map((player) => {
                const place = seatDirection(player.seat, viewerSeat, players.length);
                const at = place === "bottom" ? watched?.at : layout.seats[place];
                if (!at) return null;
                const { x, y, w, h } = at;
                const target = Math.max(w, TOUCH_TARGET_MIN);
                return (
                  <Pressable
                    key={player.id}
                    testID={`seat-key-${place}`}
                    accessibilityRole="button"
                    accessibilityLabel={t("playerMenu.openA11yLabel", { username: player.username })}
                    onPress={() => people.onOpen(player)}
                    style={({ pressed }) => [
                      styles.seatKey,
                      { left: x + (w - target) / 2, top: y + (h - target) / 2, width: target, height: target, borderRadius: target / 2 },
                      pressed && styles.seatKeyPressed,
                    ]}
                  />
                );
              })}
            </A11yVeil>
          </View>
        )}

        {pillStandings && matchScore && (pillDrawn || roomUp) && (
          <Animated.View {...behindVeil} testID="score-pill-layer" pointerEvents="box-none" style={[styles.pillLayer, greyStyle, standing]}>
            {pillDrawn && (
            <ScorePill
              standings={pillStandings}
              target={matchScore.target}
              open={scoreOpen}
              onPress={toggleScore}
              anchor={pillAnchor}
              onWord={measureScore}
              liveFit={liveFit}
              fit={panelFit}
              ending={roundEnding.clock}
              figures={rowFigures}
              away={matchOnTable}
            />
            )}
            {roomUp && <MatchRoom mode={mode} rim={layout.rim} ending={matchEnding.clock} />}
          </Animated.View>
        )}

        {matchOnTable && !leaving && matchBoard && pillStandings && matchScore && (
          <Animated.View {...behindVeil} exiting={reduceMotion ? undefined : FadeOut.duration(Motion.duration.tap)} testID="match-board-layer" pointerEvents="box-none" style={styles.matchLayer}>
            <A11yVeil veil={behindVeil}>
              <MatchBoard
                place={layout.matchBoard}
                winner={matchBoard.winner}
                winnerKeys={matchBoard.winnerKeys}
                standings={pillStandings}
                figures={rowFigures}
                actions={matchBoard.actions}
                race={pillRace(matchScore, t)}
                nameOf={(row) => standingName(row, pillStandings, t)}
                spoken={standingsSpoken(pillStandings, t, tn)}
                ending={matchEnding.clock}
              />
            </A11yVeil>
          </Animated.View>
        )}

        {/* Whatever stands in the place of the table's sentence, one at a time. */}
        {(endMatchVote || spectating) && (
          <View {...behindVeil} pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: BANNER_BAND_Z }]}>
            <A11yVeil veil={behindVeil}>
              {endMatchVote && <EndMatchCall {...endMatchVote} at={votePlace} scale={furniture} stands={voteCalls && !settingsOpen} />}
              {watching && !settingsOpen && <LineSlab testID="watching" at={watching} scale={furniture} icon="eye-outline" text={watchingText} />}
            </A11yVeil>
          </View>
        )}

        {(linkDown || wayBack) && (
          <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: Layer.slab }]}>
            {linkDown ? (
              <LinkDown key={linkDown.state} note={linkDown} at={layout.underPile} scale={furniture} veil={behindVeil} />
            ) : (
              wayBack && <LeftTable {...wayBack} at={layout.slab} scale={furniture} veil={behindVeil} />
            )}
          </View>
        )}

        {unlocked && unlocked.length > 0 && !leaving && (podiumNow || matchOnTable) && (
          <MedalsWon
            ids={unlocked}
            podium={podiumNow?.note}
            layout={layout}
            ending={podiumNow ? roundEnding.clock : matchEnding.clock}
            givesWay={noteUp}
            veil={behindVeil}
          />
        )}

        {resultOnTable && !spectating && (
          <View {...behindVeil} pointerEvents="box-none" style={[styles.voteSpot, styles.resultSpot, { left: layout.buttons.gioca.x, top: layout.buttons.gioca.y }]}>
            <A11yVeil veil={behindVeil}>
              {roundPlace > 0 && <RoundResultSpoken spoken={roundSpoken} ending={roundEnding.clock} />}
              <WithTurn>
              {({ countdown }) => (
              <RoundOnward
                vote={roundVote}
                clock={roundVote ? roundVote.deadline && countdown : roundResult?.clock}
                onContinue={roundResult?.onContinue}
                touchSpent={touchSpent}
                spoken={roundSpoken}
                ending={roundEnding.clock}
                size={actionBtn}
                width={buttons.gioca.w}
                scale={keyScale(scale)}
              />
              )}
              </WithTurn>
            </A11yVeil>
          </View>
        )}

        <FloatSlot
          float={float}
          at={{ x: anchors.pile.x, y: layout.floatTop }}
          refusal={pileOpen && refused === null ? layout.refusal : null}
          choice={shownSelection}
          between={podiumNow ? [podiumNow.note, podiumNow.noteUnder] : [layout.noteRoom[stage]]}
          hushed={scoreOpen && podiumNow !== null}
          onNoteGone={noteGone}
          onSaid={said}
          scale={scale}
          veiled={tableWithdrawn}
        />
        {opening && <WhoStartsGate {...opening} gated={startGated} veiled={veil.sheet} choosing={() => shownSelection.get().ids.length > 0} onDone={() => setOpeningSpent(true)} />}

        <Animated.View testID="control-rail-layer" pointerEvents="box-none" style={[StyleSheet.absoluteFill, RAIL_Z, edgeGreyStyle, standing]}>
          <Later unseen={arrival !== null}>
          <ControlRail
            veiled={behindCoverOnly}
            corners={corners}
            menu={dock ? (
              <RailKnob a11yLabel={t("common.back")} onPress={onQuit} {...knob}>
                <KnobGlyph name="chevron-back-outline" knob={knob.size} color={TableLook.ivory} />
              </RailKnob>
            ) : (
              <RailKnob
                onPress={() => setOffRail((at) => (at === "sheet" ? null : "sheet"))}
                a11yLabel={t("gameTable.settingsA11yLabel")}
                expanded={settingsOpen}
                {...knob}
              >
                <MenuGlyph open={settingsOpen} knob={knob.size} color={TableLook.ivory} />
                {endMatchVote && !endMatchVote.voted && !settingsOpen && <View testID="menu-dot" pointerEvents="none" style={[styles.menuDot, { width: MENU_DOT * furniture, height: MENU_DOT * furniture, borderRadius: (MENU_DOT * furniture) / 2 }]} />}
              </RailKnob>
            )}
            extra={
              <Animated.View pointerEvents={focusMode ? "none" : undefined} style={focusFadeStyle}>
                {railExtra?.(knob, tray)}
              </Animated.View>
            }
          />
          </Later>
          {watchers > 0 && !settingsOpen && (
            <Animated.View pointerEvents="none" {...behindCoverOnly} style={[StyleSheet.absoluteFill, focusFadeStyle]}>
              <Watchers at={layout.watchers} scale={furniture} count={watchers} />
            </Animated.View>
          )}
        </Animated.View>

        {darkenStyle && <Animated.View testID="grey-scrim" pointerEvents="none" {...a11yHidden()} style={[styles.greyScrim, darkenStyle]} />}

        <MenuSheet
          open={settingsOpen}
          rail={frame.rail}
          topPad={frame.topPad + frame.surplus + CLEAR.edge}
          bottomPad={frame.bottomPad + CLEAR.edge}
          room={W - frame.rail - frame.tableRight}
          scale={keyScale(scale)}
          extra={endMatchVote && <EndMatchVote {...endMatchVote} scale={keyScale(scale)} onPress={() => { closeSettings(); endMatchVote.onPress(); }} />}
          clock={ownClock}
          watching={spectating}
          onClose={closeSettings}
          onExit={() => {
            closeSettings();
            onQuit();
          }}
        />

        <View
          testID="banner-band"
          {...behindVeil}
          style={[styles.bannerBand, { top: layout.chipsBottom, ...layout.bannerBand }]}
        >
          <A11yVeil veil={behindVeil}>{banners}</A11yVeil>
        </View>


        {/* The light on the rim shakes with the rim. */}
        <Animated.View testID="effects" pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: matchOnTable ? Layer.matchPieces : Layer.particles }, shakeStyle]}>
          {!effectsOff && <ParticleLayer room={layout.window} scale={scale} rim={layout.rim} dust={dust} rains={wonMatch} landing={landingSignal} falling={show.falling} ref={effects} />}
        </Animated.View>

        {/* Same coordinates, overflow visible so slots and buttons can extend out.
            `dataSet` and not `accessibilityLabel`: this sentence is the browser
            harness's hook, and a container without `accessible` names nobody on any
            platform. It cannot have `accessible` either — that would collapse the
            PASSA/GIOCA buttons and every card underneath into one unreachable leaf.
            Players find the same sentence in `table-summary` above. */}
        <Animated.View
          testID="game-table"
          {...harnessState({ tableState: tableA11yLabel, dealing: String(deal.dealing) })}
          {...behindVeil}
          style={[
            sharedTableStyles.tableOverlay,
            TABLE_Z,
            layout.tableBox,
            greyStyle,
            bare && lit,
          ]}
        >
          <A11yVeil veil={behindVeil}>
          <Animated.View testID="table-content" style={[sharedTableStyles.tableContent, shakeStyle]}>
            <HeldCardArt />
            <View testID="table-top-section" style={[sharedTableStyles.topSection, layout.placed.topBand]}>
              <View style={[sharedTableStyles.seat, layout.placed.seatTop]}>{opponentSeat("top")}</View>
            </View>

            {/* The flier's first frame sits on its own hand slot or fan, so the pile's band paints above both while one is up. */}
            <PileBand pile={pile} style={[sharedTableStyles.midSection, layout.placed.midBand, shownExchange !== null && styles.raised]} raised={styles.raised}>
              <View style={[sharedTableStyles.seat, layout.placed.seatLeft]}>
                {opponentSeat("left")}
              </View>

              <View style={[sharedTableStyles.centerSection, layout.placed.pile]}>
                <LivePile
                  pile={pile}
                  signal={landingSignal}
                  onFlightStart={onFlightStart}
                  onFlightContact={onFlightContact}
                  onFlightEnd={onFlightDone}
                  onFlightClock={onFlightClock}
                  onSweepEnd={endSweep}
                  roomW={frame.fieldRoomW}
                  scale={scale}
                  hidden={startCardDue}
                  opacity={roundEnding.pileOpacity}
                  lit={closedByWinners}
                  falling={show.falling}
                />

                <ExchangeWords word={settingsOpen ? null : word} places={exchangePlaces} scale={furniture} pulse={refusedGives} veiled={tableWithdrawn} />

                {/* Beside the pile, not beside the table: the flight has to
                    settle exactly where the pile then draws the same cards,
                    and the rail makes the table box asymmetric — centred on the
                    screen instead, the combination lands and then jumps. */}
                {shownExchange && (
                  <ExchangeLegs
                    key={stages.key}
                    announced={shownExchange}
                    stages={stages}
                    layout={layout}
                    seating={seating}
                    handOrigins={handOrigins}
                    go={!deal.dealing && hand !== "covered"}
                    viewerSeat={concealed ? null : viewerSeat}
                    scale={scale}
                    flash={ringFlash}
                    lifted={lifted}
                    onStage={onExchangeStage}
                    onReady={onExchangeLegsReady}
                    onDismiss={exchangeAnnouncement?.onDismiss ?? NO_DISMISS}
                    holdMsOverride={exchangeAnnouncement?.holdMsOverride}
                  />
                )}

                {deal.cards.length > 0 && (
                  <MountsLater key={deal.cards[0].key} unseen>
                  <DealFlights
                    cards={deal.cards}
                    scale={scale}
                    clock={deal.clock}
                    startMs={deal.startMs}
                    after={arrival?.clock}
                    endMs={deal.endMs}
                    pace={deal.pace}
                    heard={deal.heard}
                    onStarted={dealCue}
                    onHeard={onDealHeard}
                    onLanded={deal.onLanded}
                  />
                  </MountsLater>
                )}
              </View>

              <View style={[sharedTableStyles.seat, layout.placed.seatRight]}>
                {opponentSeat("right")}
              </View>
            </PileBand>

            <View testID="hand-zone" style={[sharedTableStyles.handSection, layout.placed.handZone]}>
              {!spectating && (
                <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, arrival && standing]}>
                  <Animated.View
                    testID="passa-slot"
                    pointerEvents={passaLight.pointerEvents}
                    {...a11yVeiled(!passaUp)}
                    style={[styles.handButton, layout.placed.passa, passaLight.style]}
                  >
                    <Later unseen={arrival !== null}>
                    <PassaButton
                      canPass={canPass}
                      answers={passKey !== "idle" || passaUp}
                      onlyMove={onlyPass}
                      standing={passStands.armed ? "armed" : passStands.offered ? "offered" : null}
                      flashStyle={passaFlashStyle}
                      rejectX={passaRejectX}
                      onPress={pressPassa}
                      a11yLabel={passStands.armed ? (isMyTurn ? t("gameTable.passA11yStandingNow") : t("gameTable.passA11yStanding")) : passStands.offered ? t("gameTable.passA11yStand") : passKey === "lead" ? t("gameTable.passA11yLead") : onlyPass ? t("gameTable.nothingToPlay") : t("gameTable.passA11yLabel")}
                      size={actionBtn}
                      width={buttons.gioca.w}
                      scale={keyScale(scale)}
                    />
                    </Later>
                  </Animated.View>
                </Animated.View>
              )}

              {!spectating && (
              <Animated.View
                testID="hand-slot"
                onStartShouldSetResponderCapture={passStands.onHandTouch}
                pointerEvents={podiumUp ? "none" : handFade.pointerEvents}
                {...handVeil}
                style={[styles.handSlot, layout.placed.handWindow, handFade.style, handAway]}
              >
              <A11yVeil veil={handVeil}>
              <FinishStatus place={gameState.roundOver ? null : ownPlace} />
              {ownPlace !== null ? (
                <View style={[styles.finishedRow, { height: handVisibleH(handCardH) }]}>
                  <FinishStand place={ownPlace} seats={players.length} name={viewer.name} look={looks[viewerSeat]} height={handVisibleH(handCardH)} room={layout.handCeiling} foot={keyFoot(frame.bottomPad, scale) - layout.handRaise} scale={scale} arrives={!resumedOut} over={gameState.roundOver} />
                </View>
              ) : (
                <MountsLater unseen={deal.hand !== undefined}>
                <WithTurn>
                {({ on }) => (
                <HandRow
                  lamp={{ lamps, burns: on !== null, mine: on === "bottom" }}
                  facts={facts}
                  turnShown={turnShown}
                  handOnTurn={handOnTurn}
                  lit={handUp}
                  viewerSeat={concealed ? null : viewerSeat}
                  arrangement={handOrder}
                  exchange={{ shown: shownExchange, stages, giveableIds, lifted }}
                  deal={{ key: deal.key, hand: deal.hand && { ...deal.hand, onDealt } }}
                  geometry={{
                    availW: layout.handWindow.w,
                    roomW: frame.handRoomW,
                    ceiling: layout.handCeiling,
                    raise: layout.handRaise,
                    scale,
                    onOrigins: onHandOrigins,
                  }}
                  moves={{ seq: gameState.lastMove.seq, ownPlay: gameState.lastMove.kind === "play" && viewerOwnsSeat(gameState.lastMove.seat, viewerSeat, spectating) }}
                  rejectX={giocaRejectX}
                  selection={{
                    store: shownSelection,
                    ui: uiSelection,
                    onActivate: handleCardPress,
                    onClear: clearSelection,
                    onRefused: refuseGive,
                  }}
                  drop={linkLost ? undefined : { facts: giocaFacts, onPlay, onRefuse: showRefusal, rejectPlay, armed: dropArmed }}
                  onCardHeld={passStands.onCardHeld}
                />
                )}
                </WithTurn>
                </MountsLater>
              )}
              </A11yVeil>
              </Animated.View>
              )}

              {watched && viewer && (
                <View style={[styles.handButton, { left: watched.at.x - layout.handZone.x, top: watched.at.y - layout.handZone.y }]}>
                  <WithTurn>
                  {({ onMoveSeat, clockOf }) => (
                  <OpponentSeat
                    watched
                    place="top"
                    player={viewer}
                    look={looks[viewerSeat]}
                    {...seatView(viewerSeat, viewer, { ...seatTable, onMoveSeat })}
                    dealArrivals={deal.arrivalsFor(viewerSeat)}
                    at={watched.at}
                    nameLine={watched.line}
                    markLine={watched.line}
                    stands={watched.stands}
                    scale={scale}
                    countdown={clockOf(viewerSeat)}
                    ending={roundEnding.clock}
                    seats={players.length}
                    flash={ringFlash}
                    landing={landingSignal}
                    out={seatOutOf(podium, null, roundEnding.clock)}
                  />
                  )}
                  </WithTurn>
                </View>
              )}

              {!spectating && (
                <Animated.View testID="key-comes" pointerEvents="box-none" style={[StyleSheet.absoluteFill, arrival && standing]}>
                  <Animated.View
                    testID="gioca-slot"
                    pointerEvents={giocaLight.pointerEvents}
                    {...a11yVeiled(!keys.gioca)}
                    style={[styles.handButton, layout.placed.gioca, giocaLight.style]}
                  >
                    <WithTurn>
                    {({ mine, countdown }) => (
                    <Later unseen={arrival !== null}>
                    <GiocaControl
                      store={shownSelection}
                      facts={giocaFacts}
                      giveTo={giveTo}
                      lit={handUp}
                      rejectX={giocaRejectX}
                      refused={refuses(float) ? refused : null}
                      saidOnCloth={pileOpen && saidOnCloth}
                      onPress={pressGioca}
                      clock={keys.gioca && (mine || exchange.open) ? { countdown, timed: clockActive } : null}
                      size={actionBtn}
                      width={buttons.gioca.w}
                      scale={keyScale(scale)}
                    />
                    </Later>
                    )}
                    </WithTurn>
                  </Animated.View>
                </Animated.View>
              )}
            </View>
          </Animated.View>
          </A11yVeil>
        </Animated.View>


        <PlayWord play={playWordOf(lastPlayedCombination?.type, grade)} at={layout.playWord} landing={landingSignal} />

        <A11yVeil veil={behindSheetOnly}>{overlays?.(behindSheetOnly, layout, stage, tray, podiumNow ? standsOf(podiumNow) : undefined)}</A11yVeil>

        {leaving && !matchOnTable && (
          <View {...a11yHidden()} style={styles.lookingUp}>
            <MatchRoom mode={mode} rim={layout.rim} ending={matchEnding.clock} />
          </View>
        )}

        <RotateOverlay up={portrait} />
      </Animated.View>
      {dock && dockH > 0 && (
        <Animated.View testID="dock" pointerEvents={settingsOpen ? "none" : "box-none"} {...behindVeil} style={[styles.dock, { height: dockH }, edgeGreyStyle]}>
          <A11yVeil veil={behindVeil}>{dock.bar}</A11yVeil>
        </Animated.View>
      )}
      {dock && dockH > 0 && (
        <View {...behindSheetOnly} style={[styles.aside, { bottom: dockH }]}>
          <A11yVeil veil={behindSheetOnly}>{dock.aside}</A11yVeil>
        </View>
      )}
    </View>
    </TableTurnProvider>
    </CardTableProvider>
  );
}

const styles = StyleSheet.create({
  raised: { zIndex: Layer.moment },
  root: { flex: 1, backgroundColor: TableLook.ink, overflow: "hidden" },
  game: { ...StyleSheet.absoluteFill, overflow: "hidden" },

  bannerBand: {
    position: "absolute",
    alignItems: "center",
    zIndex: BANNER_BAND_Z,
    pointerEvents: "box-none",
  },
  dock: { position: "absolute", left: 0, right: 0, bottom: 0, zIndex: Layer.table },
  aside: { position: "absolute", top: 0, right: 0, zIndex: Layer.sheet, pointerEvents: "box-none" },
  voteSpot: { position: "absolute", zIndex: BANNER_BAND_Z },
  resultSpot: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  menuDot: { position: "absolute", right: "9%", top: "9%", backgroundColor: TableLook.gold },

  sentence: { position: "absolute", zIndex: Layer.moment },
  pileSaid: { position: "absolute", zIndex: Layer.moment },
  pillLayer: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, zIndex: Layer.moment },
  greyScrim: { ...StyleSheet.absoluteFill, zIndex: Layer.greyScrim, backgroundColor: Colors.shadow },
  /** Over all that lies on the table or stands at its edge, which it covers as it comes down. */
  lookingUp: { ...StyleSheet.absoluteFill, zIndex: Layer.sheet },
  matchLayer: { ...StyleSheet.absoluteFill, zIndex: Layer.matchBoard },
  handSlot: { position: "absolute", justifyContent: HAND_ZONE_ALIGN },
  handButton: { position: "absolute" },
  seatKeys: { zIndex: Layer.moment },
  seatKey: { position: "absolute" },
  seatKeyPressed: { backgroundColor: withAlpha(TableLook.ivory, 0.22) },


  finishedRow: { alignItems: "center", justifyContent: "flex-end" },

});
