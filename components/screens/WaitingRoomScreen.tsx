import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Share, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import type { HomeMode } from "@/components/homeMenuModel";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { Sunk, Track } from "@/components/parts/Track";
import { RoomSeatList } from "@/components/RoomSeatList";
import { CodeKeys } from "@/components/rooms/CodeTiles";
import { InviteSheet } from "@/components/rooms/InviteSheet";
import { waitingLayout } from "@/components/rooms/placesLayout";
import { useLinkWords } from "@/components/rooms/useLinkWords";
import { RoomLine, RoomWords } from "@/components/rooms/RoomLine";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { Leaves, Taken } from "@/components/rooms/leaving";
import { RoomStage, type StageAction } from "@/components/rooms/RoomStage";
import { SwitchVisual } from "@/components/SwitchVisual";
import { useAuth } from "@/context/AuthContext";
import { useNotification } from "@/context/NotificationContext";
import { useOnlineConnection, useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { guardsRoomBack } from "@/context/onlineRouting";
import { useSeatBackGuard } from "@/context/useSeatBackGuard";
import { A11yStatus, a11yGroup, a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useBrowserBackGuard } from "@/lib/browserBack";
import { joinUrl } from "@/lib/deepLink";
import { uiFeedback } from "@/lib/device/feedback";
import { useOrientedWindow } from "@/lib/device/orientation";
import { botBlurbKey, botIntro, DEFAULT_BOT_PERSONALITY, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { isContestedTable } from "@/lib/game/contestedTable";
import { DEFAULT_MATCH_LENGTH, modeFits, type MatchLength } from "@/lib/game/gameEngine";
import { goHome } from "@/lib/goHome";
import { useTranslation } from "@/lib/i18n";
import { MATCH_LENGTH_START, matchLengthOptions } from "@/lib/matchLengthLabel";
import { modeLabel } from "@/lib/modeLabel";
import { getApiUrl } from "@/lib/query-client";
import { useInFront } from "@/lib/useInFront";
import { Enamel, Font, Highlight, IconSize, Motion, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { absoluteBox } from "@/components/boxStyle";

/** Long enough to read as a confirmation rather than as a flicker. */
const COPIED_FOR_MS = 1500;

/**
 * How long the host waits before bots are offered at all. Not a `Motion` step
 * and not a `Reading` one: this is how much patience a lobby is given, and the
 * offer arriving late is what keeps a bot from ever looking like the default.
 */
export const BOTS_OFFERED_AFTER_MS = 10_000;

/** Who takes the places still empty at a table of the host's own. */
const FILLS = [
  { value: "friends", label: "room.fill.friends" },
  { value: "anyone", label: "room.fill.anyone" },
  { value: "bots", label: "room.fill.bots" },
] as const;
type Fill = (typeof FILLS)[number]["value"];

/** One second, as the countdown's step and as its ms-to-seconds divisor. */
const COUNTDOWN_TICK_MS = 1_000;

function secondsToBotsFrom(startedAt: number): number {
  return Math.max(0, Math.ceil((BOTS_OFFERED_AFTER_MS - (Date.now() - startedAt)) / COUNTDOWN_TICK_MS));
}

/**
 * How long until bots are offered, mounted only while the host waits so its tick re-renders this line and not
 * the room. It counts from the room's own `startedAt`, never from its mount or its ticks: the
 * table can fill and empty again, and a backgrounded tab throttles the interval.
 */
function BotsComingHint({ startedAt, onDue, k }: { startedAt: number; onDue: () => void; k: number }) {
  const { t } = useTranslation();
  const [secondsToBots, setSecondsToBots] = useState(() => secondsToBotsFrom(startedAt));
  useEffect(() => {
    const step = () => {
      const left = secondsToBotsFrom(startedAt);
      setSecondsToBots(left);
      if (left === 0) onDue();
      return left;
    };
    if (step() === 0) return;
    const timer = setInterval(() => {
      if (step() === 0) clearInterval(timer);
    }, COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, [startedAt, onDue]);
  return <RoomWords k={k}>{t("room.botsComingIn", { seconds: secondsToBots }).replace(/ (?=\d)/, "\u00a0")}</RoomWords>;
}

/** The code on its keys in a sunk board, which is pressed to copy it. */
function CodeKey({ code, copied, k, box, onPress }: { code: string; copied: boolean; k: number; box: { w: number; h: number }; onPress: () => void }) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const side = IconSize.m + 2 * COPY_PAD * k;
  return (
    <>
      <View style={[styles.code, { width: box.w, height: box.h }]}>
        <Sunk corner={CODE_CORNER * k} />
        <View testID="room-code" style={{ width: box.w - side }} {...a11yGroup(`${t("room.codeLabel")}: ${[...code].join(" ")}`)}>
          <CodeKeys code={code} box={{ w: box.w - side, h: box.h }} k={k} />
        </View>
        <View style={styles.copy} {...a11yHidden()}>
          <Ionicons name="copy-outline" size={IconSize.m} color={Enamel.track.ink} {...a11yHidden()} />
        </View>
        {copied && (
          <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.tap)} exiting={reduceMotion ? undefined : FadeOut.duration(Motion.duration.shift)} style={[StyleSheet.absoluteFill, styles.copied]} {...a11yHidden()}>
            <Sunk corner={CODE_CORNER * k} />
            <SlabText size={WORDS * Math.max(1, k)}>{t("common.copied")}</SlabText>
          </Animated.View>
        )}
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t("common.copy")} style={({ pressed }) => [styles.copyKey, { borderRadius: CODE_CORNER * k }, pressed && styles.pressed]} />
      </View>
      <A11yStatus label={copied ? t("common.copied") : ""} />
    </>
  );
}

export function WaitingRoomScreen() {
  const { t, tn } = useTranslation();
  const { user } = useAuth();
  const { room, hasGame, isSpectator, leaveRoom, startGame, setRoomVisibility } = useOnlineRoom();
  const { connected, rejoinFailed, clearError } = useOnlineConnection();
  const link = useLinkWords();
  const error = useServerError("room");
  const { notifyError } = useNotification();

  const [botsOn, setBotsOn] = useState(false);
  const [filling, setFilling] = useState<Fill>("friends");
  const [botsOffered, setBotsOffered] = useState(false);
  const showBots = useCallback(() => setBotsOffered(true), []);
  const [botsClockStartedAt] = useState(() => Date.now());
  const [botPersonality, setBotPersonality] = useState<BotPersonalityId>(DEFAULT_BOT_PERSONALITY);
  const [matchLength, setMatchLength] = useState<MatchLength>(DEFAULT_MATCH_LENGTH);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const [inviting, setInviting] = useState(false);
  const layout = tallRoom(waitingLayout(useOrientedWindow(), useSafeAreaInsets()), useTextRoom());
  // Read `finished` between the rounds of a running match too, so only a waiting room is a lobby.
  const underway = room !== null && room.status !== "waiting";
  // What this host set stays as it is while the server deals, and leaves with the rest of the room.
  const [begun, setBegun] = useState(false);
  const setting = !underway || begun;

  useEffect(() => {
    if (error) {
      notifyError(error.text);
      clearError(error.seq);
    }
  }, [error, clearError, notifyError]);

  // Nobody has sat down yet, and one press searches again: there is nothing to lose by going.
  const aloneSearching = room !== null && !underway && room.players.length === 1 && (room.autoStart === true || room.visibility === "public");
  const handleLeave = useCallback(() => {
    if (aloneSearching) return void leaveRoom();
    setConfirming({
      title: t(underway ? "onlineGame.quitConfirmTitle" : "room.leaveConfirmTitle"),
      body: t(underway ? "onlineGame.quitConfirmNoPoints" : "room.leaveConfirmBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t(underway ? "onlineGame.quitConfirmConfirm" : "room.leaveConfirmConfirm"),
      destructive: true,
      onConfirm: () => {
        leaveRoom();
      },
    });
  }, [t, leaveRoom, underway, aloneSearching]);

  const inFront = useInFront();
  const guardsBack = guardsRoomBack({ roomId: room?.roomId ?? null, hasGame, isSpectator, rejoinFailed });
  useSeatBackGuard(guardsBack, handleLeave);
  // Dealt, the room may stand a moment longer for its table, and home alone leads back to a seat. The browser's back only: the router has to get past.
  useBrowserBackGuard(hasGame && inFront, goHome);

  if (!room) return null;

  const isHost = room.hostUserId === user?.id;
  const dealsItself = room.autoStart === true;
  const searching = !dealsItself && room.visibility === "public";
  // A room open to strangers says so, whatever was pressed since and has not reached the server.
  const fill: Fill = searching ? "anyone" : filling;
  const fillWithBots = dealsItself ? botsOn : fill === "bots";
  const maxSeats = room.maxPlayers;
  const hasEmptySeats = room.players.length < maxSeats;
  const showInvitePanel = room.status === "waiting" && hasEmptySeats && !!user;
  // Bots fill every empty seat, so a single host is enough to start —
  // otherwise at least 2 seated humans are required.
  const notEnoughPlayers = !fillWithBots && room.players.filter((p) => !p.away).length < 2;
  const seatsAtStart = fillWithBots ? maxSeats : room.players.length;
  const unrecorded = fillWithBots && !isContestedTable(room.players.length, maxSeats - room.players.length);
  const teamsNeedFour = !modeFits(room.gameMode, seatsAtStart);
  const canStart =
    isHost && connected && !notEnoughPlayers && !teamsNeedFour && room.status === "waiting";
  const hostIsWaiting = isHost && setting && hasEmptySeats;
  // At a table of strangers bots are offered, never assumed: only once the host has been kept waiting.
  const showBotFillControls = hostIsWaiting && dealsItself && botsOffered;
  const choosesFill = hostIsWaiting && !dealsItself;
  const modeName = modeLabel(room.gameMode, t);
  // A table the matchmaker made belongs to online play; one a player opened, to friends.
  const mode: HomeMode = dealsItself ? "online" : "friends";
  // At a table of strangers for each other, only a friend beside you takes the ranking away.
  const withFriend = dealsItself && !hasEmptySeats && room.gameMode !== "teams";
  // The server judges the people seated; only this host's choice of bots has not reached it yet.
  const formatText = !room.rankedFor
    ? modeName
    : seatsAtStart === room.players.length && room.rankedFor.includes(user?.id ?? "")
      ? t("room.rankedFormat", { mode: modeName })
      : withFriend
        ? t("room.unrankedFriend")
        : t("room.unrankedFormat", { mode: modeName });

  // The button's face is the only feedback there is, and the haptic below is silent on web. Its
  // accessible name does not follow: renaming a live control to a past-tense status makes it
  // unreachable by name for as long as it says it. The confirmation reaches a screen reader as a
  // live region instead.
  const showShareError = (key: "room.shareFailed" | "room.copyFailed") =>
    notifyError(t(key));

  function inviteMessage() {
    return t("room.shareMessage", { code: room!.code, link: joinUrl(getApiUrl(), room!.code) ?? "" });
  }

  async function copyToClipboard(text: string) {
    try {
      await Clipboard.setStringAsync(text);
    } catch {
      showShareError("room.copyFailed");
      return null;
    }
    uiFeedback("success");
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return "copied" as const;
  }

  function handleCopyCode() {
    return copyToClipboard(room!.code);
  }

  async function handleShare() {
    if (Platform.OS === "web" && typeof globalThis.navigator?.share !== "function") {
      return copyToClipboard(inviteMessage());
    }
    // Outside the `try`: the React Compiler cannot lower a value block within one.
    let answer;
    try {
      answer = await Share.share({ message: inviteMessage() });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") showShareError("room.shareFailed");
      return null;
    }
    // Only iOS says a sheet was dismissed.
    return answer.action === Share.dismissedAction ? null : ("shared" as const);
  }

  function handleSearch() {
    if (!connected) return;
    setFilling("anyone");
    setRoomVisibility(searching ? "private" : "public");
  }

  function handleFill(next: Fill) {
    setFilling(next);
    if (searching && connected && next !== "anyone") setRoomVisibility("private");
  }

  function handleStart() {
    if (!canStart) return;
    setBegun(true);
    startGame({ fillWithBots, botPersonality, matchLength });
  }

  const waitingFor = underway
    ? t("room.toTheTable")
    : dealsItself
      ? t(hasEmptySeats ? "room.lookingForPlayers" : "room.tableFull")
      : isHost
        ? null
        : t("room.waitingForHost");

  // Until bots are offered a host with nobody to start with has nothing to press: the row says what is waited for, once.
  const short = notEnoughPlayers || teamsNeedFour;
  const counting = hostIsWaiting && dealsItself && !botsOffered && short;
  const missing = teamsNeedFour ? t("room.needsFour") : t("room.waitingForPlayers");
  const starts = isHost && setting && !counting && (canStart || !dealsItself);
  const action: StageAction | null = choosesFill && fill === "friends"
    ? { text: t("room.inviteFriendsTitle"), hint: link.words ?? undefined, feedback: "medium", onPress: () => setInviting(true) }
    : choosesFill && fill === "anyone"
    ? { text: t(searching ? "room.stopSearching" : "room.findPlayers"), hint: link.words ?? undefined, feedback: "medium", disabled: !connected, onPress: handleSearch }
    : starts
    ? {
        text: short ? missing : t(dealsItself ? "room.startNow" : MATCH_LENGTH_START[matchLength]),
        hint: teamsNeedFour ? t("room.teamsNeedFour") : notEnoughPlayers ? t("room.startNeedsPlayers") : (link.words ?? undefined),
        feedback: "medium",
        disabled: !canStart && !begun,
        onPress: handleStart,
      }
    : null;
  // Nothing to press under the places, so what is waited for stands there, large.
  const alone = !action && !!waitingFor && !hostIsWaiting;
  // One sentence, whatever there is to say: what is in the way, what comes with a choice, what is waited for, and else what is played for.
  const said = link.words ? "link" : unrecorded ? "unrecorded" : choosesFill ? "fill" : fillWithBots && hasEmptySeats ? "bots" : dealsItself && waitingFor && !alone && !counting ? "waiting" : "format";
  const { k, format, code, share, bots } = layout;
  const strip = { ...layout.line, y: layout.action.y, h: layout.action.h };
  // Until somebody or a bot sits down there is no other way on.
  const botsNext = dealsItself && !fillWithBots && !canStart;
  const narrow = bots.w < NARROW;
  const company = room.players.filter((p) => p.userId !== user?.id);
  const open = maxSeats - room.players.length;
  const fillText = [
    fill === "anyone" && !searching && company.length > 0 && (company.length === 1 ? t("room.oneStays", { username: company[0].username }) : t("room.allStay")),
    fill === "friends" ? t("room.fillFriends") : fill === "bots" ? tn("room.fillBots", open) : tn(searching ? "room.fillSearching" : "room.fillAnyone", open),
    room.rankedFor && t("room.notRanked"),
  ].filter(Boolean).join(" · ");
  const botsSize = narrow ? WORDS_FLOOR : WORDS * Math.max(1, k);
  const botsGap = (narrow ? BOTS_GAP.over : BOTS_GAP.beside) * k;

  return (
    <RoomScreen mode={mode}>
      <RoomStage mode={mode} layout={layout} title={t(dealsItself ? "quickmatch.title" : "onlineLobby.title")} backLabel={t("room.leaveA11yLabel")} action={action} onBack={handleLeave}>
        <View testID="room-body" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <RoomSeatList
            maxSeats={maxSeats}
            gameMode={room.gameMode}
            players={room.players}
            hostUserId={room.hostUserId}
            myUserId={user?.id}
            seatHolds={room.seatHolds}
            bots={isHost && hasEmptySeats && fillWithBots ? { personality: botPersonality, onChange: setBotPersonality } : null}
            onInvite={showInvitePanel && !(choosesFill && fill !== "friends") ? () => setInviting(true) : undefined}
            taker={choosesFill && fill === "anyone" ? t("room.fill.anyone") : undefined}
            seeking={(dealsItself || searching) && hasEmptySeats && !underway}
            linked={!dealsItself}
          />
          <Leaves>
          {isHost && setting && !dealsItself ? (
            <View style={absoluteBox(format)}>
              <Track
                byLabel
                options={matchLengthOptions(maxSeats, t)}
                value={matchLength}
                onChange={setMatchLength}
                width={format.w}
                height={format.h}
                k={k}
                a11yLabel={t("lobby.formatLabel")}
              />
            </View>
          ) : null}
          {alone && waitingFor ? (
            <RoomLine box={strip}>
              <RoomWords k={k} large testID="room-waiting-for">{waitingFor}</RoomWords>
            </RoomLine>
          ) : null}
          <RoomLine box={layout.line}>
            {link.words ? (
              <RoomWords k={layout.lineK} role="alert">{link.words}</RoomWords>
            ) : said === "unrecorded" ? (
              <RoomWords k={layout.lineK} testID="bots-unrecorded-note" role="alert">{t("room.botsUnrecordedNote")}</RoomWords>
            ) : said === "fill" ? (
              <RoomWords k={layout.lineK} testID="room-fill">{fillText}</RoomWords>
            ) : said === "bots" ? (
              <RoomWords k={layout.lineK}>{botIntro(botPersonality, t(botBlurbKey(botPersonality)))}</RoomWords>
            ) : said === "waiting" && waitingFor ? (
              <RoomWords k={layout.lineK} testID="room-waiting-for">{waitingFor}</RoomWords>
            ) : (
              <RoomWords k={layout.lineK}>{formatText}</RoomWords>
            )}
          </RoomLine>
          {dealsItself ? (
            // Nobody asked for a room here, so its code is not shown: what is played for stands in its place.
            said !== "format" && (
              <View style={[styles.kind, { ...absoluteBox({ ...code, w: share.x + share.w - code.x }) }]}>
                <RoomWords k={layout.lineK}>{formatText}</RoomWords>
              </View>
            )
          ) : (
            <>
              <SlabKey k={k} label={t("room.share")} onPress={handleShare} style={absoluteBox(share)}>
                <Ionicons name="share-outline" size={IconSize.l} color={Enamel.slab.ink} {...a11yHidden()} />
              </SlabKey>
            </>
          )}
          {choosesFill ? (
            <View style={absoluteBox(bots)}>
              <Track
                byLabel
                options={FILLS.map(({ value, label }) => ({ value, label: t(label) }))}
                value={fill}
                onChange={handleFill}
                width={bots.w}
                height={bots.h}
                k={k}
                a11yLabel={t("room.fillLabel")}
              />
            </View>
          ) : showBotFillControls ? (
            <SlabKey
              k={k}
              role="switch"
              checked={fillWithBots}
              label={t("room.fillWithBotsA11yLabel")}
              hint={t("room.fillWithBotsA11yHint")}
              feedback="selection"
              gold={botsNext}
              onPress={() => setBotsOn(!botsOn)}
              style={absoluteBox(bots)}
            >
              <View style={[styles.botsWords, narrow && styles.botsOver, { gap: botsGap }]}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.botsText, { fontSize: botsSize, color: Enamel[botsNext ? "gold" : "slab"].ink }]} {...a11yHidden()}>
                  {t("room.fillWithBotsLabel")}
                </Text>
                <SwitchVisual on={fillWithBots} scale={narrow ? SWITCH_SMALL : SWITCH * Math.max(1, k)} />
              </View>
            </SlabKey>
          ) : hostIsWaiting && dealsItself ? (
            <RoomLine box={counting ? strip : bots}>
              <View style={styles.status}>
                {counting && <RoomWords k={k} testID="room-waiting-for">{waitingFor || missing}</RoomWords>}
                <BotsComingHint startedAt={botsClockStartedAt} onDue={showBots} k={k} />
              </View>
            </RoomLine>
          ) : null}
          </Leaves>
          {!dealsItself && (
            <Taken name="code" at={code}>
              <CodeKey code={room.code} copied={copied} k={k} box={code} onPress={handleCopyCode} />
            </Taken>
          )}
        </View>
      </RoomStage>
      <InviteSheet
        open={inviting && showInvitePanel}
        onClose={() => setInviting(false)}
        roomCode={room.code}
        playerUserIds={room.players.map((p) => p.userId)}
        onShareLink={handleShare}
      />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </RoomScreen>
  );
}

const WORDS = 15;
const WORDS_FLOOR = 12.5;
const COPY_PAD = 6;
const CODE_CORNER = 13;
const BOTS_GAP = { over: 3, beside: 10 };
const SWITCH = 0.72;
const SWITCH_SMALL = 0.62;
/** A key this wide has its words over its switch rather than beside it. */
const NARROW = 172;

const styles = StyleSheet.create({
  status: { alignItems: "center" },
  kind: { alignItems: "flex-end", justifyContent: "center" },
  code: { flexDirection: "row", alignItems: "center" },
  copy: { flex: 1, alignItems: "center" },
  copyKey: { ...StyleSheet.absoluteFill, minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  pressed: { backgroundColor: Highlight.soft },
  copied: { alignItems: "center", justifyContent: "center" },
  botsWords: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  botsOver: { flexDirection: "column" },
  botsText: { flexShrink: 1, fontFamily: Font.title },
});
