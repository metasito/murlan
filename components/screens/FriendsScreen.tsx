import React, { useState, useCallback, useEffect, useRef } from "react";
import { AppState, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppModal } from "@/components/AppModal";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { FormField, fieldStyles } from "@/components/FormField";
import { PagedRow } from "@/components/PagedRow";
import { FRAME_TALL } from "@/components/parts/Frame";
import { FIGURE_APART, figureWidth, FrameKey, FriendFigure, HAT } from "@/components/FriendFigure";
import { IconButton } from "@/components/IconButton";
import { MenuLayout } from "@/components/MenuLayout";
import { ModalBanner } from "@/components/ModalBanner";
import { useDeviceOffline } from "@/components/OfflineBanner";
import { usePage } from "@/components/pageFrame";
import { Note } from "@/components/parts/Note";
import { PlayerSheet, type PlayerStep } from "@/components/PlayerMenu";
import { PresenceDot } from "@/components/PresenceDot";
import { FIRST_QUICK_MODE, QUICK_MODES } from "@/components/rooms/quickModes";
import { FreePlace, SunkPlace } from "@/components/rooms/SunkPlace";
import { ScreenHeader } from "@/components/ScreenHeader";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useTextRoom } from "@/components/textRoom";
import { useNotification } from "@/context/NotificationContext";
import { useOnlineConnection, useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { useInvites, usePresence } from "@/context/SocketContext";
import { A11yStatus, a11yHidden, useA11yHint } from "@/lib/a11y";
import { ApiError, serverErrorMessage } from "@/lib/apiError";
import { uiFeedback } from "@/lib/device/feedback";
import { registerForPush } from "@/lib/device/pushRegistration";
import { useTranslation } from "@/lib/i18n";
import { markStale, queryKey, useApi, type ApiKey, type ListRead, type Row } from "@/lib/queries";
import { api } from "@/lib/query-client";
import { relativeTime, relativeTimeLine } from "@/lib/relativeTime";
import { Colors, FontSize, Reading, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { useInFront } from "@/lib/useInFront";

interface SearchResult { id: string; username: string }

/** How many places the room has where fewer friends are in it. */
const PLACES = 4;
const W = { least: 100, most: 150, wide: 600 };
/** In one row a figure is no narrower than this, unless the window is too low for that. */
const ROW_LEAST = 90;
const ONLINE_DOT = 8;
/** Under a title row, for one line that is not always there, and what it takes with a key in it. */
const LINE_H = 24;
const KEY_LINE_H = TOUCH_TARGET_MIN;

/** The figures' width: lying down in one row, as many abreast as there is room for whole, otherwise in columns. `places`: how many there are to see at least, so that a row begun is whole. */
function figureSize({ lying, h, across }: ReturnType<typeof usePage>, text: number, count: number, line: number): { row: boolean; w: number; places: number; abreast: number } {
  const row = lying && text === 1;
  const cut = (n: number) => (across - FIGURE_APART * (n - 1)) / n;
  const fits = (least: number) => Math.max(PLACES, Math.floor((across + FIGURE_APART) / (least + FIGURE_APART)));
  if (row) {
    const tall = Math.min(W.most, figureWidth(h - line));
    const abreast = Math.min(Math.max(PLACES, count), fits(Math.min(ROW_LEAST, tall)));
    return { row, places: PLACES, abreast, w: Math.min(tall, cut(abreast)) };
  }
  const least = across > W.wide ? W.most : W.least;
  const abreast = Math.max(2, Math.floor((across + FIGURE_APART) / (least + FIGURE_APART)));
  return { row, places: Math.ceil(Math.max(PLACES, count) / abreast) * abreast, abreast, w: Math.min(W.most, cut(abreast)) };
}

export function FriendsScreen() {
  const { t, tn } = useTranslation();
  const searchHint = useA11yHint(t("friends.searchA11yHint"));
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
  const { showNotification, notifyError } = useNotification();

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
  const held = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const releaseHold = useCallback(() => {
    if (held.current) clearTimeout(held.current.timer);
    held.current = null;
    setHeldId(null);
  }, []);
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
    held.current = { id: r.id, timer: setTimeout(commitDecline, Reading.notice) };
    setHeldId(r.id);
    showNotification({
      type: "game_info",
      title: t("friends.declinedTitle"),
      message: t("friends.declinedUndo"),
      duration: Reading.notice,
      onPress: () => {
        if (held.current?.id === r.id) releaseHold();
      },
    });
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

  const [adding, setAdding] = useState<boolean | null>(null);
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
  const { room, createRoom } = useOnlineRoom();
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
      });
      clearSearch();
      markStale(qc, [queryKey("friends/sent")]);
    } catch (e: unknown) {
      notifyError(serverErrorMessage(e, t("common.error")));
    }
    setAddLoading(false);
  }

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );
  // Whoever was asked is not asked again for a table opened from somewhere else.
  const inFront = useInFront();
  useEffect(() => {
    if (!inFront) wanted.current = null;
  }, [inFront]);

  // Asked here rather than at launch: the only notification the app sends is
  // an invite from someone on this screen, so this is where the permission
  // means something. Idempotent — it only prompts while the OS says the
  // question is still open.
  useEffect(() => {
    void registerForPush();
  }, []);

  const searchEmpty = !searchQuery.trim();
  const [showBlocked, setShowBlocked] = useState(false);
  const [about, setAbout] = useState<{ player: SearchResult; friend: boolean } | null>(null);
  const [step, setStep] = useState<PlayerStep | null>(null);
  function show(player: SearchResult, first: "menu" | "record") {
    setAbout({ player, friend: first === "record" });
    setStep(first);
  }
  const page = usePage();
  const text = useTextRoom();
  const offline = useDeviceOffline();

  const loading = lists.some((list) => list.isLoading);
  // Whoever invites stands there with the invitation, and not once more without it.
  const inviting = new Set(gameInvites.map(({ from }) => from));
  const others = friends.filter(({ username }) => !inviting.has(username));
  const friendNamed = new Map(friends.map((friend) => [friend.username, friend]));
  const count = (searchResult ? 1 : 0) + gameInvites.length + requests.length + others.length + sentRequests.length;
  // One failure for the page, whichever of its lists did not come.
  // Without a connection the title says so, and pressing "again" would change nothing.
  const failed = offline && count > 0 ? [] : lists.filter((list) => list.isError);
  const missing = failed.some((list) => list.data === undefined);
  const online = others.filter((friend) => onlineIds.has(friend.id));
  const { row, w, places, abreast } = figureSize(page, text, count, failed.length > 0 && !loading ? KEY_LINE_H : LINE_H);
  const nobody = !loading && count === 0;
  const field = adding ?? (nobody && failed.length === 0);
  // Gold is the most urgent thing there is to do here, and nothing else.
  const urgent = searchResult ? "add" : gameInvites.length > 0 ? "join" : requests.length > 0 ? "accept" : "invite";

  const error = failed.length > 0 && !loading && (
    <ErrorBlock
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

  const statusOf = (friend: (typeof friends)[number]) => (onlineIds.has(friend.id) ? t("friends.online") : t("friends.seenAgo", { time: relativeTime(friend.lastSeen, t, tn) }));
  const recordOf = (friend: (typeof friends)[number]) => ({ label: t("friendRecord.openA11yLabel", { username: friend.username, status: statusOf(friend) }), testID: "friend-row", onPress: () => show(friend, "record") });

  const figures = (
    <>
      {searchResult && (
        <FriendFigure key={searchResult.id} name={searchResult.username} w={w} open={{ label: t("playerMenu.openA11yLabel", { username: searchResult.username }), testID: "player-menu", onPress: () => show(searchResult, "menu") }}>
          <FrameKey
            label={t("friends.sendRequestA11yLabel", { username: searchResult.username })}
            words={t("friends.add")}
            disabled={addLoading}
            onPress={handleSendRequestToFound}
          />
        </FriendFigure>
      )}
      {gameInvites.map((invite) => {
        const friend = friendNamed.get(invite.from);
        return (
          <FriendFigure key={invite.roomCode} name={invite.from} w={w} words={t("friends.roomLabel", { code: invite.roomCode })} open={friend && recordOf(friend)}>
            <IconButton name="close-outline" label={t("friends.dismissInviteA11yLabel", { username: invite.from })} onPress={() => dismissGameInvite(invite.roomCode)} />
            <FrameKey plain={urgent !== "join"} label={t("friends.joinInviteA11yLabel", { username: invite.from })} words={t("friends.join")} onPress={() => acceptInvite(invite.roomCode)} />
          </FriendFigure>
        );
      })}
      {requests.map((r) => (
        <View key={r.id} testID="incoming-request">
          <FriendFigure name={r.username} w={w} words={t("friends.requestAge", { time: relativeTime(r.createdAt, t, tn) })}>
            <IconButton name="close-outline" label={t("friends.declineRequestA11yLabel", { username: r.username })} onPress={() => handleDecline(r)} />
            <FrameKey plain={urgent !== "accept"} label={t("friends.acceptRequestA11yLabel", { username: r.username })} words={t("friends.accept")} onPress={() => handleAccept(r.id)} />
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
            away={!here}
            words={here ? t("friends.online") : relativeTimeLine(friend.lastSeen, t, tn)}
            mark={here && <PresenceDot testID="friend-online-mark" size={ONLINE_DOT} online />}
            open={recordOf(friend)}
          >
            {here && <FrameKey plain={urgent !== "invite"} label={t("room.inviteA11yLabel", { username: friend.username })} words={t("room.invite")} onPress={() => invite(friend.id)} />}
          </FriendFigure>
        );
      })}
      {sentRequests.map((r) => (
        <FriendFigure key={r.id} name={r.username} w={w} away words={t("friends.awaitingSince", { time: relativeTime(r.createdAt, t, tn).replaceAll(" ", "\u00a0") })}>
          <FrameKey plain label={t("friends.cancelRequestA11yLabel", { username: r.username })} words={t("common.cancel")} onPress={() => cancelMutation.mutate(r.id)} />
        </FriendFigure>
      ))}
      {Array.from({ length: Math.max(0, places - count) }, (_, i) => (
        <View key={i} style={{ paddingTop: w * HAT }}>
          <FreePlace w={w} seat={(count + i) % PLACES} />
        </View>
      ))}
    </>
  );

  const blockedKey = blocked.length > 0 && <IconButton name="ellipsis-horizontal-outline" label={t("friends.sectionBlocked")} onPress={() => setShowBlocked(true)} />;
  const search = (
    <View style={styles.search}>
      <View style={styles.field}>
        <FormField icon="person-outline" refused={searchDone ? (searchError ?? undefined) : undefined}>
          <TextInput
            style={fieldStyles.input}
            value={searchQuery}
            onChangeText={(v) => {
              setSearchQuery(v);
              setSearchDone(false);
              setSearchResult(null);
              setSearchError(null);
            }}
            placeholder={t("friends.usernamePlaceholder")}
            placeholderTextColor={Colors.textMuted}
            autoFocus={adding === true}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={30}
            returnKeyType="search"
            accessibilityLabel={t("friends.searchByUsername")}
            {...searchHint.props}
            {...searchField}
          />
        </FormField>
        {searchHint.node}
      </View>
      <IconButton name="search" label={t("friends.searchButtonA11yLabel")} onPress={handleSearchUsername} disabled={searchLoading || searchEmpty} gold={!searchEmpty && !searchResult} />
      {count > 0 ? <IconButton name="close-outline" label={t("common.close")} onPress={() => openField(false)} /> : blockedKey}
    </View>
  );

  const keys = (
    <View style={styles.keys}>
      {blockedKey}
      <IconButton name="person-add" label={t("friends.sectionAddFriend")} onPress={() => openField(true)} />
    </View>
  );

  const line =
    acceptedInvite !== null ? <Note of="waiting">{t("onlineLobby.joiningInvite")}</Note>
    : searchDone && searchError ? <Text style={styles.wrong} {...a11yHidden()}>{searchError}</Text>
    : count > 0 ? error
    : null;

  return (
    <MenuLayout room="friends" open scrollable={!row} header={<ScreenHeader title={t("friends.title")} tabs={field ? search : undefined} right={field ? undefined : keys} />}>
      <A11yStatus
        nonce={searchNonce}
        label={!searchDone ? "" : searchResult ? t("friends.foundA11yLabel", { username: searchResult.username }) : (searchError ?? "")}
      />
      <View style={styles.line}>{line}</View>
      {loading && count === 0 ? (
        <LoadingBlock label={t("common.loading")}>
          <View style={styles.places}>{Array.from({ length: PLACES }, (_, seat) => <SunkPlace key={seat} w={w} />)}</View>
        </LoadingBlock>
      ) : nobody && error ? (
        <View style={styles.middle}>{error}</View>
      ) : nobody ? (
        <View style={styles.middle}><EmptyBlock title={t("friends.emptyFriendsTitle")} body={t("friends.emptyFriendsBody")} /></View>
      ) : row ? (
        <View style={styles.middle}>
          {count > abreast ? <PagedRow w={w} abreast={abreast} middle={w * (HAT + FRAME_TALL / 2)}>{figures}</PagedRow> : <View style={styles.places}>{figures}</View>}
        </View>
      ) : (
        <View style={[styles.places, styles.columns]}>{figures}</View>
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
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.places}>
              {blocked.map((b) => (
                <FriendFigure key={b.id} name={b.username} w={W.least} away>
                  <FrameKey plain label={t("friends.unblockA11yLabel", { username: b.username })} words={t("friends.unblock")} onPress={() => unblockMutation.mutate(b.id)} />
                </FriendFigure>
              ))}
            </ScrollView>
          </DialogCard>
        </View>
        <ModalBanner />
      </AppModal>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: LINE_H, alignItems: "center", justifyContent: "center" },
  wrong: { ...Type.body, fontSize: FontSize.md, color: Colors.text },
  search: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  field: { flex: 1 },
  keys: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  middle: { flex: 1, justifyContent: "center" },
  places: { flexGrow: 1, flexDirection: "row", justifyContent: "center", gap: FIGURE_APART },
  columns: { flexWrap: "wrap", rowGap: Spacing.lg },
});
