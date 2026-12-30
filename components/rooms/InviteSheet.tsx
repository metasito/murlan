import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, StyleSheet, TextInput, View } from "react-native";
import { AppModal } from "@/components/AppModal";
import { ModalBanner } from "@/components/ModalBanner";
import { DialogCard, DialogRow, dialogBackdrop } from "@/components/DialogCard";
import { fieldStyles, FormField } from "@/components/FormField";
import { FIGURE_APART, figureWidth, FrameKey, FriendFigure } from "@/components/FriendFigure";
import { PresenceDot } from "@/components/PresenceDot";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useInvites, usePresence } from "@/context/SocketContext";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { queryKey, useApi } from "@/lib/queries";
import { Colors, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";
import type { FriendInfo } from "@/shared/http";
import { USERNAME_MAX } from "@/shared/username";

const SHEET_W = 560;
/** Of the window's height, for the title, the search field and the card around them: the friends have the rest. */
const BESIDE_FRIENDS = 208;
const FIGURE_W = 104;
const ONLINE_DOT = 8;

function Friends({
  w,
  roomCode,
  playerUserIds,
  invited,
  onInvited,
  onShareLink,
}: {
  /** Of a friend's figure. */
  w: number;
  roomCode: string;
  playerUserIds: string[];
  invited: ReadonlySet<string>;
  onInvited: (friendId: string) => void;
  onShareLink: () => void;
}) {
  const { t } = useTranslation();
  const { onlineIds, refresh } = usePresence();
  const { send } = useInvites();
  const [sendingIds, setSendingIds] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Asked on every opening: who can be notified changes with no push to say so.
  const { data: friendsData, isLoading, isError, refetch } = useApi(queryKey("friends"), { refetchOnMount: "always" });

  const unseated = (friendsData ?? [])
    .filter((f) => !playerUserIds.includes(f.id))
    .sort((a, b) => Number(onlineIds.has(b.id)) - Number(onlineIds.has(a.id)) || a.username.localeCompare(b.username));
  const sought = query.trim().toLowerCase();
  const shown = unseated.filter((f) => f.username.toLowerCase().includes(sought));

  function handleInvite(friend: FriendInfo) {
    setSendingIds((prev) => new Set(prev).add(friend.id));
    void send(friend.id, roomCode).then((sent) => {
      setSendingIds((prev) => {
        const next = new Set(prev);
        next.delete(friend.id);
        return next;
      });
      if (sent) onInvited(friend.id);
    });
  }

  const nobody = friendsData?.length === 0 ? "friends.emptyFriendsTitle" : unseated.length === 0 ? "room.friendsAllHere" : shown.length === 0 ? "room.friendsNoMatch" : null;

  return (
    <View style={styles.body}>
      {!isLoading && isError && (
        <ErrorBlock
          stale={friendsData !== undefined}
          title={t("friends.loadErrorTitle")}
          retry={{ label: t("common.retry"), a11yLabel: t("friends.loadRetryA11yLabel"), onPress: () => refetch() }}
        />
      )}
      {unseated.length > 0 && (
        <FormField icon="search-outline">
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("room.friendsSearch")}
            placeholderTextColor={Colors.textMuted}
            accessibilityLabel={t("room.friendsSearch")}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={USERNAME_MAX}
            returnKeyType="search"
            style={fieldStyles.input}
          />
        </FormField>
      )}
      {isLoading ? (
        <LoadingBlock label={t("common.loading")} />
      ) : isError && friendsData === undefined ? null : nobody ? (
        <EmptyBlock title={t(nobody)} />
      ) : (
        <DialogRow style={styles.toEdges} contentStyle={styles.friends}>
          {shown.map((friend) => {
            const online = onlineIds.has(friend.id);
            const done = invited.has(friend.id);
            // Nothing of ours reaches them until they open the game: the room's link can.
            const byLink = !online && friend.notifiable === false;
            const label = done ? "room.inviteSentA11yLabel" : byLink ? "room.sendLinkA11yLabel" : "room.inviteA11yLabel";
            return (
              <FriendFigure
                key={friend.id}
                name={friend.username}
                w={w}
                away={!online}
                words={t(online ? "friends.online" : "room.friendOffline")}
                mark={online && <PresenceDot testID="friend-online-mark" size={ONLINE_DOT} online />}
              >
                <FrameKey
                  label={t(label, { username: friend.username })}
                  words={t(done ? "room.invited" : byLink ? "room.sendLink" : "room.invite")}
                  tone={done ? "dark" : "ivory"}
                  disabled={done || sendingIds.has(friend.id)}
                  onPress={() => {
                    // Before anything is awaited: a browser shares only from the press itself.
                    if (byLink) onShareLink();
                    handleInvite(friend);
                  }}
                />
              </FriendFigure>
            );
          })}
        </DialogRow>
      )}
    </View>
  );
}

const NOBODY: ReadonlySet<string> = new Set();

/** The friends who can be asked to take an empty place. */
export function InviteSheet({
  open,
  onClose,
  roomCode,
  playerUserIds,
  onShareLink,
}: {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  playerUserIds: string[];
  /** Shares this room's join link. */
  onShareLink: () => void;
}) {
  const { t } = useTranslation();
  const { height } = useOrientedWindow();
  const title = t("room.inviteFriendsTitle");
  // Kept while the room is waited in, as the invite itself is. Whoever sat down may be asked again.
  const [sent, setSent] = useState({ roomCode, ids: NOBODY });
  const kept = sent.roomCode === roomCode ? sent.ids : NOBODY;
  if (playerUserIds.some((id) => kept.has(id))) {
    setSent({ roomCode, ids: new Set([...kept].filter((id) => !playerUserIds.includes(id))) });
  }
  return (
    <AppModal visible={open} onRequestClose={onClose} onBackdropPress={onClose} accessibilityLabel={title}>
      <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={dialogBackdrop} pointerEvents="box-none">
        {open && (
          <DialogCard title={title} close={{ label: t("common.close"), onPress: onClose }} style={styles.card}>
            <Friends
              w={Math.max(TOUCH_TARGET_MIN, Math.min(FIGURE_W, figureWidth(height - BESIDE_FRIENDS)))}
              roomCode={roomCode}
              playerUserIds={playerUserIds}
              invited={kept}
              onInvited={(id) => setSent((prev) => ({ roomCode, ids: new Set(prev.roomCode === roomCode ? prev.ids : NOBODY).add(id) }))}
              onShareLink={onShareLink}
            />
          </DialogCard>
        )}
      </KeyboardAvoidingView>
      <ModalBanner />
    </AppModal>
  );
}

const styles = StyleSheet.create({
  card: { maxWidth: SHEET_W },
  body: { gap: Spacing.cosy },
  toEdges: { marginHorizontal: -Spacing.lg },
  friends: { flexGrow: 1, justifyContent: "center", gap: FIGURE_APART, paddingHorizontal: Spacing.lg },
});
