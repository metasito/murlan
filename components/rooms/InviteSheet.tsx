import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { AppModal } from "@/components/AppModal";
import { ModalBanner } from "@/components/ModalBanner";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { FIGURE_APART, figureWidth, FrameKey, FriendFigure } from "@/components/FriendFigure";
import { RoomKindNote } from "@/components/RoomKindNote";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { Toggle } from "@/components/Toggle";
import { useInvites, usePresence } from "@/context/SocketContext";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { queryKey, useApi } from "@/lib/queries";
import { Enamel, Font, FontSize, Spacing } from "@/lib/theme";
import type { FriendInfo } from "@/shared/http";

const SHEET_W = 560;
/** Of the window's height, for the title and the switch: the friends have the rest. */
const BESIDE_FRIENDS = 164;
const FIGURE_W = 104;

function OnlineFriends({
  w,
  roomCode,
  playerUserIds,
}: {
  /** Of a friend's figure. */
  w: number;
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
        <EmptyBlock title={t(onlineFriends.length > 0 ? "room.friendsAllHere" : "room.noFriendsOnline")} />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.toEdges} contentContainerStyle={styles.friends}>
          {invitable.map((friend) => {
            const sent = sentIds.has(friend.id);
            return (
              <FriendFigure key={friend.id} name={friend.username} w={w}>
                <FrameKey
                  label={t(sent ? "room.inviteSentA11yLabel" : "room.inviteA11yLabel", { username: friend.username })}
                  words={t("room.invite")}
                  done={sent}
                  disabled={sendingIds.has(friend.id)}
                  onPress={() => handleInvite(friend)}
                />
              </FriendFigure>
            );
          })}
        </ScrollView>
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
            <OnlineFriends w={Math.min(FIGURE_W, figureWidth(height - BESIDE_FRIENDS, false))} roomCode={roomCode} playerUserIds={playerUserIds} />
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
  toEdges: { marginHorizontal: -Spacing.lg },
  friends: { flexGrow: 1, justifyContent: "center", gap: FIGURE_APART, paddingHorizontal: Spacing.lg },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  words: { flex: 1, alignItems: "flex-start", gap: Spacing.xxs },
  label: { fontFamily: Font.title, fontSize: FontSize.md, color: Enamel.slab.ink },
});
