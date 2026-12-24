import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { AppModal } from "@/components/AppModal";
import { ModalBanner } from "@/components/ModalBanner";
import { Avatar } from "@/components/Avatar";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { Slab } from "@/components/parts/Slab";
import { RoomKindNote } from "@/components/RoomKindNote";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { Toggle } from "@/components/Toggle";
import { useInvites, usePresence } from "@/context/SocketContext";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { queryKey, useApi } from "@/lib/queries";
import { Colors, Enamel, Font, FontSize, IconSize, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import type { FriendInfo } from "@/shared/http";

const SHEET_W = 460;
/** Of the window's height, for the friends: the title and the switch keep the rest. */
const LIST_SHARE = 0.42;

function OnlineFriends({
  roomCode,
  playerUserIds,
}: {
  roomCode: string;
  playerUserIds: string[];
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

  const onlineFriends = (friendsData ?? []).filter((f) => onlineIds.has(f.id));
  const invitable = onlineFriends.filter((f) => !playerUserIds.includes(f.id));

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

  const ROW_H = TOUCH_TARGET_MIN;

  return (
    <View>
      {!isLoading && isError && (
        <ErrorBlock
          stale={friendsData !== undefined}
          title={t("friends.loadErrorTitle")}
          retry={{ label: t("common.retry"), a11yLabel: t("friends.loadRetryA11yLabel"), onPress: () => refetch() }}
        />
      )}
      {isLoading ? (
        <LoadingBlock label={t("common.loading")} />
      ) : isError && friendsData === undefined ? null : invitable.length === 0 ? (
        <View style={inviteStyles.emptyContainer}>
          <Ionicons name="people-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
          <Text style={inviteStyles.emptyText}>
            {t(onlineFriends.length > 0 ? "room.friendsAllHere" : "room.noFriendsOnline")}
          </Text>
        </View>
      ) : (
        <View style={inviteStyles.list}>
          {invitable.map((friend) => {
            const sent = sentIds.has(friend.id);
            return (
                              <Pressable
                  key={friend.id}
                  onPress={() => handleInvite(friend)}
                  disabled={sent || sendingIds.has(friend.id)}
                  style={({ pressed }) => [
                    inviteStyles.row,
                    { minHeight: ROW_H },
                    pressed && { opacity: 0.8 },
                  ]}
                  accessibilityLabel={sent ? t("room.inviteSentA11yLabel", { username: friend.username }) : t("room.inviteA11yLabel", { username: friend.username })}
                  {...a11yState({ role: "button", disabled: sent || sendingIds.has(friend.id) })}
                >
                  <Avatar name={friend.username} size="md" />
                  <Text style={inviteStyles.friendName} numberOfLines={1} {...a11yHidden()}>
                    {friend.username}
                  </Text>
                  {sent ? (
                    <Ionicons name="checkmark-circle-outline" size={IconSize.m} color={Colors.success} {...a11yHidden()} />
                  ) : (
                    <Slab style={inviteStyles.key}>
                      <Text style={inviteStyles.keyText} {...a11yHidden()}>{t("room.invite")}</Text>
                    </Slab>
                  )}
                </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Who may sit in the empty places: a friend who is asked, or anybody. */
export function InviteSheet({
  open,
  onClose,
  roomCode,
  playerUserIds,
  matchmaking,
}: {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  playerUserIds: string[];
  /** The host's to open and to close; for everybody else there is no switch. */
  matchmaking: { open: boolean; onChange: (open: boolean) => void; disabled: boolean } | null;
}) {
  const { t } = useTranslation();
  const { height } = useOrientedWindow();
  const title = t("room.inviteFriendsTitle");
  return (
    <AppModal visible={open} onRequestClose={onClose} onBackdropPress={onClose} accessibilityLabel={title}>
      <View style={dialogBackdrop} pointerEvents="box-none">
        {open && (
          <DialogCard title={title} close={{ label: t("common.close"), onPress: onClose }} style={styles.card}>
            <ScrollView style={{ maxHeight: height * LIST_SHARE }} showsVerticalScrollIndicator={false}>
              <OnlineFriends roomCode={roomCode} playerUserIds={playerUserIds} />
            </ScrollView>
            {matchmaking && (
              <View style={styles.row}>
                <View style={styles.words}>
                  <Text style={styles.label}>{t("room.fillWithMatchmakingLabel")}</Text>
                  <RoomKindNote visibility={matchmaking.open ? "public" : "private"} />
                </View>
                <Toggle
                  value={matchmaking.open}
                  onValueChange={matchmaking.onChange}
                  a11yLabel={t("room.fillWithMatchmakingA11yLabel")}
                  a11yHint={t("room.fillWithMatchmakingA11yHint")}
                  disabled={matchmaking.disabled}
                />
              </View>
            )}
          </DialogCard>
        )}
      </View>
      <ModalBanner />
    </AppModal>
  );
}

const styles = StyleSheet.create({
  card: { maxWidth: SHEET_W },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  words: { flex: 1, alignItems: "flex-start", gap: Spacing.xxs },
  label: { fontFamily: Font.title, fontSize: FontSize.md, color: Enamel.slab.ink },
});

const inviteStyles = StyleSheet.create({
  list: { gap: Spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy },
  friendName: { flex: 1, fontFamily: Font.title, fontSize: FontSize.md, color: Enamel.slab.ink },
  key: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.snug },
  keyText: { fontFamily: Font.title, fontSize: FontSize.sm, color: Enamel.slab.ink },
  emptyContainer: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, minHeight: TOUCH_TARGET_MIN },
  emptyText: { ...Type.body, color: Colors.textMuted, flexShrink: 1 },
});
