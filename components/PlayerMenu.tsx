import React, { useState } from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { AppModal } from "@/components/AppModal";
import { ChoiceChips, type Choice } from "@/components/ChoiceChips";
import { FriendRecord } from "@/components/FriendRecord";
import { IconButton } from "@/components/IconButton";
import { MenuButton } from "@/components/MenuButton";
import { useNotification } from "@/context/NotificationContext";
import { a11yHidden } from "@/lib/a11y";
import { serverErrorMessage } from "@/lib/apiError";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { useTranslation } from "@/lib/i18n";
import { markBlocked, markStale, stale } from "@/lib/queries";
import { api } from "@/lib/query-client";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { Colors, Font, FontSize, pressDim, Radius, Shadow, Spacing, TOUCH_TARGET_MIN, Tracking, Type } from "@/lib/theme";
import {
  PLAYER_REPORT_DETAILS_MAX,
  PLAYER_REPORT_REASONS,
  type PlayerReportReason,
} from "@/shared/playerReport";

type Step = "menu" | "record" | "report" | "block" | "remove";

const REASON_LABEL = {
  offensive_username: "playerMenu.reasonOffensiveUsername",
  cheating: "playerMenu.reasonCheating",
  harassment: "playerMenu.reasonHarassment",
  other: "playerMenu.reasonOther",
} as const satisfies Record<PlayerReportReason, string>;

const CARD_MAX_W = 340;
/** Lying down there is width to spare and no height: the reasons take one row and the buttons one line. */
const REPORT_MAX_W = 480;
const DETAILS_LINES = 3;

/**
 * Report and Block for another player, behind one glyph so a row keeps room for its own actions.
 * One modal whose content changes step, never a second modal opened from the first: iOS will not
 * present a modal while another is still dismissing.
 */
