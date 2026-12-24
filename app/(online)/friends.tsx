import React, { useState, useCallback, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ActivityIndicator,
  AppState,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { uiFeedback } from "@/lib/device/feedback";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SectionLabel } from "@/components/SectionLabel";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { markStale, queryKey, useApi, type ApiKey, type ListRead, type Row } from "@/lib/queries";
import { useInvites, usePresence } from "@/context/SocketContext";
import { useNotification } from "@/context/NotificationContext";
import { useOnlineConnection, useServerError } from "@/context/onlineGameHooks";
import { ApiError, serverErrorMessage } from "@/lib/apiError";
import { api } from "@/lib/query-client";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { useIsLandscape } from "@/lib/device/orientation";
import { Colors, Font, IconSize, Menu, Spacing, FontSize, pressDim, Radius, Reading, TOUCH_TARGET_MIN, Type } from '@/lib/theme';
import { MenuLayout, takesSlack } from "@/components/MenuLayout";
import { MenuCard } from "@/components/MenuCard";
import { FormField, fieldStyles } from "@/components/FormField";
import { MenuButton } from "@/components/MenuButton";
import { Avatar } from "@/components/Avatar";
import { PresenceDot } from "@/components/PresenceDot";
import { ErrorBlock, EmptyBlock, LoadingBlock } from "@/components/StateBlock";
import { ListDivider, LIST_ROW_MIN_H } from "@/components/HistoryRow";
import { PlayerMenu } from "@/components/PlayerMenu";
import { useTranslation } from "@/lib/i18n";
import { relativeTime } from "@/lib/relativeTime";
import { registerForPush } from "@/lib/device/pushRegistration";
import { A11yStatus, a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";


interface SearchResult { id: string; username: string }

function SectionHeader({ title, count }: { title: string; count?: number }) {
  return (
    <View style={styles.sectionHeader}>
      <SectionLabel>{title}</SectionLabel>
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

  const [heldId, setHeldId] = useState<string | null>(null);
  const requestsQuery = useApi(queryKey("friends/requests"), { refetchOnWindowFocus: true });
  const sentQuery = useApi(queryKey("friends/sent"), { refetchOnWindowFocus: true });
  const requests = (requestsQuery.data ?? []).filter((r) => r.id !== heldId);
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

  function clearSearch() {
    setSearchQuery("");
    setSearchResult(null);
    setSearchDone(false);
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

  const searchEmpty = !searchQuery.trim();
  const isLandscape = useIsLandscape();

  return (
    <MenuLayout scrollable centered={false}>
      <ScreenHeader title={t("friends.title")} />

      {acceptedInvite !== null && (
        <View style={styles.joiningBanner}>
          <A11yStatus label={t("onlineLobby.joiningInvite")} role="alert" live="polite" />
          <ActivityIndicator size="small" color={Colors.accentText} {...a11yHidden()} />
          <Text style={styles.joiningBannerText} numberOfLines={1} {...a11yHidden()}>
            {t("onlineLobby.joiningInvite")}
          </Text>
        </View>
      )}

      <View style={isLandscape ? styles.columns : styles.contentWrapper}>
        <View style={isLandscape ? styles.wideColumn : undefined}>
          <SectionHeader title={t("friends.sectionAddFriend")} />
          <MenuCard style={styles.section}>
            <View style={styles.searchBody}>
              <View style={styles.inputRow}>
                <View style={styles.inputField}>
                  <FormField icon="person-outline">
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
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={30}
                      returnKeyType="search"
                      accessibilityLabel={t("friends.searchByUsername")}
                      {...searchHint.props}
                      {...searchField}
                    />
                  </FormField>
                </View>
                {searchHint.node}
                <Pressable
                  onPress={handleSearchUsername}
                  disabled={searchLoading || searchEmpty}
                  style={pressDim(styles.searchBtn, searchEmpty && styles.searchBtnIdle)}
                  accessibilityLabel={t("friends.searchButtonA11yLabel")}
                  {...a11yState({ role: "button", disabled: searchLoading || searchEmpty })}
                >
                  {searchLoading ? (
                    <ActivityIndicator color={Colors.actionInk} size="small" />
                  ) : (
                    <Ionicons name="search" size={IconSize.m} color={searchEmpty ? Colors.textMuted : Colors.actionInk} {...a11yHidden()} />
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
                <View style={[styles.row, styles.searchResult]}>
                  <Avatar name={searchResult.username} size="lg" />
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName} numberOfLines={1}>{searchResult.username}</Text>
                  </View>
                  <PlayerMenu player={searchResult} onBlocked={clearSearch} />
                  <Pressable
                    onPress={handleSendRequestToFound}
                    disabled={addLoading}
                    style={pressDim(styles.iconBtn)}
                    accessibilityRole="button"
                    accessibilityLabel={t("friends.sendRequestA11yLabel", { username: searchResult.username })}
                  >
                    <View style={[styles.disc, styles.discGold]}>
                      {addLoading ? (
                        <ActivityIndicator color={Colors.actionInk} size="small" />
                      ) : (
                        <Ionicons name="person-add" size={IconSize.m} color={Colors.actionInk} {...a11yHidden()} />
                      )}
                    </View>
                  </Pressable>
                </View>
              )}

              {searchDone && searchError && (
                <View style={styles.searchErrorRow} {...a11yHidden()}>
                  <Ionicons name="alert-circle-outline" size={IconSize.m} color={Colors.dangerDim} {...a11yHidden()} />
                  <Text style={styles.searchErrorText}>{searchError}</Text>
                </View>
              )}
            </View>
          </MenuCard>

          <SectionHeader
            title={t("friends.sectionFriends")}
            count={friends.length > 0 ? friends.length : undefined}
          />
          <MenuCard padding="sm" style={styles.section}>
            <View style={styles.band}>
              {friendsLoading && <LoadingBlock label={t("common.loading")} />}
              {!friendsLoading && friendsErrored && (
                <ErrorBlock
                  stale={friendsData !== undefined}
                  title={t("friends.loadErrorTitle")}
                  retry={{ label: t("common.retry"), a11yLabel: t("friends.loadRetryA11yLabel"), onPress: () => refetchFriends() }}
                />
              )}
              {!friendsLoading && !friendsErrored && friends.length === 0 && (
                <EmptyBlock title={t("friends.emptyFriendsTitle")} body={t("friends.emptyFriendsBody")} />
              )}
              {friends.map((item, i) => {
                const isOnline = onlineIds.has(item.id);
                const statusText = isOnline ? t("friends.online") : t("friends.seenAgo", { time: relativeTime(item.lastSeen, t, tn) });
                return (
                  <React.Fragment key={item.id}>
                    {i > 0 && <ListDivider />}
                    <View style={styles.row}>
                      <PlayerMenu
                        player={item}
                        onRemoveFriend={() => removeMutation.mutate(item.id)}
                        friendRow={{
                          a11yLabel: t("friendRecord.openA11yLabel", { username: item.username, status: statusText }),
                          face: (
                            <>
                              <Avatar name={item.username} size="lg" />
                              <View style={styles.rowInfo}>
                                <Text style={styles.rowName} numberOfLines={1}>{item.username}</Text>
                                <View style={styles.rowStatus}>
                                  {isOnline && <PresenceDot testID="friend-online-mark" size={ONLINE_DOT} online />}
                                  <Text style={[styles.rowSub, isOnline && styles.rowSubOnline]} numberOfLines={1}>
                                    {statusText}
                                  </Text>
                                </View>
                              </View>
                            </>
                          ),
                        }}
                      />
                    </View>
                  </React.Fragment>
                );
              })}
            </View>
          </MenuCard>
        </View>

        <View style={isLandscape ? styles.column : undefined}>
          {gameInvites.length > 0 && (
            <>
              <SectionHeader title={t("friends.sectionGameInvites")} count={gameInvites.length} />
              <MenuCard padding="sm" style={styles.section}>
                <View style={styles.band}>
                  {gameInvites.map((invite, i) => (
                    <React.Fragment key={invite.roomCode}>
                      {i > 0 && <ListDivider />}
                      <View style={styles.row}>
                        <Avatar name={invite.from} size="lg" />
                        <View style={styles.rowInfo}>
                          <Text style={styles.rowName} numberOfLines={1}>{invite.from}</Text>
                          <Text style={styles.rowSub} numberOfLines={1}>{t("friends.roomLabel", { code: invite.roomCode })}</Text>
                        </View>
                        <Pressable
                          onPress={() => dismissGameInvite(invite.roomCode)}
                          style={pressDim(styles.iconBtn)}
                          accessibilityRole="button"
                          accessibilityLabel={t("friends.dismissInviteA11yLabel", { username: invite.from })}
                        >
                          <View style={styles.disc}>
                            <Ionicons name="close-outline" size={IconSize.m} color={Colors.textSecondary} {...a11yHidden()} />
                          </View>
                        </Pressable>
                        <MenuButton
                          label={t("friends.join")}
                          onPress={() => acceptInvite(invite.roomCode)}
                          haptic="medium"
                          size="sm"
                          fullWidth={false}
                          style={styles.rowPill}
                          accessibilityLabel={t("friends.joinInviteA11yLabel", { username: invite.from })}
                        />
                      </View>
                    </React.Fragment>
                  ))}
                </View>
              </MenuCard>
            </>
          )}

          {/* Always rendered, in both directions: a request that only has a home
              once it exists is a place nobody can find before they need it.

              The count is everything in the section, both ways, like the friends
              count above it. Only the home button's badge is a task counter, and
              that one reads incoming alone — a request you sent is not a task
              you owe. */}
          <SectionHeader
            title={t("friends.sectionPending")}
            count={pendingCount > 0 ? pendingCount : undefined}
          />
          <MenuCard padding="sm" style={styles.section}>
            <View style={styles.band}>
              {pendingLoading && <LoadingBlock label={t("common.loading")} />}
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
                <Text style={styles.nothing}>{t("friends.emptyPendingTitle")}</Text>
              )}
              {requests.length > 0 && (
                <>
                  <GroupLabel text={t("friends.pendingIncoming")} />
                  {requests.map((r, i) => (
                    <React.Fragment key={r.id}>
                      {i > 0 && <ListDivider />}
                      <View style={styles.requestRow} testID="incoming-request">
                        <View style={styles.row}>
                          <Avatar name={r.username} size="lg" />
                          <View style={styles.rowInfo}>
                            <Text style={styles.rowName} numberOfLines={1}>{r.username}</Text>
                            <Text style={styles.rowSub} numberOfLines={1}>
                              {t("friends.requestAge", { time: relativeTime(r.createdAt, t, tn) })}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.requestActions}>
                          <MenuButton
                            label={t("friends.decline")}
                            onPress={() => handleDecline(r)}
                            variant="secondary"
                            size="sm"
                            fullWidth={false}
                            style={styles.requestBtn}
                            accessibilityLabel={t("friends.declineRequestA11yLabel", { username: r.username })}
                          />
                          <MenuButton
                            label={t("friends.accept")}
                            onPress={() => handleAccept(r.id)}
                            size="sm"
                            fullWidth={false}
                            style={styles.requestBtn}
                            accessibilityLabel={t("friends.acceptRequestA11yLabel", { username: r.username })}
                          />
                        </View>
                      </View>
                    </React.Fragment>
                  ))}
                </>
              )}

              {sentRequests.length > 0 && (
                <>
                  <GroupLabel text={t("friends.pendingOutgoing")} />
                  {sentRequests.map((r, i) => (
                    <React.Fragment key={r.id}>
                      {i > 0 && <ListDivider />}
                      <View style={styles.row}>
                        <Avatar name={r.username} size="lg" />
                        <View style={styles.rowInfo}>
                          <Text style={styles.rowName} numberOfLines={1}>{r.username}</Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {t("friends.awaitingSince", { time: relativeTime(r.createdAt, t, tn) })}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => cancelMutation.mutate(r.id)}
                          style={pressDim(styles.iconBtn)}
                          accessibilityRole="button"
                          accessibilityLabel={t("friends.cancelRequestA11yLabel", { username: r.username })}
                        >
                          <View style={styles.disc}>
                            <Ionicons name="close-outline" size={IconSize.m} color={Colors.textSecondary} {...a11yHidden()} />
                          </View>
                        </Pressable>
                      </View>
                    </React.Fragment>
                  ))}
                </>
              )}
            </View>
          </MenuCard>

          {/* Only once there is someone to unblock. */}
          {blocked.length > 0 && (
            <>
              <SectionHeader title={t("friends.sectionBlocked")} count={blocked.length} />
              <MenuCard padding="sm" style={styles.section}>
                <View style={styles.band}>
                  {blocked.map((b, i) => (
                    <React.Fragment key={b.id}>
                      {i > 0 && <ListDivider />}
                      <View style={styles.row}>
                        <Avatar name={b.username} size="lg" />
                        <View style={styles.rowInfo}>
                          <Text style={styles.rowName} numberOfLines={1}>{b.username}</Text>
                        </View>
                        <MenuButton
                          label={t("friends.unblock")}
                          onPress={() => unblockMutation.mutate(b.id)}
                          variant="secondary"
                          size="sm"
                          fullWidth={false}
                          style={styles.rowPill}
                          accessibilityLabel={t("friends.unblockA11yLabel", { username: b.username })}
                        />
                      </View>
                    </React.Fragment>
                  ))}
                </View>
              </MenuCard>
            </>
          )}
        </View>
      </View>
    </MenuLayout>
  );
}

