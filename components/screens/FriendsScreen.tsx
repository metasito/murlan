import React, { useState, useCallback, useEffect, useRef } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { HAIR, widthAbreast } from "@/components/abreast";
import { useFocusEffect } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppModal } from "@/components/AppModal";
import { useCardPlace } from "@/components/AskCard";
import { DialogCard, DialogRow, dialogBackdrop } from "@/components/DialogCard";
import { PagedRow } from "@/components/PagedRow";
import { FRAME_TALL } from "@/components/parts/Frame";
import { FIGURE_APART, FigurePlace, figureTall, figureWidth, lineOf, FrameKey, FriendFigure, HAT } from "@/components/FriendFigure";
import { AddPlace, FriendCard } from "@/components/FriendSearch";
import { IconButton } from "@/components/IconButton";
import { MenuLayout } from "@/components/MenuLayout";
import { ModalBanner } from "@/components/ModalBanner";
import { useDeviceOffline } from "@/components/OfflineBanner";
import { usePage } from "@/components/pageFrame";
import { Note } from "@/components/parts/Note";
import { PlayerSheet, type PlayerStep } from "@/components/PlayerMenu";
import { PresenceDot } from "@/components/PresenceDot";
import { PushAsk } from "@/components/PushAsk";
import { FIRST_QUICK_MODE, QUICK_MODES } from "@/components/rooms/quickModes";
import { FreePlace, SunkPlace } from "@/components/rooms/SunkPlace";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useTextRoom } from "@/components/textRoom";
import { useAuth } from "@/context/AuthContext";
import { useNotification, type NotificationData } from "@/context/NotificationContext";
import { useOnlineConnection, useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { useInvites, usePresence } from "@/context/SocketContext";
import { A11yStatus } from "@/lib/a11y";
import { ApiError, serverErrorMessage } from "@/lib/apiError";
import { uiFeedback } from "@/lib/device/feedback";
import { useOrientedWindow } from "@/lib/device/orientation";
import { registerForPush } from "@/lib/device/pushRegistration";
import { askForPush, pushOffer, type PushOffer } from "@/lib/device/webPush";
import { useTranslation } from "@/lib/i18n";
import { markStale, queryKey, useApi, type ApiKey, type ListRead, type Row } from "@/lib/queries";
import { api } from "@/lib/query-client";
import { relativeTime, relativeTimeLine } from "@/lib/relativeTime";
import { Reading, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { useInFront } from "@/lib/useInFront";

interface SearchResult { id: string; username: string }

/** How many places the room has where fewer friends are in it. */
const PLACES = 4;
const W = { least: 100, most: 150, wide: 600 };
/** In one row a figure is as wide as the longest words on a key need, and gives up this much for one more beside it; where a window is too low for the least there are columns. */
const ROW = { w: 114, gives: 0.94, least: 64 };
/** On a floor with the height for two rows: the least a figure in either has, how much larger than in a phone's row a few of them stand, what is between the rows, and the least from one figure to the next, for the words under who asks. */
const TWO = { least: 72, larger: 1.4, apart: Spacing.lg, step: 122 };
/** Upright, how many are drawn at first and added near the end. */
const DRAWN = 24;
const ONLINE_DOT = 8;
/** Beside a blocked figure in its dialog: the backdrop's and the card's padding, the title row, and the gap under it. */
const BLOCKED_BESIDE = 4 * Spacing.lg + TOUCH_TARGET_MIN - Spacing.sm + Spacing.cosy;
/** Under the title row, where something has gone wrong: a line with a key in it. */
const ERROR_H = TOUCH_TARGET_MIN;

/** The figures' width: lying down in one row, as many abreast as there is room for whole, otherwise in columns. `places`: how many there are to see at least, so that a row begun is whole. */
function figureSize({ lying, h, across, head }: ReturnType<typeof usePage>, text: number, count: number, line: number): { row: boolean; w: number; places: number; abreast: number; /** From one to the next: a row ends where the floor does. */ between: number; rows: 1 | 2 } {
  const inTwo = figureWidth((h - line - TWO.apart) / 2);
  if (lying && text === 1 && inTwo >= TWO.least) {
    // As large as all of them can stand at once, and past that two rows a page.
    const wide = (abreast: number) => (across + FIGURE_APART) / abreast - FIGURE_APART;
    const one = Math.min(ROW.w * TWO.larger, figureWidth(h - line), wide(Math.max(PLACES, count)));
    const rows = one >= inTwo ? 1 : 2;
    const abreast = rows === 1 ? Math.floor((across + FIGURE_APART) / (one + FIGURE_APART) + 0.001) : Math.floor((across - inTwo) / Math.max(TWO.step, inTwo + FIGURE_APART)) + 1;
    const w = rows === 1 ? one : Math.min(inTwo, wide(abreast));
    return { row: true, rows, abreast, w, between: (across - abreast * w - HAIR) / (abreast - 1), places: rows * abreast };
  }
  const row = lying && text === 1 && figureWidth(h - line) >= ROW.least;
  const most = row ? Math.min(ROW.w * Math.max(1, head.k), figureWidth(h - line)) : W.most;
  const least = row ? most * ROW.gives : across > W.wide ? W.most : W.least;
  const abreast = Math.max(row ? PLACES : 2, Math.floor((across + FIGURE_APART) / (least + FIGURE_APART)));
  const w = Math.min(row ? figureWidth(h - line) : most, widthAbreast(across, abreast, FIGURE_APART));
  return { row, rows: 1, abreast, between: row ? (across - abreast * w) / (abreast - 1) : FIGURE_APART, w: Math.max(TOUCH_TARGET_MIN, w), places: row ? abreast : Math.ceil(Math.max(PLACES, count) / abreast) * abreast };
}

export function FriendsScreen() {
  const { t, tn } = useTranslation();
  const { onlineIds, refresh } = usePresence();
  const {
    invites: gameInvites,
    dismiss: dismissGameInvite,
    accept: acceptInvite,
    accepted: acceptedInvite,
    send: sendInvite,
  } = useInvites();
  const { clearError } = useOnlineConnection();
  const joinError = useServerError("lobby");
  const qc = useQueryClient();
  const [addLoading, setAddLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchDone, setSearchDone] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  const { showNotification, withdrawNotification, notifyError } = useNotification();

  useEffect(() => {
    if (joinError) {
      notifyError(joinError.text);
      clearError(joinError.seq);
    }
  }, [joinError, clearError, notifyError]);

  const friendsQuery = useApi(queryKey("friends"), { refetchOnWindowFocus: true });
  const friends = friendsQuery.data ?? [];

  const [heldId, setHeldId] = useState<string | null>(null);
  const requestsQuery = useApi(queryKey("friends/requests"), { refetchOnWindowFocus: true });
  const sentQuery = useApi(queryKey("friends/sent"), { refetchOnWindowFocus: true });
  const requests = (requestsQuery.data ?? []).filter((r) => r.id !== heldId);
  const sentRequests = sentQuery.data ?? [];
  const lists = [friendsQuery, requestsQuery, sentQuery];

  const blocked = useApi(queryKey("blocks")).data ?? [];

  // A row leaves its list at once and comes back if the server refuses.
  const dropRow = <P extends ListRead>(key: ApiKey<P>) => ({
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<Row<P>[]>(key);
      qc.setQueryData<Row<P>[]>(key, (old = []) => old.filter((r) => r.id !== id));
      return { previous };
    },
    onError: (e: unknown, _id: string, context?: { previous?: Row<P>[] }) => {
      qc.setQueryData(key, context?.previous);
      notifyError(serverErrorMessage(e, t("friends.actionFailed")));
    },
  });

  const acceptMutation = useMutation({
    mutationFn: async (id: string) => {
      await api("POST friends/accept/:id", { params: { id } });
    },
    ...dropRow(queryKey("friends/requests")),
    onSuccess: () => markStale(qc, [queryKey("friends"), queryKey("friends/requests")]),
  });

  const declineMutation = useMutation({
    mutationFn: async (id: string) => {
      await api("POST friends/decline/:id", { params: { id } });
    },
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: queryKey("friends/requests") });
      qc.setQueryData<Row<"friends/requests">[]>(queryKey("friends/requests"), (old = []) => old.filter((x) => x.id !== id));
    },
    onError: (e: unknown) => {
      markStale(qc, [queryKey("friends/requests")]);
      if (!(e instanceof ApiError && e.status === 404)) notifyError(serverErrorMessage(e, t("friends.actionFailed")));
    },
    onSuccess: () => markStale(qc, [queryKey("friends/requests")]),
  });
  const { mutate: sendDecline } = declineMutation;

  // A decline is held for the length of its toast: the row is hidden from the
  // list by id, so Undo only lifts the hold and a refetch cannot bring it back.
  // The toast goes with the hold, or it would offer an undo that no longer is.
  const held = useRef<{ id: string; timer: ReturnType<typeof setTimeout>; toast: NotificationData } | null>(null);
  const releaseHold = useCallback(() => {
    if (held.current) {
      clearTimeout(held.current.timer);
      withdrawNotification(held.current.toast);
    }
    held.current = null;
    setHeldId(null);
  }, [withdrawNotification]);
  const commitDecline = useCallback(() => {
    const h = held.current;
    if (!h) return;
    releaseHold();
    sendDecline(h.id);
  }, [releaseHold, sendDecline]);
  useEffect(() => commitDecline, [commitDecline]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") commitDecline();
    });
    return () => sub.remove();
  }, [commitDecline]);

  function handleDecline(r: { id: string }) {
    if (held.current?.id === r.id) return;
    commitDecline();
    const toast: NotificationData = {
      type: "game_info",
      title: t("friends.declinedTitle"),
      message: t("friends.declinedUndo"),
      duration: Reading.notice,
      onPress: () => {
        if (held.current?.id === r.id) releaseHold();
      },
    };
    held.current = { id: r.id, timer: setTimeout(commitDecline, Reading.notice), toast };
    setHeldId(r.id);
    showNotification(toast);
  }

  function handleAccept(id: string) {
    if (held.current?.id === id) releaseHold();
    acceptMutation.mutate(id);
  }

  const cancelMutation = useMutation({
    mutationFn: async (requestId: string) => {
      await api("DELETE friends/requests/:id", { params: { id: requestId } });
    },
    ...dropRow(queryKey("friends/sent")),
    onSuccess: () => markStale(qc, [queryKey("friends/sent")]),
  });

  const removeMutation = useMutation({
    mutationFn: async (friendId: string) => {
      await api("DELETE friends/:friendUserId", { params: { friendUserId: friendId } });
    },
    ...dropRow(queryKey("friends")),
    onSuccess: () => markStale(qc, [queryKey("friends")]),
  });

  const unblockMutation = useMutation({
    mutationFn: async (userId: string) => {
      await api("DELETE blocks/:userId", { params: { userId } });
    },
    ...dropRow(queryKey("blocks")),
    onSuccess: () => markStale(qc, [queryKey("blocks")]),
  });

  const [adding, setAdding] = useState(false);
  function clearSearch() {
    setSearchQuery("");
    setSearchResult(null);
    setSearchDone(false);
    setSearchError(null);
  }
  function openField(open: boolean) {
    clearSearch();
    setAdding(open);
  }

  // Without a table there is nothing to ask a friend to: one is opened for them first.
  const { room, createRoom, spectateRoom } = useOnlineRoom();
  const wanted = useRef<string | null>(null);
  const waiting = room?.status === "waiting" ? room.code : null;
  function invite(friendId: string) {
    if (waiting) {
      void sendInvite(friendId, waiting);
      return;
    }
    wanted.current = friendId;
    createRoom("free_for_all", QUICK_MODES[FIRST_QUICK_MODE].maxPlayers);
  }
  useEffect(() => {
    const friendId = wanted.current;
    if (!waiting || !friendId) return;
    wanted.current = null;
    void sendInvite(friendId, waiting);
  }, [sendInvite, waiting]);

  const { busy: searchLoading, submit: handleSearchUsername, field: searchField } = useGuardedSubmit(async () => {
    if (!searchQuery.trim()) return;
    setSearchResult(null);
    setSearchError(null);
    setSearchDone(false);
    try {
      const data = await api("GET users/search", { query: { username: searchQuery.trim() } });
      setSearchResult(data);
      setSearchDone(true);
      setSearchNonce((n) => n + 1);
    } catch (e: unknown) {
      setSearchError(e instanceof ApiError && e.status === 404 ? t("friends.userNotFound") : t("friends.searchFailed"));
      setSearchDone(true);
      setSearchNonce((n) => n + 1);
    }
  });

  async function handleSendRequestToFound() {
    if (!searchResult) return;
    setAddLoading(true);
    try {
      const data = await api("POST friends/add", { body: { username: searchResult.username } });
      uiFeedback("success");
      showNotification({
        type: "friend_request",
        title: t("friends.requestSentTitle"),
        message: t("friends.requestSentBody", { username: data.username }),
        brief: t("friends.requestSentTitle"),
      });
      openField(false);
      markStale(qc, [queryKey("friends/sent")]);
    } catch (e: unknown) {
      notifyError(serverErrorMessage(e, t("common.error")));
    }
    setAddLoading(false);
  }

  function watchFriend(code: string) {
    spectateRoom(code);
    // A match that has ended since is off the list for the next press.
    markStale(qc, [queryKey("friends")]);
  }

  useFocusEffect(
    useCallback(() => {
      refresh();
      // Who is in a match to watch changes with no push to say so.
      markStale(qc, [queryKey("friends")]);
    }, [qc, refresh])
  );
  // Whoever was asked is not asked again for a table opened from somewhere else.
  const inFront = useInFront();
  useEffect(() => {
    if (!inFront) wanted.current = null;
  }, [inFront]);

  // Asked here rather than at launch: the only notification the app sends is
  // an invite from someone on this screen, so this is where the permission
  // means something. Mounting only re-registers a permission already given;
  // the system is asked from the key below.
  const [offer, setOffer] = useState<PushOffer>(null);
  useEffect(() => {
    void registerForPush();
    void pushOffer().then(setOffer);
  }, []);
  const allowPush = () => {
    void askForPush();
    setOffer(null);
  };

  const [drawn, setDrawn] = useState(DRAWN);
  const [showBlocked, setShowBlocked] = useState(false);
  const [about, setAbout] = useState<{ player: SearchResult; friend: boolean } | null>(null);
  const [step, setStep] = useState<PlayerStep | null>(null);
  function show(player: SearchResult, first: "menu" | "record") {
    setAbout({ player, friend: first === "record" });
    setStep(first);
  }
  const page = usePage();
  const { user } = useAuth();
  const card = useCardPlace({ rows: 2, headed: true });
  const blockedW = Math.max(TOUCH_TARGET_MIN, Math.min(W.least, figureWidth(useOrientedWindow().height - BLOCKED_BESIDE, false)));
  const text = useTextRoom();
  const offline = useDeviceOffline();

  const loading = lists.some((list) => list.isLoading);
  // Whoever invites stands there with the invitation, and not once more without it.
  const inviting = new Set(gameInvites.map(({ from }) => from));
  const others = friends.filter(({ username }) => !inviting.has(username));
  const friendNamed = new Map(friends.map((friend) => [friend.username, friend]));
  const count = gameInvites.length + requests.length + others.length + sentRequests.length;
  // One failure for the page, whichever of its lists did not come.
  // Without a connection the title says so, and pressing "again" would change nothing.
  const failed = offline && count > 0 ? [] : lists.filter((list) => list.isError);
  const missing = failed.some((list) => list.data === undefined);
  // The same line carries the notifications key, where there is someone to be invited by and nothing has failed.
  const pushAsk = offer && count > 0 && failed.length === 0 ? offer : null;
  const lineH = (failed.length > 0 && !loading) || (pushAsk && !adding) ? ERROR_H : 0;
  const online = others.filter((friend) => onlineIds.has(friend.id));
  const { row, rows, w, between, places, abreast } = figureSize(page, text, count + 1, lineH);
  const nobody = !loading && count === 0;
  const alone = nobody && failed.length === 0;
  const asks = alone || adding;
  const laid = [styles.places, row ? [styles.row, { columnGap: between }] : styles.columns, rows === 2 && styles.two];

  const error = failed.length > 0 && !loading && (
    <ErrorBlock
      page
      stale={!missing}
      line={count > 0}
      title={t(friendsQuery.isError ? "friends.loadErrorTitle" : "friends.pendingLoadErrorTitle")}
      retry={{
        label: t("common.retry"),
        a11yLabel: t(friendsQuery.isError ? "friends.loadRetryA11yLabel" : "friends.pendingLoadRetryA11yLabel"),
        onPress: () => failed.forEach((list) => void list.refetch()),
      }}
    />
  );

  // One line in a row, where every key stands in line; columns have the height for two.
  const said = (whole: string, short: string) => (row ? lineOf(w, between, whole, short) : whole);
  const statusOf = (friend: (typeof friends)[number]) => (onlineIds.has(friend.id) ? t("friends.online") : t("friends.seenAgo", { time: relativeTime(friend.lastSeen, t, tn) }));
  const recordOf = (friend: (typeof friends)[number]) => ({ label: t("friendRecord.openA11yLabel", { username: friend.username, status: statusOf(friend) }), testID: "friend-row", onPress: () => show(friend, "record") });

  const figures = (
    <>
      <AddPlace key="add" w={w} onPress={() => openField(true)} />
      {gameInvites.map((invite, i) => {
        const friend = friendNamed.get(invite.from);
        return (
          <FriendFigure key={invite.roomCode} name={invite.from} w={w} between={between} words={said(t("friends.roomLabel", { code: invite.roomCode }), invite.roomCode)} open={friend && recordOf(friend)} refuse={{ label: t("friends.dismissInviteA11yLabel", { username: invite.from }), onPress: () => dismissGameInvite(invite.roomCode) }}>
            <FrameKey within={{ w, between }} tone={i === 0 ? "gold" : "ivory"} label={t("friends.joinInviteA11yLabel", { username: invite.from })} words={t("friends.join")} onPress={() => acceptInvite(invite.roomCode)} />
          </FriendFigure>
        );
      })}
      {requests.map((r) => (
        <View key={r.id} testID="incoming-request" style={styles.asking}>
          <FriendFigure name={r.username} w={w} between={between} words={said(t("friends.requestAge", { time: relativeTime(r.createdAt, t, tn) }), relativeTimeLine(r.createdAt, t, tn))} refuse={{ label: t("friends.declineRequestA11yLabel", { username: r.username }), onPress: () => handleDecline(r) }}>
            <FrameKey within={{ w, between }} label={t("friends.acceptRequestA11yLabel", { username: r.username })} words={t("friends.accept")} onPress={() => handleAccept(r.id)} />
          </FriendFigure>
        </View>
      ))}
      {[...online, ...others.filter((friend) => !onlineIds.has(friend.id))].map((friend) => {
        const here = onlineIds.has(friend.id);
        return (
          <FriendFigure
            key={friend.id}
            name={friend.username}
            w={w}
            between={between}
            away={!here}
            words={here ? t("friends.online") : relativeTimeLine(friend.lastSeen, t, tn)}
            mark={here && <PresenceDot testID="friend-online-mark" size={ONLINE_DOT} online />}
            open={recordOf(friend)}
          >
            {here && !room && friend.watchCode ? <FrameKey label={t("friends.watchA11yLabel", { username: friend.username })} words={t("onlineLobby.watch")} onPress={() => watchFriend(friend.watchCode!)} /> : here && <FrameKey label={t("room.inviteA11yLabel", { username: friend.username })} words={t("room.invite")} onPress={() => invite(friend.id)} />}
          </FriendFigure>
        );
      })}
      {sentRequests.map((r) => (
        <FriendFigure key={r.id} name={r.username} w={w} between={between} away words={said(t("friends.awaitingSince", { time: relativeTime(r.createdAt, t, tn) }), relativeTimeLine(r.createdAt, t, tn))}>
          <FrameKey tone="dark" label={t("friends.cancelRequestA11yLabel", { username: r.username })} words={t("common.cancel")} onPress={() => cancelMutation.mutate(r.id)} />
        </FriendFigure>
      ))}
      {Array.from({ length: Math.max(0, places - count - 1) }, (_, i) => (
        <FigurePlace key={i} w={w}>
          <FreePlace w={w} seat={(count + i) % PLACES} />
        </FigurePlace>
      ))}
    </>
  );

  const blockedKey = blocked.length > 0 && <IconButton name="ellipsis-horizontal-outline" label={t("friends.sectionBlocked")} onPress={() => setShowBlocked(true)} />;
  const refused = searchDone ? (searchError ?? undefined) : undefined;
  const typed = (query: string) => {
    clearSearch();
    setSearchQuery(query);
  };

  const joining = acceptedInvite !== null && <Note of="waiting" lines={1}>{t("onlineLobby.joiningInvite")}</Note>;

  return (
    <MenuLayout room="friends" open card={asks ? card : undefined} scrollable={!row} onNear={() => setDrawn((n) => (n < count + 1 ? n + DRAWN : n))} header={<ScreenHeader title={t("friends.title")} onBack={asks && !alone ? () => openField(false) : undefined} right={joining || blockedKey} />}>
      <A11yStatus
        nonce={searchNonce}
        label={searchResult ? t("friends.foundA11yLabel", { username: searchResult.username }) : ""}
      />
      {!asks && !(nobody && error) && <View style={[styles.line, { minHeight: lineH }]}>{count > 0 && (pushAsk ? <PushAsk offer={pushAsk} onAllow={allowPush} /> : error)}</View>}
      {loading && count === 0 ? (
        <View style={row && styles.middle}>
          <View style={row && { height: figureTall(w), paddingTop: w * HAT }}>
            <LoadingBlock label={t("common.loading")}>
              <View style={laid}>{Array.from({ length: places }, (_, seat) => (row ? <SunkPlace key={seat} w={w} /> : <FigurePlace key={seat} w={w}><SunkPlace w={w} /></FigurePlace>))}</View>
            </LoadingBlock>
          </View>
        </View>
      ) : asks ? (
        <FriendCard
          place={card}
          self={user?.username}
          focus={adding}
          first={alone}
          query={searchQuery}
          onQuery={typed}
          field={searchField}
          refused={refused}
          busy={searchLoading}
          onSearch={handleSearchUsername}
          found={searchResult && { username: searchResult.username, adding: addLoading, onAdd: handleSendRequestToFound, onMore: () => show(searchResult, "menu") }}
        />
      ) : nobody && error ? (
        <View style={styles.middle}>{error}</View>
      ) : row ? (
        <View style={styles.middle}>
          {count + 1 > places ? <PagedRow w={w} h={figureTall(w)} abreast={abreast} between={between} rows={rows} apart={TWO.apart} middle={w * (HAT + FRAME_TALL / 2)}>{figures}</PagedRow> : <View style={laid}>{figures}</View>}
        </View>
      ) : (
        <View style={laid}>{React.Children.toArray(figures.props.children).slice(0, count + 1 > drawn ? drawn : undefined)}</View>
      )}
      {about && (
        <PlayerSheet
          key={about.player.id}
          player={about.player}
          step={step}
          onStep={setStep}
          onBlocked={about.friend ? undefined : clearSearch}
          onRemoveFriend={about.friend ? () => removeMutation.mutate(about.player.id) : undefined}
          onInvite={about.friend && onlineIds.has(about.player.id) ? () => invite(about.player.id) : undefined}
        />
      )}
      <AppModal visible={showBlocked && blocked.length > 0} onRequestClose={() => setShowBlocked(false)} onBackdropPress={() => setShowBlocked(false)} accessibilityLabel={t("friends.sectionBlocked")}>
        <View style={dialogBackdrop} pointerEvents="box-none">
          <DialogCard title={t("friends.sectionBlocked")} close={{ label: t("common.close"), onPress: () => setShowBlocked(false) }}>
            <DialogRow contentStyle={styles.places}>
              {blocked.map((b) => (
                <FriendFigure key={b.id} name={b.username} w={blockedW} away>
                  <FrameKey tone="dark" label={t("friends.unblockA11yLabel", { username: b.username })} words={t("friends.unblock")} onPress={() => unblockMutation.mutate(b.id)} />
                </FriendFigure>
              ))}
            </DialogRow>
          </DialogCard>
        </View>
        <ModalBanner />
      </AppModal>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  line: { alignItems: "center", justifyContent: "center" },
  middle: { flex: 1, justifyContent: "center" },
  // A row hands its height on, so the key inside stands in line with the rest.
  asking: { flexDirection: "row" },
  places: { flexGrow: 1, flexDirection: "row", gap: FIGURE_APART },
  columns: { flexWrap: "wrap", rowGap: Spacing.lg },
  row: { flexGrow: 0 },
  two: { flexWrap: "wrap", rowGap: TWO.apart },
});
