import React, { useState, useCallback, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { uiFeedback } from "@/lib/device/feedback";
import { ScreenHeader } from "@/components/ScreenHeader";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { markStale, queryKey, useApi, type ApiKey, type ListRead, type Row } from "@/lib/queries";
import { useInvites, usePresence } from "@/context/SocketContext";
import { useNotification } from "@/context/NotificationContext";
import { useOnlineConnection, useServerError } from "@/context/onlineGameHooks";
import { ApiError, serverErrorMessage } from "@/lib/apiError";
import { api } from "@/lib/query-client";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { Colors, Spacing, FontSize, Radius, TOUCH_TARGET_MIN, Type } from '@/lib/theme';
import { MenuLayout, takesSlack } from "@/components/MenuLayout";
import { Avatar } from "@/components/Avatar";
import { ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { PlayerMenu } from "@/components/PlayerMenu";
import { useTranslation } from "@/lib/i18n";
import { relativeTime } from "@/lib/relativeTime";
import { registerForPush } from "@/lib/device/pushRegistration";
import { A11yStatus, a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import type { FriendInfo } from "@/shared/http";


interface SearchResult { id: string; username: string }

function SectionHeader({ title, count }: { title: string; count?: number }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
      {count !== undefined && (
        <View style={styles.badge} testID="section-count">
          <Text style={styles.badgeText}>{count}</Text>
        </View>
      )}
    </View>
  );
}

/** The direction inside PENDING. Quieter than a section, and never a count. */
function GroupLabel({ text }: { text: string }) {
  return <Text style={styles.groupLabel} accessibilityRole="header">{text}</Text>;
}

export default function FriendsScreen() {
  const { t, tn } = useTranslation();
  const searchHint = useA11yHint(t("friends.searchA11yHint"));
  const { onlineIds, refresh } = usePresence();
  const {
    invites: gameInvites,
    dismiss: dismissGameInvite,
    accept: acceptInvite,
    accepted: acceptedInvite,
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
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const { showNotification, notifyError } = useNotification();

  useEffect(() => {
    if (joinError) {
      notifyError(joinError.text);
      clearError(joinError.seq);
    }
  }, [joinError, clearError, notifyError]);

  const {
    data: friendsData,
    isLoading: friendsLoading,
    isError: friendsErrored,
    refetch: refetchFriends,
  } = useApi(queryKey("friends"), { refetchOnWindowFocus: true });
  const friends = friendsData ?? [];

  const requestsQuery = useApi(queryKey("friends/requests"), { refetchOnWindowFocus: true });
  const sentQuery = useApi(queryKey("friends/sent"), { refetchOnWindowFocus: true });
  const requests = requestsQuery.data ?? [];
  const sentRequests = sentQuery.data ?? [];
  const pendingLoading = requestsQuery.isLoading || sentQuery.isLoading;
  const pendingErrored = requestsQuery.isError || sentQuery.isError;
  const pendingStale = [requestsQuery, sentQuery].filter((q) => q.isError).every((q) => q.data !== undefined);

  const pendingCount = requests.length + sentRequests.length;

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
    ...dropRow(queryKey("friends/requests")),
    onSuccess: () => markStale(qc, [queryKey("friends/requests")]),
  });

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

  function clearSearch() {
    setSearchQuery("");
    setSearchResult(null);
    setSearchDone(false);
  }

  function handleRemoveFriend(friend: FriendInfo) {
    setConfirming({
      title: t("friends.removeConfirmTitle"),
      body: t("friends.removeConfirmBody", { username: friend.username }),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("friends.removeConfirmConfirm"),
      destructive: true,
      onConfirm: () => removeMutation.mutate(friend.id),
    });
  }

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

  // Asked here rather than at launch: the only notification the app sends is
  // an invite from someone on this screen, so this is where the permission
  // means something. Idempotent — it only prompts while the OS says the
  // question is still open.
  useEffect(() => {
    void registerForPush();
  }, []);

  function handleJoinGameInvite(roomCode: string) {
    uiFeedback("medium");
    acceptInvite(roomCode);
  }

  return (
    <MenuLayout scrollable centered={false}>
      <ScreenHeader title={t("friends.title")} />

      {acceptedInvite !== null && (
        <View style={styles.joiningBanner}>
          <A11yStatus label={t("onlineLobby.joiningInvite")} role="alert" live="polite" />
          <ActivityIndicator size="small" color={Colors.gold} {...a11yHidden()} />
          <Text style={styles.joiningBannerText} numberOfLines={1} {...a11yHidden()}>
            {t("onlineLobby.joiningInvite")}
          </Text>
        </View>
      )}

      <View style={styles.contentWrapper}>
        {/* ── SECTION 1: Aggiungi Amico ── */}
        <SectionHeader title={t("friends.sectionAddFriend")} />

        {/* Username search */}
        <View style={styles.inputCard}>
          <Text style={styles.inputCardLabel}>{t("friends.searchByUsername")}</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={searchQuery}
              onChangeText={(v) => {
                setSearchQuery(v);
                setSearchDone(false);
                setSearchResult(null);
                setSearchError(null);
              }}
              placeholder={t("friends.usernamePlaceholder")}
              placeholderTextColor={Colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
              returnKeyType="search"
              accessibilityLabel={t("friends.searchA11yLabel")}
              {...searchHint.props}
              {...searchField}
            />
            {searchHint.node}
            <Pressable
              onPress={handleSearchUsername}
              disabled={searchLoading || !searchQuery.trim()}
              style={({ pressed }) => [styles.addBtn, pressed && { opacity: 0.85 }, (!searchQuery.trim()) && styles.addBtnDim]}
              accessibilityLabel={t("friends.searchButtonA11yLabel")}
              {...a11yState({ role: "button", disabled: searchLoading || !searchQuery.trim() })}
            >
              {searchLoading ? (
                <ActivityIndicator color={Colors.bgCard} size="small" />
              ) : (
                <Ionicons name="search" size={18} color={(!searchQuery.trim()) ? Colors.textMuted : Colors.bgCard} {...a11yHidden()} />
              )}
            </Pressable>
          </View>

          <A11yStatus
            nonce={searchNonce}
            label={
              !searchDone
                ? ""
                : searchResult
                  ? t("friends.foundA11yLabel", { username: searchResult.username })
                  : (searchError ?? "")
            }
          />
          {searchDone && searchResult && (
            <View style={styles.searchResultCard}>
              <Avatar name={searchResult.username} />
              <View style={styles.rowInfo}>
                <Text style={styles.rowName}>{searchResult.username}</Text>
              </View>
              <PlayerMenu player={searchResult} onBlocked={clearSearch} />
              <Pressable
                onPress={handleSendRequestToFound}
                disabled={addLoading}
                style={styles.sendBtn}
                accessibilityRole="button"
                accessibilityLabel={t("friends.sendRequestA11yLabel", { username: searchResult.username })}
              >
                {addLoading ? (
                  <ActivityIndicator color={Colors.bgCard} size="small" />
                ) : (
                  <Ionicons name="person-add" size={16} color={Colors.bgCard} {...a11yHidden()} />
                )}
              </Pressable>
            </View>
          )}

          {searchDone && searchError && (
            <View style={styles.searchErrorRow} {...a11yHidden()}>
              <Ionicons name="alert-circle-outline" size={14} color={Colors.textMuted} {...a11yHidden()} />
              <Text style={styles.searchErrorText}>{searchError}</Text>
            </View>
          )}
        </View>
        {/* ── SECTION 2: Amici ── */}
        <SectionHeader
          title={t("friends.sectionFriends")}
          count={friends.length > 0 ? friends.length : undefined}
        />
        <View style={[styles.bandSurface, styles.band, styles.friendsBand]}>
        {friendsLoading && (
          <ActivityIndicator
            color={Colors.gold}
            style={{ marginVertical: Spacing.md }}
            accessibilityLabel={t("common.loading")}
          />
        )}
        {!friendsLoading && friendsErrored && (
          <ErrorBlock
            stale={friendsData !== undefined}
            title={t("friends.loadErrorTitle")}
            retry={{ label: t("common.retry"), a11yLabel: t("friends.loadRetryA11yLabel"), onPress: () => refetchFriends() }}
          />
        )}
        {!friendsLoading && !friendsErrored && friends.length === 0 && (
          <EmptyBlock icon="people-outline" title={t("friends.emptyFriends")} />
        )}
        {friends.length > 0 && (
          <View style={styles.listBlock}>
            {friends.map(item => {
              const isOnline = onlineIds.has(item.id);
              const statusText = isOnline ? t("friends.online") : t("friends.seenAgo", { time: relativeTime(item.lastSeen, t, tn) });
              // Not grouped: the row holds a control of its own, and
              // `accessible` would make it a leaf on iOS with that control
              // sealed inside.
              return (
                <View key={item.id} style={styles.row}>
                  <Avatar name={item.username} size="lg" online={isOnline} />
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{item.username}</Text>
                    <Text style={[styles.rowSub, isOnline && { color: Colors.success }]}>
                      {statusText}
                    </Text>
                  </View>
                  <PlayerMenu player={item} />
                  <Pressable
                    onPress={() => handleRemoveFriend(item)}
                    style={styles.iconBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t("friends.removeA11yLabel", { username: item.username })}
                    hitSlop={Spacing.cosy}
                  >
                    <Ionicons name="person-remove-outline" size={16} color={Colors.textMuted} {...a11yHidden()} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
        </View>

        {/* ── SECTION 3: Inviti a Giocare ── */}
        {gameInvites.length > 0 && (
          <>
            <SectionHeader title={t("friends.sectionGameInvites")} count={gameInvites.length} />
            <View style={[styles.bandSurface, styles.listBlock]}>
              {gameInvites.map((invite) => (
                <View key={invite.roomCode} style={styles.row}>
                  <Avatar name={invite.from} size="lg" online />
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{invite.from}</Text>
                    <Text style={styles.rowSub}>{t("friends.roomLabel", { code: invite.roomCode })}</Text>
                  </View>
                  <View style={styles.actionRow}>
                    <Pressable
                      onPress={() => dismissGameInvite(invite.roomCode)}
                      style={styles.iconBtn}
                      accessibilityRole="button"
                      accessibilityLabel={t("friends.dismissInviteA11yLabel", { username: invite.from })}
                    >
                      <View style={styles.declineBtn}>
                        <Ionicons name="close" size={16} color={Colors.textMuted} {...a11yHidden()} />
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => handleJoinGameInvite(invite.roomCode)}
                      style={styles.joinBtn}
                      accessibilityRole="button"
                      accessibilityLabel={t("friends.joinInviteA11yLabel", { username: invite.from })}
                    >
                      <Text style={styles.joinBtnText} {...a11yHidden()}>{t("friends.join")}</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}

        {/* ── SECTION 4: In Sospeso ──
            Always rendered, in both directions: a request that only has a home
            once it exists is a place nobody can find before they need it.

            The count is everything in the section, both ways, like the friends
            count above it. Only the home button's badge is a task counter, and
            that one reads incoming alone — a request you sent is not a task
            you owe. */}
        <SectionHeader
          title={t("friends.sectionPending")}
          count={pendingCount > 0 ? pendingCount : undefined}
        />
        <View style={[styles.bandSurface, styles.band]}>
        {pendingLoading && (
          <ActivityIndicator
            color={Colors.gold}
            style={{ marginVertical: Spacing.md }}
            accessibilityLabel={t("common.loading")}
          />
        )}
        {!pendingLoading && pendingErrored && (
          <ErrorBlock
            stale={pendingStale}
            title={t("friends.pendingLoadErrorTitle")}
            retry={{
              label: t("common.retry"),
              a11yLabel: t("friends.pendingLoadRetryA11yLabel"),
              onPress: () => { requestsQuery.refetch(); sentQuery.refetch(); },
            }}
          />
        )}
        {!pendingLoading && !pendingErrored && requests.length === 0 && sentRequests.length === 0 && (
          <EmptyBlock icon="hourglass-outline" title={t("friends.emptyPending")} />
        )}
        {requests.length > 0 && (
          <>
            <GroupLabel text={t("friends.pendingIncoming")} />
            <View style={styles.listBlock}>
              {requests.map(r => (
                <View key={r.id} style={styles.row}>
                  <Avatar name={r.username} />
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{r.username}</Text>
                  </View>
                  <View style={styles.actionRow}>
                    <PlayerMenu player={{ id: r.userId, username: r.username }} />
                    <Pressable
                      onPress={() => declineMutation.mutate(r.id)}
                      style={styles.iconBtn}
                      accessibilityRole="button"
                      accessibilityLabel={t("friends.declineRequestA11yLabel", { username: r.username })}
                    >
                      <View style={styles.declineBtn}>
                        <Ionicons name="close" size={16} color={Colors.textMuted} {...a11yHidden()} />
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => acceptMutation.mutate(r.id)}
                      style={styles.iconBtn}
                      accessibilityRole="button"
                      accessibilityLabel={t("friends.acceptRequestA11yLabel", { username: r.username })}
                    >
                      <View style={styles.acceptBtn}>
                        <Ionicons name="checkmark" size={16} color={Colors.bgCard} {...a11yHidden()} />
                      </View>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}

        {sentRequests.length > 0 && (
          <>
            <GroupLabel text={t("friends.pendingOutgoing")} />
            <View style={styles.listBlock}>
              {sentRequests.map(r => (
                <View key={r.id} style={styles.row}>
                  <Avatar name={r.username} />
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{r.username}</Text>
                    <Text style={styles.rowSub}>
                      {t("friends.awaitingSince", { time: relativeTime(r.createdAt, t, tn) })}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => cancelMutation.mutate(r.id)}
                    style={styles.iconBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t("friends.cancelRequestA11yLabel", { username: r.username })}
                    hitSlop={Spacing.cosy}
                  >
                    <Ionicons name="close-circle-outline" size={18} color={Colors.textMuted} {...a11yHidden()} />
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}
        </View>

        {/* ── SECTION 5: Bloccati ── only once there is someone to unblock. */}
        {blocked.length > 0 && (
          <>
            <SectionHeader title={t("friends.sectionBlocked")} count={blocked.length} />
            <View style={[styles.bandSurface, styles.listBlock]}>
              {blocked.map((b) => (
                <View key={b.id} style={styles.row}>
                  <Avatar name={b.username} />
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName}>{b.username}</Text>
                  </View>
                  <Pressable
                    onPress={() => unblockMutation.mutate(b.id)}
                    style={styles.unblockBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t("friends.unblockA11yLabel", { username: b.username })}
                  >
                    <Text style={styles.unblockText} {...a11yHidden()}>{t("friends.unblock")}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}

      </View>

      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  joiningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.goldGhost,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  joiningBannerText: {
    ...Type.body,
    color: Colors.gold,
    flex: 1,
  },
  contentWrapper: {
    ...takesSlack,
    gap: Spacing.sm,
  },
  // A band with nothing in it has to read as a region waiting to be filled; an
  // empty state centred on the backdrop reads as a screen with a hole in it.
  // `bgCard` rather than the rows' own `bgSurface`, which would leave every
  // row dissolved into the band it sits in with a tenth-alpha outline as the
  // only thing between them.
  bandSurface: {
    gap: Spacing.sm,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
  },
  // The two lists are what grows with the account, so they are what takes a
  // tall window's spare height — two shares to friends, one to pending.
  band: { ...takesSlack, justifyContent: "center" },
  friendsBand: { flexGrow: 2 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  sectionTitle: {
    ...Type.label,
    fontSize: FontSize.xs,
    letterSpacing: 2,
  },
  badge: {
    backgroundColor: Colors.bgSurface,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.slim,
    paddingVertical: Spacing.xxs,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  badgeText: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
  },

  groupLabel: {
    ...Type.caption,
    letterSpacing: 1.5,
    marginTop: Spacing.xs,
  },

  listBlock: { gap: Spacing.sm },

  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.bgSurface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.cosy,
    gap: Spacing.cosy,
    minHeight: TOUCH_TARGET_MIN,
  },
  rowInfo: { flex: 1, gap: Spacing.xxs },
  rowName: { ...Type.bodyStrong },
  rowSub: { ...Type.caption },

  iconBtn: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: "center", justifyContent: "center" },

  actionRow: { flexDirection: "row" },
  declineBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  acceptBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: Colors.success,
    alignItems: "center",
    justifyContent: "center",
  },
  joinBtn: {
    minHeight: TOUCH_TARGET_MIN,
    minWidth: TOUCH_TARGET_MIN,
    borderRadius: Radius.sm,
    backgroundColor: Colors.gold,
    paddingHorizontal: Spacing.wide,
    alignItems: "center",
    justifyContent: "center",
  },
  joinBtnText: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.sm,
    color: Colors.bgCard,
  },
  unblockBtn: {
    minHeight: TOUCH_TARGET_MIN,
    minWidth: TOUCH_TARGET_MIN,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.wide,
    alignItems: "center",
    justifyContent: "center",
  },
  unblockText: {
    ...Type.bodyStrong,
    color: Colors.textSecondary,
  },

  inputCard: {
    backgroundColor: Colors.bgSurface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.snug,
  },
  inputCardLabel: {
    ...Type.caption,
    letterSpacing: 1.5,
  },
  inputRow: { flexDirection: "row", gap: Spacing.snug },
  input: {
    flex: 1,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
    fontFamily: "Inter_400Regular",
    fontSize: FontSize.md,
    minHeight: TOUCH_TARGET_MIN,
    paddingVertical: Spacing.cosy,
    paddingHorizontal: Spacing.wide,
  },
  addBtn: {
    width: 48,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.gold,
    borderRadius: Radius.sm,
  },
  addBtnDim: {
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sendBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    borderRadius: Radius.full,
    backgroundColor: Colors.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  searchResultCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    padding: Spacing.snug,
    gap: Spacing.snug,
  },
  searchErrorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.slim,
  },
  searchErrorText: {
    ...Type.caption,
  },
});