const ONLINE_DOT = 6;
/** An action's visible disc, seated inside its 44pt target. */
const ACTION_DISC = 36;
const COUNT_MIN_W = 22;
const REQUEST_BTN_MIN_W = 112;

const styles = StyleSheet.create({
  joiningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.fill,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  joiningBannerText: {
    ...Type.body,
    color: Colors.accentText,
    flex: 1,
  },
  contentWrapper: takesSlack,
  columns: { ...takesSlack, flexDirection: "row", gap: Spacing.lg },
  wideColumn: { flex: 6 },
  column: { flex: 5 },
  section: { marginBottom: Spacing.md },
  band: { paddingHorizontal: Spacing.xs },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingLeft: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  badge: {
    minWidth: COUNT_MIN_W,
    alignItems: "center",
    backgroundColor: Colors.fillStrong,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.slim,
    paddingVertical: Spacing.xxs,
  },
  badgeText: {
    fontFamily: Font.title,
    fontSize: FontSize.xs,
    color: Colors.accentText,
    fontVariant: ["tabular-nums"],
  },
  groupLabel: {
    ...Type.caption,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xxs,
  },

  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: LIST_ROW_MIN_H,
    gap: Spacing.cosy,
  },
  rowInfo: { flex: 1, gap: Spacing.xxs },
  rowName: { ...Type.bodyStrong, fontSize: FontSize.md },
  rowStatus: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  nothing: { ...Type.body, color: Colors.textMuted, paddingVertical: Spacing.sm },
  requestRow: { paddingVertical: Spacing.xs, gap: Spacing.xs },
  requestActions: { flexDirection: "row", justifyContent: "flex-end", gap: Spacing.sm },
  requestBtn: { minWidth: REQUEST_BTN_MIN_W },
  rowSub: { ...Type.caption, flexShrink: 1 },
  rowSubOnline: { color: Colors.success },
  rowPill: { paddingHorizontal: Spacing.md },

  iconBtn: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: "center", justifyContent: "center" },
  disc: {
    width: ACTION_DISC,
    height: ACTION_DISC,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Menu.wellEdge,
    backgroundColor: Menu.well,
    alignItems: "center",
    justifyContent: "center",
  },
  discGold: { backgroundColor: Colors.action, borderColor: Colors.action },

  searchBody: { gap: Spacing.sm },
  inputRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  inputField: { flex: 1 },
  searchBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.action,
    borderRadius: Radius.full,
  },
  searchBtnIdle: {
    backgroundColor: Menu.well,
    borderWidth: 1,
    borderColor: Menu.wellEdge,
  },
  searchResult: {
    backgroundColor: Menu.well,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Menu.wellEdge,
    paddingLeft: Spacing.sm,
  },
  searchErrorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.slim,
  },
  searchErrorText: {
    ...Type.caption,
    color: Colors.textSecondary,
  },
});
