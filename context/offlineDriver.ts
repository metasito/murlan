// What keeps the offline table moving with nobody else at it: the bot turn loop, the next deal once a
// round has landed, the response deadline, and the bot's side of the exchange. The screen maps it onto
// <GameTable>; the moves themselves are the provider's commands, and a bot's is chosen in lib/game/autoMove.ts.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { useLocalExchange, useLocalMatch, useLocalTable } from "@/context/gameHooks";
import type { TableHand } from "@/components/GameTable";
import { useCountdown, type CountdownClock } from "@/components/table/countdown";
import { isOneWay, type ExchangeHold } from "@/lib/game/sharedGameFlow";
import { E2E_FAST, e2e, exchangeHold } from "@/lib/e2eConfig";
import { flushSync } from "@/lib/flushSync";
import { roundUnplayed } from "@/lib/game/gameEngine";
import { turnOf } from "@/lib/game/moves";
import { deviceIsShared, offlineTurnSeconds, playingOut, thinkLeft, turnSchedule, type Gate } from "@/lib/game/turnSchedule";
import { roundResultDealMs } from "@/lib/timeline/roundEnding";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTableChoices } from "@/context/SettingsContext";

const EXCHANGE_HOLD = exchangeHold(Platform.OS);

const onAppState = (changed: () => void) => {
  const sub = AppState.addEventListener("change", changed);
  return () => sub.remove();
};
/** Out of the player's sight. iOS's `inactive` is a call, the app switcher or a pulled-down panel over the table; at launch the state may be unknown, which holds nothing. */
const outOfSight = () => AppState.currentState === "background" || AppState.currentState === "inactive";

/** The device changing hands in pass and play: `to` must take it before their cards are shown. */
export interface HandOff {
  to: number;
  onReveal: () => void;
}

export interface OfflineDriver {
  viewerSeat: number;
  /** What the viewer's hand shows: nobody's faces until the player on move holds the device. */
  hand: TableHand;
  handOff: HandOff | null;
  /** The table is given up to whoever takes the device; while it still shows the last move, only the hand is. */
  tableCovered: boolean;
  autoPassed: number;
  /** The table has shown the received card, so a bot winner's choice follows what was seen. */
  onExchangeReady: () => void;
  onDealing: (dealing: boolean) => void;
  onMenuOpen: (open: boolean) => void;
  onRoundLanded: ((landsAt: number) => void) | undefined;
  /** Present once every human is out: the bots play on at the schedule's quicker pace, each once the throw before it has landed. */
  onPlayOutThrow: ((inAir: boolean) => void) | undefined;
  /** Present where the device is shared: the table has shown the move of this `seq` to its end. */
  onShown: ((seq: number) => void) | undefined;
  /** The round's result holds the table; `onContinue` deals the next round once the result has landed, and `clock` runs out into that deal. */
  roundResult: { onContinue: () => void; clock?: CountdownClock } | undefined;
  /** Absent while the player has the offline clock off. */
  turnTimer: { seconds: number; table: "offline"; onExpire: () => void; held: boolean } | undefined;
  /** Whether the seat on move is held: by the menu, its question, the app being away, or the device going from hand to hand. */
  held: boolean;
  exchangeHold: ExchangeHold | undefined;
}

/** What the table has shown, as the flags the screen reports it by. */
export interface GatesSeen {
  inAir: boolean;
  shown: boolean;
  dealing: boolean;
  announcing: boolean;
  received: boolean;
  inHand: boolean;
}

/** Whether each gate is past; a `Record` over `Gate`, so a gate added to the schedule fails to compile until it is answered here. */
const PAST: Record<Gate, (seen: GatesSeen) => boolean> = {
  landing: (seen) => !seen.inAir,
  show: (seen) => seen.shown,
  handoff: (seen) => seen.inHand,
  deal: (seen) => !seen.dealing,
  receive: (seen) => seen.received,
  ceremony: (seen) => !seen.announcing,
  oneWay: (seen) => !seen.announcing,
  // A human's own client holds the opening notice; a bot's slot never carries it.
  opening: () => true,
};

