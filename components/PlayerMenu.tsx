import React, { useState } from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { AppModal } from "@/components/AppModal";
import { ModalBanner } from "@/components/ModalBanner";
import { Avatar } from "@/components/Avatar";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { Track } from "@/components/parts/Track";
import { FriendRecord } from "@/components/FriendRecord";
import { IconButton } from "@/components/IconButton";
import { MenuButton } from "@/components/MenuButton";
import { useNotification } from "@/context/NotificationContext";
import { serverErrorMessage } from "@/lib/apiError";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { useTranslation } from "@/lib/i18n";
import { markBlocked, markStale, stale } from "@/lib/queries";
import { api } from "@/lib/query-client";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { Colors, Font, FontSize, pressDim, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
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
  figure,
  onInvite,
  opener,
  menuStyle,
}: {
  player: { id: string; username: string };
  onBlocked?: () => void;
  /** Offered only on a friend's row: removing is confirmed here, in the menu's own modal. */
  onRemoveFriend?: () => void;
  /** The player as the page draws them, to be pressed: on a friend that opens the rounds the two played together, with the rest of the menu behind its glyph. */
  figure?: (open: () => void) => React.ReactNode;
  /** While they can be asked to a table. */
  onInvite?: () => void;
  /** What is pressed instead of the glyph, where the player stands large enough to be pressed themselves. */
  opener?: React.ReactNode;
  /** Places the glyph, or `opener`. */
  menuStyle?: StyleProp<ViewStyle>;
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
      type: "done",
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
      type: "done",
      title: t("playerMenu.reportedTitle"),
      message: t("playerMenu.reportedBody"),
    });
  });

  const titles: Record<Step, string> = {
    menu: username,
    record: t("friendRecord.title", { username }),
    remove: t("friends.removeConfirmTitle"),
    block: t("playerMenu.blockConfirmTitle", { username }),
    report: t("playerMenu.reportTitle", { username }),
  };
  /** The steps that ask nothing: they are about the player, and close from the corner. */
  const named = step === "menu" || step === "record";

  return (
    <>
      {figure ? (
        figure(() => setStep(onRemoveFriend ? "record" : "menu"))
      ) : opener ? (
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
      <AppModal visible={step !== null} onRequestClose={close} onBackdropPress={close} accessibilityLabel={username}>
        <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={[styles.backdrop, step === "report" && styles.reportBackdrop]} pointerEvents="box-none">
          {step !== null && (
          <DialogCard
            key={step}
            title={titles[step]}
            titleLines={named ? 1 : undefined}
            lead={named && <Avatar name={username} size="md" />}
            close={named ? { label: t("common.close"), onPress: close } : undefined}
            style={step === "report" && styles.reportCard}
          >
            {step === "menu" && (
              <>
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
              </>
            )}

            {step === "record" && (
              <>
                <FriendRecord friend={player} />
                <View style={styles.actions}>
                  <IconButton name="ellipsis-horizontal-outline" label={t("playerMenu.openA11yLabel", { username })} onPress={() => setStep("menu")} testID="player-menu" />
                  {onInvite && (
                    <View style={styles.action}>
                      <MenuButton
                        label={t("room.invite")}
                        accessibilityLabel={t("room.inviteA11yLabel", { username })}
                        haptic="medium"
                        onPress={() => {
                          close();
                          onInvite();
                        }}
                      />
                    </View>
                  )}
                </View>
              </>
            )}

            {step === "remove" && onRemoveFriend && (
              <>
                <Text style={styles.body}>{t("friends.removeConfirmBody", { username })}</Text>
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <MenuButton label={t("common.cancel")} variant="ghost" size="sm" onPress={close} />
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
                <Text style={styles.body}>{t("playerMenu.blockConfirmBody", { username })}</Text>
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <MenuButton label={t("common.cancel")} variant="ghost" size="sm" onPress={close} />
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
                <View style={styles.actions}>
                  <View style={styles.action}>
                    <MenuButton label={t("common.cancel")} variant="ghost" size="sm" onPress={close} />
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
          </DialogCard>
          )}
        </KeyboardAvoidingView>
        <ModalBanner />
      </AppModal>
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
    textAlignVertical: "top",
  },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.xs },
  action: { flex: 1 },
});