export function PlayerMenu({
  player,
  onBlocked,
  onRemoveFriend,
  friendRow,
}: {
  player: { id: string; username: string };
  onBlocked?: () => void;
  /** Offered only on a friend's row: removing is confirmed here, in the menu's own modal. */
  onRemoveFriend?: () => void;
  /** A friend's row, drawn beside the glyph: pressing it opens the rounds the two played together. */
  friendRow?: { a11yLabel: string; face: React.ReactNode };
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { showNotification, notifyError } = useNotification();
  const [step, setStep] = useState<Step | null>(null);
  const [reason, setReason] = useState<PlayerReportReason>("offensive_username");
  const [details, setDetails] = useState("");
  const close = () => setStep(null);
  const { username } = player;

  const { busy: blocking, submit: block } = useGuardedSubmit(async () => {
    try {
      await api("POST blocks/:userId", { params: { userId: player.id } });
    } catch (e: unknown) {
      notifyError(serverErrorMessage(e, t("friends.actionFailed")));
      return;
    }
    close();
    await markBlocked(qc, player);
    markStale(qc, stale.afterBlock);
    showNotification({
      type: "game_info",
      title: t("playerMenu.blockedTitle"),
      message: t("playerMenu.blockedBody", { username }),
    });
    onBlocked?.();
  });

  const { busy: reporting, submit: report } = useGuardedSubmit(async () => {
    const text = details.trim();
    const body = text ? { reason, details: text } : { reason };
    try {
      await api("POST player-reports/:userId", { params: { userId: player.id }, body });
    } catch (e: unknown) {
      notifyError(serverErrorMessage(e, t("friends.actionFailed")));
      return;
    }
    close();
    setDetails("");
    showNotification({
      type: "game_info",
      title: t("playerMenu.reportedTitle"),
      message: t("playerMenu.reportedBody"),
    });
  });

  const reasons: Choice<PlayerReportReason>[] = PLAYER_REPORT_REASONS.map((value) => ({
    value,
    label: t(REASON_LABEL[value]),
  }));

  return (
    <>
      {friendRow && (
        <Pressable
          onPress={() => setStep("record")}
          style={pressDim(styles.friendRow)}
          accessibilityRole="button"
          accessibilityLabel={friendRow.a11yLabel}
          testID="friend-row"
        >
          <View style={styles.friendFace} {...a11yHidden()}>{friendRow.face}</View>
        </Pressable>
      )}
      <IconButton
        name="ellipsis-horizontal-outline"
        label={t("playerMenu.openA11yLabel", { username })}
        onPress={() => setStep("menu")}
        color={Colors.textMuted}
        testID="player-menu"
      />
      <AppModal visible={step !== null} onRequestClose={close} onBackdropPress={close} accessibilityLabel={username}>
        <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={styles.backdrop} pointerEvents="box-none">
          <View style={[styles.card, step === "report" && styles.reportCard]} accessibilityViewIsModal accessibilityRole="none">
            {step === "menu" && (
              <>
                <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
                  {username}
                </Text>
                <MenuButton
                  label={t("playerMenu.report")}
                  accessibilityLabel={t("playerMenu.reportTitle", { username })}
                  variant="secondary"
                  onPress={() => setStep("report")}
                />
                {onRemoveFriend && (
                  <MenuButton
                    label={t("friends.removeConfirmTitle")}
                    accessibilityLabel={t("friends.removeA11yLabel", { username })}
                    variant="secondary"
                    onPress={() => setStep("remove")}
                  />
                )}
                <MenuButton
                  label={t("playerMenu.block")}
                  accessibilityLabel={t("playerMenu.blockA11yLabel", { username })}
                  variant="danger"
                  onPress={() => setStep("block")}
                />
                <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} />
              </>
            )}

            {step === "record" && (
              <>
                <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
                  {t("friendRecord.title", { username })}
                </Text>
                <FriendRecord friend={player} />
                <MenuButton label={t("common.close")} variant="ghost" onPress={close} />
              </>
            )}

            {step === "remove" && onRemoveFriend && (
              <>
                <Text style={styles.title} accessibilityRole="header">
                  {t("friends.removeConfirmTitle")}
                </Text>
                <Text style={styles.body}>{t("friends.removeConfirmBody", { username })}</Text>
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} />
                  </View>
                  <View style={styles.action}>
                    <MenuButton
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
                <Text style={styles.title} accessibilityRole="header">
                  {t("playerMenu.blockConfirmTitle", { username })}
                </Text>
                <Text style={styles.body}>{t("playerMenu.blockConfirmBody", { username })}</Text>
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} />
                  </View>
                  <View style={styles.action}>
                    <MenuButton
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
                <Text style={styles.title} accessibilityRole="header">
                  {t("playerMenu.reportTitle", { username })}
                </Text>
                <Text style={styles.body}>{t("playerMenu.reportReasonLabel")}</Text>
                <ChoiceChips
                  choices={reasons}
                  value={reason}
                  onChange={setReason}
                  weight="caption"
                  fill={false}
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
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} />
                  </View>
                  <View style={styles.action}>
                    <MenuButton
                      label={t("playerMenu.reportSend")}
                      accessibilityLabel={t("playerMenu.reportSendA11yLabel", { username })}
                      loading={reporting}
                      onPress={report}
                    />
                  </View>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  friendRow: { flex: 1, alignSelf: "stretch", minHeight: TOUCH_TARGET_MIN, justifyContent: "center" },
  friendFace: { flexDirection: "row", alignItems: "center", gap: Spacing.cosy },
  backdrop: {
    flex: 1,
    backgroundColor: Colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.lg,
  },
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...Shadow.overlay,
  },
  reportCard: { maxWidth: REPORT_MAX_W },
  title: {
    ...Type.heading,
    color: Colors.headingText,
    letterSpacing: Tracking.title,
    marginBottom: Spacing.xs,
  },
  body: { ...Type.body, color: Colors.textSecondary },
  details: {
    backgroundColor: Colors.bgSurface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
    fontFamily: Font.text,
    fontSize: FontSize.md,
    minHeight: TOUCH_TARGET_MIN * 2,
    padding: Spacing.cosy,
    textAlignVertical: "top",
  },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.xs },
  action: { flex: 1 },
});
