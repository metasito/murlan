import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Share,
  FlatList,
  Platform,
} from "react-native";
import { SectionLabel } from "@/components/SectionLabel";
import { guardsRoomBack } from "@/context/onlineRouting";
import { useBackGuard } from "@/lib/useBackGuard";
import { ConnectionStatus } from "@/components/ConnectionStatus";
import { useIsLandscape, useOrientedWindow } from "@/lib/device/orientation";
import Animated, { FadeIn } from "react-native-reanimated";
import { uiFeedback } from "@/lib/device/feedback";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Avatar } from "@/components/Avatar";
import { MatchLengthPicker, ModeIcon } from "@/components/lobbyPickers";
import { modeLabel } from "@/lib/modeLabel";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { queryKey, useApi } from "@/lib/queries";
import {
  useOnlineConnection,
  useOnlineRoom,
  useServerError,
} from "@/context/onlineGameHooks";
import { useNotification } from "@/context/NotificationContext";
import { useAuth } from "@/context/AuthContext";
import { useInvites, usePresence } from "@/context/SocketContext";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, Font, IconSize, Spacing, Radius, FontSize, Gradient, Highlight, Motion, TOUCH_TARGET_MIN, TopEdgeLight, Tracking, Type } from '@/lib/theme';
import { MenuCard } from "@/components/MenuCard";
import { ListDivider } from "@/components/HistoryRow";
import { DEFAULT_MATCH_LENGTH, modeFits } from "@/lib/game/gameEngine";
import type { MatchLength } from "@/lib/game/gameEngine";
import { isContestedTable } from "@/lib/game/contestedTable";
import { DEFAULT_BOT_PERSONALITY, botBlurbKey } from "@/lib/game/botPersonalities";
import type { BotPersonalityId } from "@/lib/game/botPersonalities";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { MENU_WIDE_MAX_W, MenuLayout } from "@/components/MenuLayout";
import { BackdropFade } from "@/components/BackdropFade";
import { useMoreBelow } from "@/components/useMoreBelow";
import { MenuButton } from "@/components/MenuButton";
import { Toggle } from "@/components/Toggle";
import { RoomKindNote } from "@/components/RoomKindNote";
import { RoomSeatList } from "@/components/RoomSeatList";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { useTranslation } from "@/lib/i18n";
import { A11yStatus, a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { FriendInfo } from "@/shared/http";
import { LoadingBlock, ErrorBlock } from "@/components/StateBlock";
import { getApiUrl } from "@/lib/query-client";
import { joinUrl } from "@/lib/deepLink";

/** Long enough to read as a confirmation rather than as a flicker. */
const COPIED_FOR_MS = 1200;

/**
 * How long the host waits before bots are offered at all. Not a `Motion` step
 * and not a `Reading` one: this is how much patience a lobby is given, and the
 * offer arriving late is what keeps a bot from ever looking like the default.
 */
export const BOTS_OFFERED_AFTER_MS = 30_000;

const LANDSCAPE_LEFT_W = 240;
const SCROLL_FADE_H = Spacing.lg;
const LANDSCAPE_LEFT_ROOMY_W = 320;

/** One second, as the countdown's step and as its ms-to-seconds divisor. */
const COUNTDOWN_TICK_MS = 1_000;

function secondsToBotsFrom(startedAt: number): number {
  return Math.max(0, Math.ceil((BOTS_OFFERED_AFTER_MS - (Date.now() - startedAt)) / COUNTDOWN_TICK_MS));
}

/**
 * The countdown line, mounted only while the host waits so its tick re-renders this line and not
 * the room. It counts from the room's own `startedAt`, never from its mount or its ticks: the
 * table can fill and empty again, and a backgrounded tab throttles the interval.
 */
function BotsComingHint({ startedAt, onDue }: { startedAt: number; onDue: () => void }) {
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
  return <Text style={styles.botsComingHint}>{t("room.botsComingIn", { seconds: secondsToBots })}</Text>;
}

function BotFillControls({
  fillWithBots,
  onToggleFillWithBots,
  botPersonality,
  onChangeBotPersonality,
  unrecorded,
}: {
  unrecorded: boolean;
  fillWithBots: boolean;
  onToggleFillWithBots: (value: boolean) => void;
  botPersonality: BotPersonalityId;
  onChangeBotPersonality: (id: BotPersonalityId) => void;
}) {
  const { t } = useTranslation();

  return (
    <MenuCard padding="sm" style={styles.panel}>
      <View style={botFillStyles.section}>
        <View style={botFillStyles.row}>
          <View style={botFillStyles.rowText}>
            <Text style={botFillStyles.label}>{t("room.fillWithBotsLabel")}</Text>
            <Text style={botFillStyles.sublabel}>{t("room.fillWithBotsSubtitle")}</Text>
          </View>
          <Toggle
            value={fillWithBots}
            onValueChange={(value) => {
              onToggleFillWithBots(value);
              uiFeedback("selection");
            }}
            a11yLabel={t("room.fillWithBotsA11yLabel")}
            a11yHint={t("room.fillWithBotsA11yHint")}
          />
        </View>

        {fillWithBots && (
          <>
            <DifficultyLadder
              personality={botPersonality}
              onChange={onChangeBotPersonality}
              a11yName={t("room.fillWithBotsLabel")}
            />
            <Text style={botFillStyles.sublabel}>{t(botBlurbKey(botPersonality))}</Text>
            {unrecorded && (
              <Text style={botFillStyles.note} testID="bots-unrecorded-note" accessibilityRole="alert">
                {t("room.botsUnrecordedNote")}
              </Text>
            )}
          </>
        )}
      </View>
    </MenuCard>
  );
}

function MatchmakingToggle({
  open,
  onChange,
  disabled,
}: {
  open: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();

  return (
    <MenuCard padding="sm" style={styles.panel}>
      <View style={botFillStyles.row}>
        <View style={botFillStyles.rowText}>
          <Text style={botFillStyles.label}>{t("room.fillWithMatchmakingLabel")}</Text>
          <Text style={botFillStyles.sublabel}>{t("room.fillWithMatchmakingSubtitle")}</Text>
        </View>
        <Toggle
          value={open}
          onValueChange={(value) => {
            onChange(value);
            uiFeedback("selection");
          }}
          a11yLabel={t("room.fillWithMatchmakingA11yLabel")}
          a11yHint={t("room.fillWithMatchmakingA11yHint")}
          disabled={disabled}
        />
      </View>
    </MenuCard>
  );
}

/** Host-only: how long the match runs. */
function MatchLengthControls({
  value,
  onChange,
  seats,
  inRail,
}: {
  value: MatchLength;
  onChange: (length: MatchLength) => void;
  seats: number;
  inRail: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={formatStyles.section}>
      <SectionLabel>{t("room.formatLabel")}</SectionLabel>
      <MatchLengthPicker value={value} onChange={onChange} seats={seats} twoColumns={!inRail} oneColumn={inRail} />
    </View>
  );
}

const formatStyles = StyleSheet.create({
  section: { gap: Spacing.sm },
});


function InviteFriendsPanel({
  roomCode,
  playerUserIds,
  isLandscape,
}: {
  roomCode: string;
  playerUserIds: string[];
  isLandscape: boolean;
}) {
  const { t } = useTranslation();
  const { onlineIds, refresh } = usePresence();
  const { send } = useInvites();
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [sendingIds, setSendingIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    refresh();
  }, [refresh]);

  const { data: friendsData, isLoading, isError, refetch } = useApi(queryKey("friends"));

  const friends = friendsData ?? [];
  const onlineFriendsNotInRoom = friends.filter(
    (f) => onlineIds.has(f.id) && !playerUserIds.includes(f.id)
  );

  const forget = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) =>
    set((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

  function handleInvite(friend: FriendInfo) {
    setSendingIds((prev) => new Set(prev).add(friend.id));
    void send(friend.id, roomCode).then((sent) => {
      forget(setSendingIds, friend.id);
      if (!sent) return;
      setSentIds((prev) => new Set(prev).add(friend.id));
      setTimeout(() => forget(setSentIds, friend.id), 2000);
    });
  }

  // The list does not scroll, so its height is exactly the rows it shows: landscape keeps
  // the row at the touch floor by showing one fewer, never by making the row shorter.
  const ROW_H = TOUCH_TARGET_MIN;
  const maxVisible = isLandscape ? 2 : 3;
  const listMaxHeight = ROW_H * maxVisible + 12;

  return (
    <View style={{ flex: 1, minHeight: isLandscape ? 80 : 110 }}>
      <SectionLabel style={{ marginBottom: isLandscape ? Spacing.xs : Spacing.slim }}>
        {t("room.inviteFriendsTitle")}
      </SectionLabel>
      {!isLoading && isError && (
        <ErrorBlock
          stale={friendsData !== undefined}
          title={t("friends.loadErrorTitle")}
          retry={{ label: t("common.retry"), a11yLabel: t("friends.loadRetryA11yLabel"), onPress: () => refetch() }}
        />
      )}
      {isLoading ? (
        <LoadingBlock label={t("common.loading")} />
      ) : isError && friendsData === undefined ? null : onlineFriendsNotInRoom.length === 0 ? (
        <View style={inviteStyles.emptyContainer}>
          <Ionicons name="people-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
          <Text style={inviteStyles.emptyText}>{t("room.noFriendsOnline")}</Text>
        </View>
      ) : (
        <FlatList
          data={onlineFriendsNotInRoom.slice(0, maxVisible)}
          keyExtractor={(f) => f.id}
          // The data is already capped at maxVisible and the list is tall
          // enough for it; scrolling here would only nest inside the portrait
          // ScrollView.
          scrollEnabled={false}
          style={[inviteStyles.list, { maxHeight: listMaxHeight }]}
          ItemSeparatorComponent={ListDivider}
          showsVerticalScrollIndicator={true}
          renderItem={({ item: friend }) => {
            const sent = sentIds.has(friend.id);
            return (
              <Pressable
                onPress={() => handleInvite(friend)}
                disabled={sent || sendingIds.has(friend.id)}
                style={({ pressed }) => [
                  inviteStyles.row,
                  { height: ROW_H },
                  pressed && { opacity: 0.8 },
                ]}
                accessibilityLabel={sent ? t("room.inviteSentA11yLabel", { username: friend.username }) : t("room.inviteA11yLabel", { username: friend.username })}
                {...a11yState({ role: "button", disabled: sent || sendingIds.has(friend.id) })}
              >
                <Avatar name={friend.username} size={isLandscape ? "sm" : "md"} online />
                <Text style={inviteStyles.friendName} numberOfLines={1} {...a11yHidden()}>
                  {friend.username}
                </Text>
                {sent ? (
                  <Ionicons name="checkmark-circle-outline" size={IconSize.m} color={Colors.success} {...a11yHidden()} />
                ) : (
                  <View style={inviteStyles.inviteBtn} {...a11yHidden()}>
                    <Text style={inviteStyles.inviteBtnText}>{t("room.invite")}</Text>
                  </View>
                )}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <Text style={inviteStyles.emptyText}>{t("room.noFriendsOnline")}</Text>
          }
        />
      )}
    </View>
  );
}

export default function RoomScreen() {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const entering = reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel);
  const { user } = useAuth();
  const { room, hasGame, isSpectator, leaveRoom, startGame, setRoomVisibility } = useOnlineRoom();
  const { connected, rejoinFailed, clearError } = useOnlineConnection();
  const error = useServerError("room");
  const { notifyError } = useNotification();

  const [fillWithBots, setFillWithBots] = useState(false);
  const [botsOffered, setBotsOffered] = useState(false);
  const showBots = useCallback(() => setBotsOffered(true), []);
  const [botsClockStartedAt] = useState(() => Date.now());
  const [botPersonality, setBotPersonality] = useState<BotPersonalityId>(DEFAULT_BOT_PERSONALITY);
  const [matchLength, setMatchLength] = useState<MatchLength>(DEFAULT_MATCH_LENGTH);
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const isLandscape = useIsLandscape();
  const roomy = useOrientedWindow().width > MENU_WIDE_MAX_W;
  const { hasMore, scroller } = useMoreBelow(SCROLL_FADE_H);
  // Read `finished` between the rounds of a running match too, so only a waiting room is a lobby.
  const underway = room !== null && room.status !== "waiting";

  useEffect(() => {
    if (error) {
      notifyError(error.text);
      clearError(error.seq);
    }
  }, [error, clearError, notifyError]);

  const handleLeave = useCallback(() => {
    setConfirming({
      title: t(underway ? "onlineGame.quitConfirmTitle" : "room.leaveConfirmTitle"),
      body: t(underway ? "onlineGame.quitConfirmBody" : "room.leaveConfirmBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t(underway ? "onlineGame.quitConfirmConfirm" : "room.leaveConfirmConfirm"),
      destructive: true,
      onConfirm: () => {
        leaveRoom();
      },
    });
  }, [t, leaveRoom, underway]);

  const guardsBack = guardsRoomBack({ roomId: room?.roomId ?? null, hasGame, isSpectator, rejoinFailed });
  useBackGuard(guardsBack, handleLeave);

  if (!room) return null;

  const isHost = room.hostUserId === user?.id;
  const maxSeats = room.maxPlayers;
  const hasEmptySeats = room.players.length < maxSeats;
  const showInvitePanel = room.status === "waiting" && hasEmptySeats && !!user;
  // Bots fill every empty seat, so a single host is enough to start —
  // otherwise at least 2 seated humans are required.
  const notEnoughPlayers = !fillWithBots && room.players.length < 2;
  const seatsAtStart = fillWithBots ? maxSeats : room.players.length;
  const unrecorded = fillWithBots && !isContestedTable(room.players.length, maxSeats - room.players.length);
  const teamsNeedFour = !modeFits(room.gameMode, seatsAtStart);
  const canStart =
    isHost && connected && !notEnoughPlayers && !teamsNeedFour && room.status === "waiting";
  // Offered, never assumed: the card is not on screen until the host has
  // actually been kept waiting, so a bot can only ever be something they
  // reached for.
  const hostIsWaiting = isHost && room.status === "waiting" && hasEmptySeats;
  const showBotFillControls = hostIsWaiting && botsOffered;
  const dealsItself = room.autoStart === true;
  const showMatchmakingToggle = hostIsWaiting && !dealsItself;

  // The button's face is the only feedback there is: nothing else on the
  // screen changes when the code reaches the clipboard, and the haptic below
  // is silent on web. Its accessible name deliberately does not follow —
  // renaming a live control to a past-tense status makes it unreachable by
  // name for as long as it says it, and no screen reader re-announces a name
  // that changes under a control it has already activated. The confirmation
  // reaches them as a live region instead.
  const copyFace = t(copied ? "common.copied" : "common.copy");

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
      return;
    }
    uiFeedback("success");
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FOR_MS);
  }

  function handleCopyCode() {
    return copyToClipboard(room!.code);
  }

  async function handleShare() {
    if (Platform.OS === "web" && typeof globalThis.navigator?.share !== "function") {
      return copyToClipboard(inviteMessage());
    }
    try {
      await Share.share({ message: inviteMessage() });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") showShareError("room.shareFailed");
    }
  }

  function handleStart() {
    if (!canStart) return;
    uiFeedback("medium");
    startGame({ fillWithBots, botPersonality, matchLength });
  }

  const playerUserIds = room.players.map((p) => p.userId);

  const formatControls = isHost && !underway && !dealsItself ? (
    <MatchLengthControls value={matchLength} onChange={setMatchLength} seats={maxSeats} inRail={isLandscape} />
  ) : null;

  const matchmakingControls = showMatchmakingToggle ? (
    <MatchmakingToggle
      open={room.visibility === "public"}
      onChange={(value) => setRoomVisibility(value ? "public" : "private")}
      disabled={!connected}
    />
  ) : null;

  const botFillControls = showBotFillControls ? (
    <BotFillControls
      fillWithBots={fillWithBots}
      onToggleFillWithBots={setFillWithBots}
      botPersonality={botPersonality}
      onChangeBotPersonality={setBotPersonality}
      unrecorded={unrecorded}
    />
  ) : (
    hostIsWaiting && <BotsComingHint startedAt={botsClockStartedAt} onDue={showBots} />
  );

  const waitingFor = underway
    ? t("room.toTheTable")
    : dealsItself
      ? t(hasEmptySeats ? "room.lookingForPlayers" : "room.tableFull")
      : isHost
        ? null
        : t("room.waitingForHost");

  const startButton = isHost && !underway && (canStart || !dealsItself) ? (
    <MenuButton
      label={
        teamsNeedFour
          ? t("room.teamsNeedFour")
          : notEnoughPlayers
            ? t("room.waitingForPlayers")
            : t("room.startGame")
      }
      onPress={handleStart}
      disabled={!canStart}
      reason={isLandscape ? undefined : notEnoughPlayers ? t("room.startNeedsPlayers") : !connected ? t("onlineLobby.connecting") : undefined}
      size={isLandscape ? "sm" : "md"}
      icon={<Ionicons name="play-circle" size={IconSize.l} color={canStart ? Colors.bgCard : Colors.textMuted} />}
    />
  ) : null;

  const foot = (
    <>
      {waitingFor && (
        <View style={styles.waiting}>
          <Ionicons name="time-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
          <Text testID="room-waiting-for" style={styles.waitingText}>{waitingFor}</Text>
        </View>
      )}
      {startButton}
    </>
  );

  // Built once and placed by each orientation, rather than written out in
  // both: the two branches differ in where these sit and how tightly they are
  // packed, never in what they are.
  const codeCard = (
    <Animated.View
      entering={entering}
      style={[styles.codeSection, isLandscape && styles.codeSectionCompact]}
    >
      <LinearGradient
        colors={Gradient.menuCard}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={styles.codeLight} />
      <Text style={styles.codeLabel}>{t("room.codeLabel")}</Text>
      <Text style={isLandscape ? styles.codeTextCompact : styles.codeText}>{room.code}</Text>
      <View style={[styles.codeActions, isLandscape && styles.codeActionsCompact]}>
        <Pressable
          onPress={handleCopyCode}
          style={({ pressed }) => [styles.codeBtn, isLandscape && styles.codeBtnCompact, pressed && styles.codeBtnPressed]}
          accessibilityRole="button"
          accessibilityLabel={t("common.copy")}
          hitSlop={Spacing.sm}
        >
          <Ionicons name="copy-outline" size={IconSize.m} color={Colors.gold} {...a11yHidden()} />
          <Text style={styles.codeBtnText} {...a11yHidden()}>{copyFace}</Text>
        </Pressable>
        <A11yStatus label={copied ? t("common.copied") : ""} />
        <Pressable
          onPress={handleShare}
          style={({ pressed }) => [styles.codeBtn, isLandscape && styles.codeBtnCompact, pressed && styles.codeBtnPressed]}
          accessibilityRole="button"
          accessibilityLabel={t("room.share")}
          hitSlop={Spacing.sm}
        >
          <Ionicons name="share-outline" size={IconSize.m} color={Colors.gold} {...a11yHidden()} />
          <Text style={styles.codeBtnText} {...a11yHidden()}>{t("room.share")}</Text>
        </Pressable>
      </View>
      <RoomKindNote visibility={room.visibility} />
    </Animated.View>
  );

  const connectionStatus = <ConnectionStatus connected={connected} username={user?.username ?? ""} />;

  const modePill = (
    <View style={styles.modePill}>
      <ModeIcon mode={room.gameMode} size="s" color={Colors.textMuted} />
      <Text style={styles.modePillText}>
        {t("room.modeAndPlayers", { mode: modeLabel(room.gameMode, t), n: room.maxPlayers })}
      </Text>
    </View>
  );

  // Carded only in portrait, where the column scrolls: landscape's right column
  // does not, and a card's padding there is height the invite panel needs.
  const seats = (
    <RoomSeatList
      maxSeats={maxSeats}
      gameMode={room.gameMode}
      players={room.players}
      hostUserId={room.hostUserId}
      myUserId={user?.id}
      seatHolds={room.seatHolds}
      isLandscape={isLandscape}
    />
  );
  const seatList = isLandscape ? seats : (
    <MenuCard padding="sm" style={styles.panel}>{seats}</MenuCard>
  );

  if (isLandscape) {
    return (
      <MenuLayout scrollable={false} centered={false} maxWidth={MENU_WIDE_MAX_W} style={{ paddingBottom: 0 }}>
        <ScreenHeader
          title={t("room.title")}
          onBack={handleLeave}
          backLabel={t("room.leaveA11yLabel")}
        />

        <View testID="room-body" style={styles.landscapeBody}>
          {/* LEFT: code card, mode pill, start button */}
          <View style={[styles.landscapeLeft, roomy && styles.landscapeLeftRoomy]}>
            {/* Scrolls rather than overflows: at phone-landscape heights the
                code card, mode pill, format picker and bot controls together
                exceed the column, and without this they ran underneath the
                start button instead of being reachable. */}
            <View style={roomy ? styles.landscapeLeftScrollRoomy : styles.landscapeLeftScroll}>
              <ScrollView
                contentContainerStyle={styles.landscapeLeftScrollContent}
                showsVerticalScrollIndicator={false}
                {...scroller}
              >
                {connectionStatus}
                {codeCard}

                {modePill}

                {formatControls}
                {matchmakingControls}
                {botFillControls}
              </ScrollView>
              {hasMore && <BackdropFade testID="room-more-below" style={styles.scrollFade} />}
            </View>

            <View style={styles.landscapeFooter}>
              {foot}
            </View>
          </View>

          <View style={styles.landscapeDivider} />

          {/* RIGHT: giocatori + invita amici */}
          <View style={styles.landscapeRight}>
            <View style={{ gap: Spacing.xs, marginBottom: Spacing.sm }}>
              <SectionLabel style={{ marginBottom: Spacing.xxs }}>
                {t("room.playersCount", { current: room.players.length, max: maxSeats })}
              </SectionLabel>
              {seatList}
            </View>

            {showInvitePanel && (
              <InviteFriendsPanel
                roomCode={room.code}
                playerUserIds={playerUserIds}
                isLandscape={isLandscape}
              />
            )}
          </View>
        </View>

        <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
      </MenuLayout>
    );
  }

  return (
    <MenuLayout scrollable={false} centered={false} style={{ paddingBottom: 0 }}>
      <ScreenHeader
        title={t("room.title")}
        onBack={handleLeave}
        backLabel={t("room.leaveA11yLabel")}
      />

      <View style={styles.portraitBody}>
        <ScrollView
          style={styles.portraitBody}
          contentContainerStyle={styles.portraitScroll}
          showsVerticalScrollIndicator={false}
          {...scroller}
        >
          {connectionStatus}
          {codeCard}

          {modePill}

          {formatControls}
          {matchmakingControls}
          {botFillControls}

          <View style={{ gap: Spacing.slim }}>
            <SectionLabel style={{ marginBottom: Spacing.xxs }}>
              {t("room.playersCount", { current: room.players.length, max: maxSeats })}
            </SectionLabel>
            {seatList}
          </View>

          {showInvitePanel && (
            <InviteFriendsPanel
              roomCode={room.code}
              playerUserIds={playerUserIds}
              isLandscape={isLandscape}
            />
          )}
        </ScrollView>
        {hasMore && <BackdropFade testID="room-more-below" style={styles.scrollFade} />}
      </View>

      <View style={styles.footer}>{foot}</View>

      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </MenuLayout>
  );
}

const botFillStyles = StyleSheet.create({
  section: { gap: Spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET_MIN,
    gap: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  rowText: { flex: 1, gap: Spacing.xxs },
  label: { ...Type.subheading, color: Colors.text },
  sublabel: { ...Type.caption },
  note: { ...Type.caption, color: Colors.gold },
});

const inviteStyles = StyleSheet.create({
  list: {
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bgCard,
  },
  emptyContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.cosy,
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bgCard,
  },
  emptyText: { ...Type.body, color: Colors.textMuted },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.snug,
    paddingHorizontal: Spacing.cosy,
  },
  friendName: { ...Type.bodyStrong, fontSize: FontSize.md, flex: 1 },
  inviteBtn: {
    backgroundColor: Colors.goldMuted,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    paddingHorizontal: Spacing.cosy,
    paddingVertical: Spacing.xs,
  },
  inviteBtnText: { fontFamily: Font.rajdhaniSemiBold, fontSize: FontSize.sm, color: Colors.gold },
});

