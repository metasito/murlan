import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { TextInput } from "@/components/parts/TextInput";
import { PortraitName } from "@/components/parts/Portrait";
import { AppModal } from "@/components/AppModal";
import { ModalBanner } from "@/components/ModalBanner";
import { DialogCard, DialogRow, dialogBackdrop } from "@/components/DialogCard";
import { fieldStyles, FormField } from "@/components/FormField";
import { FIGURE_APART, figureTall, figureWidth, FrameKey, FriendFigure } from "@/components/FriendFigure";
import { PresenceDot } from "@/components/PresenceDot";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useInvites, usePresence } from "@/context/SocketContext";
import { keyboardBehavior, useKeyboardLeaves } from "@/lib/device/keyboard";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { wholeOnFocus } from "@/lib/platform";
import { queryKey, useApi } from "@/lib/queries";
import { Colors, Menu, Spacing, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE, Type } from "@/lib/theme";
import type { FriendInfo } from "@/shared/http";
import { USERNAME_MAX } from "@/shared/username";

const SHEET_W = 560;
/** The card's own edge line, which a fade reaching it would paint over. */
const CARD_EDGE = 1;
/** Of the window's height, for the title, the search field and the card around them: the friends have the rest. */
const BESIDE_FRIENDS = 208;
const FIGURE_W = 104;
const ONLINE_DOT = 8;
/** Of a friend who is a name and a key. */
const NAME_W = 96;
/** A window lower than this is what a keyboard left of it, where the browser lowers the window itself. */
const SHORT = 260;
/** Lower than this, a friend's figure has no room under the title and the search field: they are a name and a key. */
const LOW = 354;

/** What sharing the room's link came to; null where it came to nothing. */
export type Shared = "shared" | "copied" | null;

function Friends({
  compact,
  w,
  roomCode,
  playerUserIds,
  invited,
  onInvited,
  onShareLink,
}: {
  compact: boolean;
  /** Of a friend's figure. */
  w: number;
  roomCode: string;
  playerUserIds: string[];
  invited: ReadonlySet<string>;
  onInvited: (friendId: string) => void;
  onShareLink: () => Promise<Shared>;
}) {
  const { t } = useTranslation();
  const { onlineIds, refresh } = usePresence();
  const { send } = useInvites();
  const [sendingIds, setSendingIds] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  /** Whose link went to the clipboard; "" for the one shared with no friend in mind. */
  const [copiedFor, setCopiedFor] = useState<string | null>(null);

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

  function handleLink(friend: FriendInfo) {
    // Shares before anything is awaited: a browser does so only from the press itself.
    void onShareLink().then((shared) => {
      if (!shared) return;
      if (shared === "copied") setCopiedFor(friend.id);
      handleInvite(friend);
    });
  }

  const nobody = friendsData?.length === 0 ? "friends.emptyFriendsTitle" : unseated.length === 0 ? "room.friendsAllHere" : shown.length === 0 ? "room.friendsNoMatch" : null;

  function friendKey(friend: FriendInfo) {
    // Nothing of ours reaches them until they open the game: the room's link can, as often as it is asked.
    const byLink = !onlineIds.has(friend.id) && friend.notifiable === false;
    const done = !byLink && invited.has(friend.id);
    const label = done ? "room.inviteSentA11yLabel" : byLink ? "room.sendLinkA11yLabel" : "room.inviteA11yLabel";
    return (
      <FrameKey
        label={t(label, { username: friend.username })}
        words={t("room.invite")}
        share={byLink}
        done={done}
        disabled={sendingIds.has(friend.id)}
        onPress={() => (byLink ? handleLink(friend) : handleInvite(friend))}
      />
    );
  }

  /** What has been done about them that their key does not say: a tick says invited, a share key cannot. */
  const toldOf = (friend: FriendInfo) =>
    copiedFor === friend.id ? t("common.copied") : invited.has(friend.id) && !onlineIds.has(friend.id) && friend.notifiable === false ? t("room.invited") : undefined;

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
      ) : isError && friendsData === undefined ? null : nobody === "friends.emptyFriendsTitle" ? (
        <EmptyBlock
          title={t(nobody)}
          action={{
            label: t(copiedFor === "" ? "common.copied" : "room.share"),
            onPress: () => void onShareLink().then((shared) => shared === "copied" && setCopiedFor("")),
          }}
        />
      ) : nobody ? (
        // As tall as the row, so the card does not jump under the field being typed in.
        <View style={!compact && { height: figureTall(w), justifyContent: "center" }}>
          <EmptyBlock title={t(nobody)} room={compact ? 0 : figureTall(w)} />
        </View>
      ) : (
        <DialogRow style={!compact && styles.toEdges} contentStyle={[styles.friends, compact && styles.tight]}>
          {shown.map((friend) => {
            const online = onlineIds.has(friend.id);
            const told = toldOf(friend);
            return compact ? (
              <View key={friend.id} style={styles.named} {...wholeOnFocus}>
                <PortraitName name={friend.username} room={NAME_W} />
                {told !== undefined && <Text style={styles.told} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{told}</Text>}
                <View style={styles.keyRow}>{friendKey(friend)}</View>
              </View>
            ) : (
              <FriendFigure
                key={friend.id}
                name={friend.username}
                w={w}
                away={!online}
                words={told ?? t(online ? "friends.online" : "room.friendOffline")}
                mark={online && <PresenceDot testID="friend-online-mark" size={ONLINE_DOT} online />}
              >
                {friendKey(friend)}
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
  onShareLink: () => Promise<Shared>;
}) {
  const { t } = useTranslation();
  const { height } = useOrientedWindow();
  const left = useKeyboardLeaves();
  const compact = left !== null || height < SHORT;
  // A browser that lays its keyboard over the page moves nothing itself: the card is kept in what is left.
  const over = Platform.OS === "web" && left && { paddingTop: left.from + Spacing.xs, paddingBottom: Math.max(0, height - left.to) + Spacing.xs };
  const title = t("room.inviteFriendsTitle");
  // Kept while the room is waited in, as the invite itself is. Whoever sat down may be asked again.
  const [sent, setSent] = useState({ roomCode, ids: NOBODY });
  const kept = sent.roomCode === roomCode ? sent.ids : NOBODY;
  if (playerUserIds.some((id) => kept.has(id))) {
    setSent({ roomCode, ids: new Set([...kept].filter((id) => !playerUserIds.includes(id))) });
  }
  return (
    <AppModal visible={open} onRequestClose={onClose} onBackdropPress={onClose} accessibilityLabel={title}>
      <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={[dialogBackdrop, compact && styles.tight, over]} pointerEvents="box-none">
        {open && (
          <DialogCard title={title} untitled={compact} close={{ label: t("common.close"), onPress: onClose }} style={[styles.card, compact && styles.tight]}>
            <Friends
              compact={compact || height < LOW}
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
  tight: { padding: Spacing.xs },
  toEdges: { marginHorizontal: CARD_EDGE - Spacing.lg },
  named: { width: NAME_W, alignItems: "center", justifyContent: "flex-end" },
  keyRow: { flexDirection: "row", alignSelf: "stretch" },
  told: { ...Type.body, color: Menu.line },
  friends: { flexGrow: 1, justifyContent: "center", gap: FIGURE_APART, paddingHorizontal: Spacing.lg },
});