/** Whether the table has observed every gate the schedule names. */
export function gatesPast(gates: readonly Gate[], seen: GatesSeen): boolean {
  return gates.every((gate) => PAST[gate](seen));
}

/** Null-safe, so the screen calls it before its `if (!gameState)`. `asking`: a question the menu put, such as "Quit?", is still open, and holds the seat as the menu does; so does an app the player has left. */
export function useOfflineDriver(asking = false): OfflineDriver {
  const { gameState, passTurn, runBotTurn } = useLocalTable();
  const { exchangeAnnouncing } = useLocalExchange();
  const { match, startNextRound } = useLocalMatch();
  const { offlineClock } = useTableChoices();
  const turnSeconds = offlineTurnSeconds(offlineClock);
  const [autoPassed, setAutoPassed] = useState(0);

  // tests/e2e/helpers/seededTables.ts plays each held seat by hand.
  useEffect(() => {
    if (!e2e.suspendBot) return;
    const globals = globalThis as { murlanPass?: () => void; murlanBotMove?: () => void };
    // Committed before the call returns, as a click's would be: an evaluate is no discrete event, so
    // React's scheduler would run it on a real-time task the spec's virtual clock does not hold.
    globals.murlanPass = () => flushSync(() => passTurn());
    globals.murlanBotMove = () => flushSync(() => runBotTurn());
    return () => {
      delete globals.murlanPass;
      delete globals.murlanBotMove;
    };
  }, [passTurn, runBotTurn]);

  const [menuOpen, setMenuOpen] = useState(false);
  const away = useSyncExternalStore(onAppState, outOfSight, () => false);
  const asked = menuOpen || asking || away;
  const [nextDeal, setNextDeal] = useState<{ landsAt: number; seconds: number } | null>(null);
  const reduceMotion = usePrefersReducedMotion();
  const dealAfter = roundResultDealMs(reduceMotion);
  const roundEnding = gameState?.roundOver === true && !match.over;
  if (!roundEnding && nextDeal !== null) setNextDeal(null);
  const onRoundLanded = useCallback(
    // Never nothing, however late an app that was suspended tells it: a window with no length never ends.
    (landsAt: number) => setNextDeal({ landsAt, seconds: Math.max(1, landsAt + dealAfter - performance.now()) / 1000 }),
    [dealAfter]
  );
  const dealClock = useCountdown({
    seconds: nextDeal?.seconds ?? 0,
    resetKey: `deal|${nextDeal?.landsAt}`,
    running: nextDeal !== null,
    held: asked,
    onExpire: startNextRound,
  });
  const continueRound = useCallback(() => {
    if (nextDeal !== null) startNextRound();
  }, [nextDeal, startNextRound]);

  // Bot turn loop. The key is the move the bot answers, and null whenever no bot is on move or a gate
  // is still up, so an update that records no move cannot restart the "thinking" timer. Each gate
  // lifts on the table's own event, never on a time computed here.
  const [dealing, setDealing] = useState(false);
  /** Whether the table has told of this round's deal at all: it does so in an effect of its own, after the state that deals. */
  const [dealTold, setDealTold] = useState(false);
  const onDealing = useCallback((now: boolean) => {
    setDealing(now);
    if (now) setDealTold(true);
  }, []);
  const [inAir, setInAir] = useState(false);
  const [shown, setShown] = useState(gameState?.lastMove.seq ?? null);
  const exchangeOpen = gameState?.exchangePhase?.kind === "open";
  const [exchangeReady, setExchangeReady] = useState(false);
  if (!exchangeOpen && exchangeReady) setExchangeReady(false);
  const isBot = (seat: number) => gameState?.players[seat]?.type === "bot";
  const slot = gameState && turnSchedule(gameState, "offline", isBot, offlineClock);

  // Pass and play seats several humans at one device. It stays with the player who last revealed
  // their hand, through a bot's turn and through the ceremony of the card they gave back, until the
  // next one takes it; a new round finds it on the table.
  const [holder, setHolder] = useState<{ seat: number; roundEnded: boolean } | null>(null);
  const roundOver = gameState?.roundOver === true;
  if (roundOver && dealTold) setDealTold(false);
  if (roundOver && shown !== null) setShown(null);
  if (holder && holder.roundEnded !== roundOver) setHolder(roundOver ? { ...holder, roundEnded: true } : null);
  const phase = gameState?.exchangePhase;
  const givenBack = exchangeAnnouncing && phase?.kind === "settled" && !isOneWay(phase);
  const shared = gameState !== null && deviceIsShared(gameState, isBot);
  const handOffTo = slot?.gates.includes("handoff") && slot.seat !== holder?.seat && !givenBack ? slot.seat : null;
  // The cards are dealt in everybody's sight, face down; whom the device goes to is asked over a table that rests.
  const dealt = !dealing && (dealTold || reduceMotion || gameState === null || !roundUnplayed(gameState));
  const moveShown = slot?.gates.includes("show") !== true || shown === gameState?.lastMove.seq;
  const viewerSeat = holder?.seat ?? handOffTo ?? gameState?.players.findIndex((p) => p.type === "human") ?? -1;
  const onReveal = () => {
    if (handOffTo !== null) setHolder({ seat: handOffTo, roundEnded: false });
  };

  const gatesObserved = !!slot && gatesPast(slot.gates, { inAir, shown: moveShown, dealing, announcing: exchangeAnnouncing, received: exchangeReady, inHand: slot.seat === holder?.seat });
  const menuHeld = !!slot?.menuHolds && asked;
  const held = menuHeld || handOffTo !== null;
  const botTurnKey = gameState && slot?.bot && gatesObserved && !menuHeld && !e2e.suspendBot ? turnOf(gameState) : null;
  const thinkMs = E2E_FAST ? 0 : (slot?.thinkMs ?? 0);
  const think = useRef({ key: null as string | null, spent: 0 });

  useEffect(() => {
    if (botTurnKey === null) return;
    if (think.current.key !== botTurnKey) think.current = { key: botTurnKey, spent: 0 };
    const thought = think.current;
    const started = Date.now();
    // Even at zero: the table raises the deal's flag in an effect of its own, and this commit still reads it down.
    let fired = false;
    const t = setTimeout(() => {
      fired = true;
      thought.spent = 0;
      runBotTurn();
    }, thinkLeft(thinkMs, thought.spent));
    return () => {
      clearTimeout(t);
      if (!fired) thought.spent += Date.now() - started;
    };
  }, [botTurnKey, thinkMs, runBotTurn]);

  // Offline there is no server to announce the deadline expiring, so the
  // turn would simply vanish. The pass sound and the warn haptic are the
  // table's; what is added here is the count, which the table floats in
  // place of its own pass.
  // The turn the clock was kept for: if it has moved on by the time the clock fires, nobody is passed.
  const clockTurn = gameState?.lastMove;
  const onExpire = useCallback(() => {
    if (clockTurn === undefined || !passTurn(clockTurn)) return;
    setAutoPassed((n) => n + 1);
  }, [clockTurn, passTurn]);

  const onExchangeReady = useCallback(() => setExchangeReady(true), []);

  return {
    viewerSeat,
    hand: handOffTo !== null ? "covered" : shared && holder === null ? "backs" : "faces",
    // A menu opened over the last move keeps the table until it is closed.
    handOff: handOffTo !== null && dealt && moveShown && !menuOpen ? { to: handOffTo, onReveal } : null,
    tableCovered: handOffTo !== null && moveShown,
    autoPassed,
    onExchangeReady,
    onDealing,
    onMenuOpen: setMenuOpen,
    onRoundLanded: roundEnding ? onRoundLanded : undefined,
    onPlayOutThrow: gameState && playingOut(gameState, "offline", isBot) ? setInAir : undefined,
    onShown: shared ? setShown : undefined,
    roundResult: roundEnding ? { onContinue: continueRound, clock: nextDeal ? dealClock : undefined } : undefined,
    // Nothing else is keeping this clock, so it can be stopped while an announcement holds the table.
    turnTimer: turnSeconds === null ? undefined : { seconds: turnSeconds, table: "offline", onExpire, held },
    held,
    exchangeHold: EXCHANGE_HOLD,
  };
}