const styles = StyleSheet.create({
  panel: { marginBottom: 0 },
  botsComingHint: { ...Type.caption, textAlign: "center", paddingHorizontal: Spacing.cosy },
  landscapeBody: {
    flex: 1,
    flexDirection: "row",
    paddingTop: Spacing.sm,
    gap: 0,
  },
  landscapeLeft: {
    width: LANDSCAPE_LEFT_W,
    flexDirection: "column",
    paddingLeft: Spacing.cosy,
    paddingRight: Spacing.cosy,
  },
  landscapeLeftRoomy: { width: LANDSCAPE_LEFT_ROOMY_W },
  landscapeLeftScroll: { flex: 1 },
  // As tall as what it holds, so what the room waits for sits under it and not at the foot of a tall window.
  landscapeLeftScrollRoomy: { flexGrow: 0, flexShrink: 1, marginBottom: Spacing.sm },
  landscapeLeftScrollContent: { gap: Spacing.sm },
  landscapeDivider: {
    width: 1,
    backgroundColor: Colors.border,
    marginRight: Spacing.cosy,
  },
  landscapeRight: {
    flex: 1,
    paddingRight: Spacing.sm,
    paddingTop: Spacing.xs,
    gap: 0,
  },
  landscapeFooter: {
    gap: Spacing.slim,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },

  codeSection: {
    backgroundColor: Colors.felt,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    overflow: "hidden",
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.roomy,
    alignItems: "center",
    gap: Spacing.sm,
  },
  codeSectionCompact: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    gap: Spacing.xs,
  },
  codeLight: { ...TopEdgeLight },
  codeLabel: { ...Type.sectionLabel, color: Colors.textSecondary },
  codeText: {
    fontFamily: Font.rajdhaniBold,
    fontSize: FontSize.hero,
    color: Colors.gold,
    letterSpacing: Tracking.codeLarge,
  },
  codeTextCompact: {
    fontFamily: Font.rajdhaniBold,
    fontSize: FontSize.xl,
    color: Colors.gold,
    letterSpacing: Tracking.code,
  },
  codeActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: Spacing.sm, marginTop: Spacing.xxs },
  codeActionsCompact: { gap: Spacing.xs, marginTop: 0 },
  codeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.slim,
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    backgroundColor: Colors.goldGhost,
  },
  codeBtnCompact: { paddingHorizontal: Spacing.sm },
  codeBtnPressed: { backgroundColor: Highlight.soft, borderColor: Colors.goldStrong },
  codeBtnText: { fontFamily: Font.rajdhaniSemiBold, fontSize: FontSize.md, color: Colors.gold },
  modePill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: Spacing.slim,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.cosy,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modePillText: { ...Type.caption, color: Colors.textSecondary },

  portraitBody: { flex: 1 },
  portraitScroll: { paddingHorizontal: Spacing.roomy, paddingTop: Spacing.md, paddingBottom: Spacing.lg, gap: Spacing.cosy },
  scrollFade: { position: "absolute", left: 0, right: 0, bottom: 0, height: SCROLL_FADE_H },
  footer: { paddingHorizontal: Spacing.roomy, paddingTop: Spacing.sm, paddingBottom: Spacing.xs, gap: Spacing.xs },
  waiting: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.snug,
    paddingVertical: Spacing.snug,
  },
  waitingText: { ...Type.body, color: Colors.textMuted, flexShrink: 1 },
});
