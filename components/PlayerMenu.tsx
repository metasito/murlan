import React, { useState } from "react";
import { KeyboardAvoidingView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { TextInput } from "@/components/parts/TextInput";
import { Pressable } from "@/components/parts/Pressable";
import { useQueryClient } from "@tanstack/react-query";
import { AppModal } from "@/components/AppModal";
import { ModalBanner } from "@/components/ModalBanner";
import { Avatar } from "@/components/Avatar";
import { DialogBody, DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { Track } from "@/components/parts/Track";
import { FriendRecord } from "@/components/FriendRecord";
import { IconButton } from "@/components/IconButton";
import { MenuButton } from "@/components/MenuButton";
import { useNotification, useOverTable, type NotificationData } from "@/context/NotificationContext";
import { serverErrorMessage } from "@/lib/apiError";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { useTranslation } from "@/lib/i18n";
import { markBlocked, markStale, queryKey, stale, useApi, useBlockedIds, type Answer } from "@/lib/queries";
import { api } from "@/lib/query-client";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { Colors, Font, FontSize, pressDim, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import {
  PLAYER_REPORT_DETAILS_MAX,
  PLAYER_REPORT_REASONS,
  type PlayerReportReason,
} from "@/shared/playerReport";

export type PlayerStep = "choose" | "menu" | "record" | "report" | "block" | "remove";

const REASON_LABEL = {
  offensive_username: "playerMenu.reasonOffensiveUsername",
  cheating: "playerMenu.reasonCheating",
  harassment: "playerMenu.reasonHarassment",
  other: "playerMenu.reasonOther",
} as const satisfies Record<PlayerReportReason, string>;

/** Lying down there is width to spare and no height: the reasons take one row and the buttons one line. */
const REPORT_MAX_W = 480;
const DETAILS_LINES = 3;

/** The last answer given here, whoever it was about: withdrawn when something else is asked, or it would be read ahead of the newer one. */
let answer: NotificationData | null = null;

interface Player {
  id: string;
  username: string;
}

/**
 * What can be done about another player, a step at a time. One modal whose content changes step, never a second
 * modal opened from the first: iOS will not present a modal while another is still dismissing. A page that is laid
 * out anew as the phone is turned keeps it outside of what it lays out, or turning closes it.
 */
export function PlayerSheet({
  player,
  step,
  onStep,
  onBlocked,
  onRemoveFriend,
  onInvite,
  onDismiss,
  choices = [],
  onChoose,
}: {
  player: Player;
  /** `record`, the rounds the two played together, is a friend's; null is closed. */
  step: PlayerStep | null;
  onStep: (step: PlayerStep | null) => void;
  onBlocked?: () => void;
  /** Offered only on a friend: removing is confirmed here. */
  onRemoveFriend?: () => void;
  /** While they can be asked to a table. */
  onInvite?: () => void;
  /** Once it is gone: where focus goes back to when what opened it has gone too. */
  onDismiss?: () => void;
  /** Who `choose` offers. */
  choices?: readonly Player[];
  onChoose?: (index: number) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { showNotification, withdrawNotification } = useNotification();
  const [reason, setReason] = useState<PlayerReportReason>("offensive_username");
  const [details, setDetails] = useState("");
  const close = () => onStep(null);
  useOverTable(step !== null);
  const { username } = player;

  const forget = () => {
    if (answer) withdrawNotification(answer);
  };
  const say = (n: NotificationData) => {
    answer = n;
    showNotification(n);
  };
  const refuse = (e: unknown) => {
    const message = serverErrorMessage(e, t("friends.actionFailed"));
    say({ type: "game_error", title: t("common.error"), message, brief: message });
  };

  const { busy: adding, submit: add } = useGuardedSubmit(async () => {
    forget();
    const theirs = qc.getQueryData<Answer<"friends/requests">>(queryKey("friends/requests"))?.find((r) => r.username === username);
    try {
      if (theirs) await api("POST friends/accept/:id", { params: { id: theirs.id } });
      else await api("POST friends/add", { body: { username } });
    } catch (e: unknown) {
      refuse(e);
      return;
    }
    close();
    markStale(qc, stale.friendAccepted);
    if (theirs) {
      say({
        type: "done",
        title: t("notifications.friendAcceptedTitle"),
        message: t("playerMenu.nowFriendsBody", { username }),
      });
      return;
    }
    say({
      type: "done",
      title: t("friends.requestSentTitle"),
      message: t("friends.requestSentBody", { username }),
    });
  });

  const { busy: blocking, submit: block } = useGuardedSubmit(async () => {
    forget();
    try {
      await api("POST blocks/:userId", { params: { userId: player.id } });
    } catch (e: unknown) {
      refuse(e);
      return;
    }
    close();
    await markBlocked(qc, player);
    markStale(qc, stale.afterBlock);
    say({
      type: "done",
      title: t("playerMenu.blockedTitle"),
      message: t("playerMenu.blockedBody", { username }),
    });
    onBlocked?.();
  });

  const { busy: reporting, submit: report } = useGuardedSubmit(async () => {
    forget();
    const text = details.trim();
    const body = text ? { reason, details: text } : { reason };
    try {
      await api("POST player-reports/:userId", { params: { userId: player.id }, body });
    } catch (e: unknown) {
      refuse(e);
      return;
    }
    close();
    setDetails("");
    say({
      type: "done",
      title: t("playerMenu.reportedTitle"),
      message: t("playerMenu.reportedBody"),
    });
  });

  const titles: Record<PlayerStep, string> = {
    choose: t("playerMenu.chooseTitle"),
    menu: username,
    record: t("friendRecord.title", { username }),
    remove: t("friends.removeConfirmTitle"),
    block: t("playerMenu.blockConfirmTitle", { username }),
    report: t("playerMenu.reportTitle", { username }),
  };
  /** The steps that ask nothing: they are about the player, and close from the corner. */
  const named = step === "menu" || step === "record";

  const more = step === "record" && <IconButton name="ellipsis-horizontal-outline" label={t("playerMenu.openA11yLabel", { username })} onPress={() => onStep("menu")} testID="player-menu" />;

  return (
    <AppModal visible={step !== null} onRequestClose={close} onDismiss={onDismiss} onBackdropPress={close} accessibilityLabel={step === "choose" ? titles.choose : username}>
      <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={[styles.backdrop, step === "report" && styles.reportBackdrop]} pointerEvents="box-none">
        {step !== null && (
        <DialogCard
          key={step}
          title={titles[step]}
          titleLines={named ? 1 : undefined}
          lead={named && <Avatar name={username} size="md" />}
          more={!onInvite && more}
          close={named || step === "choose" ? { label: t("common.close"), onPress: close } : undefined}
          style={step === "report" && styles.reportCard}
        >
          {step === "choose" &&
            choices.map((choice, i) => (
              <MenuButton
                key={choice.id}
                size="sm"
                label={choice.username}
                accessibilityLabel={t("playerMenu.openA11yLabel", { username: choice.username })}
                variant="secondary"
                onPress={() => onChoose?.(i)}
              />
            ))}
          {step === "menu" && (
            <>
              {!onRemoveFriend && <AddFriend player={player} loading={adding} onPress={add} />}
              <MenuButton
                size="sm"
                label={t("playerMenu.report")}
                accessibilityLabel={t("playerMenu.reportTitle", { username })}
                variant="secondary"
                onPress={() => onStep("report")}
              />
              {onRemoveFriend && (
                <MenuButton
                  size="sm"
                  label={t("friends.removeConfirmTitle")}
                  accessibilityLabel={t("friends.removeA11yLabel", { username })}
                  variant="secondary"
                  onPress={() => onStep("remove")}
                />
              )}
              <MenuButton
                size="sm"
                label={t("playerMenu.block")}
                accessibilityLabel={t("playerMenu.blockA11yLabel", { username })}
                variant="warning"
                onPress={() => {
                  forget();
                  onStep("block");
                }}
              />
            </>
          )}

          {step === "record" && (
            <>
              <FriendRecord friend={player} />
              {onInvite && (
                <View style={styles.actions}>
                  {more}
                  <View style={styles.action}>
                    <MenuButton style={styles.fill}
                      size="sm"
                      label={t("room.invite")}
                      accessibilityLabel={t("room.inviteA11yLabel", { username })}
                      haptic="medium"
                      onPress={() => {
                        close();
                        onInvite();
                      }}
                    />
                  </View>
                </View>
              )}
            </>
          )}

          {step === "remove" && onRemoveFriend && (
            <>
              <DialogBody>
                <Text style={styles.body}>{t("friends.removeConfirmBody", { username })}</Text>
              </DialogBody>
              <View style={styles.paired}>
                <View style={styles.action}>
                  <MenuButton style={styles.fill} label={t("common.cancel")} variant="ghost" size="sm" onPress={close} />
                </View>
                <View style={styles.action}>
                  <MenuButton style={styles.fill}
                    size="sm"
                    label={t("friends.removeConfirmConfirm")}
                    accessibilityLabel={t("friends.removeA11yLabel", { username })}
                    variant="danger"
                    onPress={() => {
                      close();
                      onRemoveFriend();
                    }}
                  />
                </View>
              </View>
            </>
          )}

          {step === "block" && (
            <>
              <DialogBody>
                <Text style={styles.body}>{t("playerMenu.blockConfirmBody", { username })}</Text>
              </DialogBody>
              <View style={styles.paired}>
                <View style={styles.action}>
                  <MenuButton style={styles.fill} label={t("common.cancel")} variant="ghost" size="sm" onPress={close} />
                </View>
                <View style={styles.action}>
                  <MenuButton style={styles.fill}
                    size="sm"
                    label={t("playerMenu.block")}
                    accessibilityLabel={t("playerMenu.blockConfirmA11yLabel", { username })}
                    variant="danger"
                    loading={blocking}
                    onPress={block}
                  />
                </View>
              </View>
            </>
          )}

          {step === "report" && (
            <>
              <Text style={styles.body}>{t("playerMenu.reportReasonLabel")}</Text>
              <Track
                options={PLAYER_REPORT_REASONS.map((value) => ({ value, label: t(REASON_LABEL[value]) }))}
                value={reason}
                onChange={setReason}
                columns={2}
                a11yLabel={t("playerMenu.reportReasonLabel")}
              />
              <TextInput
                style={styles.details}
                value={details}
                onChangeText={setDetails}
                placeholder={t("playerMenu.reportDetailsPlaceholder")}
                placeholderTextColor={Colors.textMuted}
                multiline
                numberOfLines={DETAILS_LINES}
                maxLength={PLAYER_REPORT_DETAILS_MAX}
                accessibilityLabel={t("playerMenu.reportDetailsA11yLabel")}
              />
              <View style={styles.paired}>
                <View style={styles.action}>
                  <MenuButton style={styles.fill} label={t("common.cancel")} variant="ghost" size="sm" onPress={close} />
                </View>
                <View style={styles.action}>
                  <MenuButton style={styles.fill}
                    size="sm"
                    label={t("playerMenu.reportSend")}
                    accessibilityLabel={t("playerMenu.reportSendA11yLabel", { username })}
                    loading={reporting}
                    onPress={report}
                  />
                </View>
              </View>
            </>
          )}
        </DialogCard>
        )}
      </KeyboardAvoidingView>
      <ModalBanner />
    </AppModal>
  );
}

/** Nothing for who is a friend already or blocked, a yes for who has asked, and no second request. Its own component, so that only an open menu reads the list. */
function AddFriend({ player: { id, username }, loading, onPress }: { player: Player; loading: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  const { data } = useApi(queryKey("friends"));
  const { data: requests } = useApi(queryKey("friends/requests"));
  const { data: sent } = useApi(queryKey("friends/sent"));
  const blocked = useBlockedIds();
  if (blocked?.has(id) || data?.some((friend) => friend.username === username)) return null;
  const asked = requests?.some((r) => r.username === username);
  if (!asked && sent?.some((r) => r.username === username)) return <MenuButton size="sm" label={t("friends.requestSentTitle")} onPress={onPress} disabled />;
  return (
    <MenuButton
      size="sm"
      label={t(asked ? "playerMenu.acceptFriend" : "friends.sectionAddFriend")}
      accessibilityLabel={t(asked ? "friends.acceptRequestA11yLabel" : "friends.sendRequestA11yLabel", { username })}
      loading={loading}
      onPress={onPress}
    />
  );
}

/** Add, Report and Block for another player, behind one glyph so a row keeps room for its own actions. */
export function PlayerMenu({
  player,
  onBlocked,
  opener,
  menuStyle,
}: {
  player: Player;
  onBlocked?: () => void;
  /** What is pressed instead of the glyph, where the player stands large enough to be pressed themselves. */
  opener?: React.ReactNode;
  /** Places the glyph, or `opener`. */
  menuStyle?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<PlayerStep | null>(null);
  const { username } = player;
  return (
    <>
      {opener ? (
        <Pressable
          onPress={() => setStep("menu")}
          style={pressDim(styles.opener, menuStyle)}
          accessibilityRole="button"
          accessibilityLabel={t("playerMenu.openA11yLabel", { username })}
          testID="player-menu"
        >
          {opener}
        </Pressable>
      ) : (
        <IconButton
          name="ellipsis-horizontal-outline"
          label={t("playerMenu.openA11yLabel", { username })}
          onPress={() => setStep("menu")}
          color={Colors.textMuted}
          style={menuStyle}
          testID="player-menu"
        />
      )}
      <PlayerSheet player={player} step={step} onStep={setStep} onBlocked={onBlocked} />
    </>
  );
}

/** The same for a whole table's players, behind one glyph: who is meant is asked first where there is more than one. */
export function PlayersMenu({ players }: { players: readonly Player[] }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<PlayerStep | null>(null);
  const [chosen, setChosen] = useState<Player | null>(null);
  const [first] = players;
  if (!first) return null;
  return (
    <>
      <IconButton
        name="ellipsis-horizontal-outline"
        label={players.length === 1 ? t("playerMenu.openA11yLabel", { username: first.username }) : t("playerMenu.chooseA11yLabel", { names: players.map((p) => p.username).join(", ") })}
        onPress={() => {
          setChosen(first);
          setStep(players.length === 1 ? "menu" : "choose");
        }}
        color={Colors.textMuted}
        testID="player-menu"
      />
      <PlayerSheet
        // Kept as who they are: the list can change under an open sheet.
        player={chosen ?? first}
        step={step}
        onStep={setStep}
        choices={players}
        onChoose={(i) => {
          setChosen(players[i]);
          setStep("menu");
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  opener: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  backdrop: dialogBackdrop,
  reportCard: { maxWidth: REPORT_MAX_W, maxHeight: "100%", padding: Spacing.md, gap: Spacing.sm },
  /** All of a report on the lowest phone lying down: its words' box gives up what is missing. */
  reportBackdrop: { paddingVertical: Spacing.xs },
  body: { ...Type.body, color: Colors.textSecondary },
  details: {
    ...Surface.sunk,
    borderRadius: Radius.md,
    color: Colors.text,
    fontFamily: Font.text,
    fontSize: FontSize.md,
    flexBasis: TOUCH_TARGET_MIN * 2,
    flexShrink: 1,
    minHeight: TOUCH_TARGET_MIN,
    padding: Spacing.cosy,
  },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.xs },
  /** Cancel and its action stand the same height, even where the action's label wraps to two lines. */
  paired: { flexDirection: "row", alignItems: "stretch", gap: Spacing.sm, marginTop: Spacing.xs },
  action: { flex: 1 },
  fill: { flexGrow: 1 },
});
