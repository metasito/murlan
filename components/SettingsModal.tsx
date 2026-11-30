import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  TextInput,
  KeyboardAvoidingView,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useRouter, usePathname } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { useSettings } from "@/context/SettingsContext";
import { useBanner, useNotification } from "@/context/NotificationContext";
import { useAuth } from "@/context/AuthContext";
import NotificationBanner from "@/components/NotificationBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { Slider } from "@/components/Slider";
import { Toggle } from "@/components/Toggle";
import { ChoiceChips } from "@/components/ChoiceChips";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { api } from "@/lib/query-client";
import { reportablePlatform } from "@/lib/errorReporting";
import { hapticsAvailable } from "@/lib/platform";
import { uiFeedback } from "@/lib/device/feedback";
import { Colors, Spacing, Radius, FontSize, Type, Shadow, TOUCH_TARGET_MIN } from "@/lib/theme";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { useTranslation, type Locale, type TranslationKey } from "@/lib/i18n";
import { registerForPush } from "@/lib/device/pushRegistration";
import { useOpenLegalPage } from "./useOpenLegalPage";
import { saveAccountExport } from "@/lib/saveAccountExport";
import type { LegalPage } from "@/shared/legalPages";
import type { MotionPreference } from "@/lib/accessibility";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import Constants from "expo-constants";
import { AppModal } from "./AppModal";

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** Room for a couple of sentences without the send button leaving the screen. */
const BUG_INPUT_MIN_H = 96;

/** A setting: its glyph, label and sublabel, then its control beside them or, `stacked`, below them. */
function SettingRow({
  icon,
  label,
  sublabel,
  stacked = false,
  children,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  sublabel: string;
  stacked?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View style={stacked ? styles.stackRow : styles.row}>
      <View style={styles.rowLeft}>
        <Feather name={icon} size={FontSize.lg} color={Colors.textSecondary} style={styles.icon} {...a11yHidden()} />
        <View style={stacked ? styles.rowLabels : undefined}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.sublabel}>{sublabel}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

/** A one-tap action under the settings: its label, busy while it runs. */
function ActionRow({
  icon,
  label,
  hint,
  onPress,
  busy = false,
  busyLabel,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  hint: string;
  onPress: () => void;
  busy?: boolean;
  busyLabel?: string;
}) {
  const a11yHint = useA11yHint(hint);
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityLabel={label}
      {...a11yHint.props}
      {...a11yState({ role: "button", disabled: busy, busy })}
      style={({ pressed }) => [styles.bugBtn, pressed && !busy && { opacity: 0.8 }, busy && styles.accountBtnDisabled]}
    >
      {a11yHint.node}
      <Feather name={icon} size={FontSize.md} color={Colors.gold} {...a11yHidden()} />
      <Text style={styles.bugBtnText} {...a11yHidden()}>{busy && busyLabel ? busyLabel : label}</Text>
    </Pressable>
  );
}

const MOTION_CHOICES: MotionPreference[] = ["system", "on", "off"];
const MOTION_LABELS: Record<MotionPreference, TranslationKey> = {
  system: "settings.motionSystem",
  on: "settings.motionReduced",
  off: "settings.motionFull",
};


export function SettingsModal({ visible, onClose }: Props) {
  const {
    soundVolume,
    musicVolume,
    hapticsEnabled,
    screenShake,
    motion,
    setSoundVolume,
    setMusicVolume,
    setHapticsEnabled,
    setScreenShake,
    setMotion,
  } = useSettings();
  const { logout, forgetSession, user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const appVersion = Constants.expoConfig?.version;
  const { showNotification, notifyError } = useNotification();
  const openLegalPage = useOpenLegalPage();
  const { notification, dismissNotification } = useBanner();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { t, locale, setLocale, locales, localeLabels } = useTranslation();
  // "0%" reads as a level, not as off.
  const volumeText = (v: number) =>
    v === 0 ? t("settings.muted") : t("settings.volumePercent", { percent: Math.round(v * 100) });
  const deleteHint = useA11yHint(t("settings.deleteAccountA11yHint"));
  const bugHint = useA11yHint(t("settings.reportBugA11yHint"));
  const [bugOpen, setBugOpen] = useState(false);
  const [bugText, setBugText] = useState("");
  const [sendingBug, setSendingBug] = useState(false);
  const pathname = usePathname();

  async function handleSendBugReport() {
    // Read before the try. The React Compiler cannot lower a value block —
    // optional chaining included — inside a try statement, and bails the whole
    // component out of memoization when it meets one.
    const appVersion = Constants.expoConfig?.version ?? undefined;
    setSendingBug(true);
    try {
      // The route it was reported from, the build and the locale — all of it
      // about the reporter, none of it about the table. Deliberately no game
      // state: that carries other players' names (#116).
      await api("POST bug-reports", {
        body: { description: bugText.trim(), screen: pathname, appVersion, platform: reportablePlatform(), locale },
      });
      setBugOpen(false);
      setBugText("");
      setSendingBug(false);
      showNotification({
        type: "game_info",
        title: t("settings.reportBugSentTitle"),
        message: t("settings.reportBugSentBody"),
      });
    } catch {
      // Cleared in both branches rather than in a `finally`: the React
      // Compiler cannot lower a try statement with one, and bails the whole
      // component out of memoization if it meets it (tests/ui-rules/reactCompiler).
      setSendingBug(false);
      notifyError(t("settings.reportBugFailedBody"), { title: t("settings.reportBugFailedTitle") });
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      onClose();
      router.replace("/auth");
    } catch {
      // Cleared in both branches rather than in a `finally`: the React
      // Compiler cannot lower a try statement with one, and bails the whole
      // component out of memoization if it meets it (tests/ui-rules/reactCompiler).
      setLoggingOut(false);
      notifyError(t("settings.logoutFailedBody"), { title: t("settings.logoutFailedTitle") });
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    try {
      // api throws on a non-ok response, so a failed deletion always
      // lands in the catch below instead of silently logging the user out.
      await api("DELETE users/me");
    } catch {
      setDeleting(false);
      notifyError(t("settings.deleteFailedBody"), { title: t("settings.deleteFailedTitle") });
      return;
    }
    onClose();
    await forgetSession();
    router.replace("/auth");
  }

  async function handleExport() {
    setExporting(true);
    try {
      await saveAccountExport();
      setExporting(false);
    } catch {
      setExporting(false);
      notifyError(t("settings.exportFailedBody"), { title: t("settings.exportFailedTitle") });
    }
  }

  function showLegalPage(page: LegalPage) {
    uiFeedback("selection");
    void openLegalPage(page);
  }

  function confirmLogout() {
    setConfirming({
      title: t("settings.logoutConfirmTitle"),
      body: t("settings.logoutConfirmBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("settings.logout"),
      onConfirm: handleLogout,
    });
  }

  function confirmDelete() {
    setConfirming({
      title: t("settings.deleteConfirmTitle"),
      body: t("settings.deleteConfirmBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("settings.deleteAccount"),
      destructive: true,
      onConfirm: handleDeleteAccount,
    });
  }

  function handleSelectLocale(next: Locale) {
    uiFeedback("selection");
    void setLocale(next);
    // The server renders a push with no client in the loop, so this device's
    // language has to be re-registered here or the next invite arrives in the
    // old one. A no-op on every platform that cannot receive a push.
    void registerForPush();
  }

  function toggleHaptics(v: boolean) {
    // Fire on the current setting (before the flip) so the user feels the
    // effect they're about to turn off, or confirms the one they're enabling.
    uiFeedback("selection");
    setHapticsEnabled(v);
  }

  return (
    <AppModal visible={visible} onRequestClose={onClose}>
      {/* A Modal renders in its own native window, outside the root view the
          gesture handler attaches to, so the volume sliders need their own. */}
      <GestureHandlerRootView style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          {...a11yHidden()}
        />
        <View style={styles.card} accessibilityViewIsModal accessibilityRole="none">
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              {t("settings.title")}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t("settings.closeA11yLabel")}
              hitSlop={Spacing.xs}
              style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Feather name="x" size={FontSize.xl} color={Colors.text} {...a11yHidden()} />
            </Pressable>
          </View>

          <ScrollView testID="settings-scroll" style={styles.body} showsVerticalScrollIndicator>
            <SettingRow
              icon={soundVolume === 0 ? "volume-x" : "volume-2"}
              label={t("settings.sounds")}
              sublabel={t("settings.soundsSubtitle")}
              stacked
            >
              <Slider
                value={soundVolume}
                onValueChange={setSoundVolume}
                a11yLabel={t("settings.volumeA11yLabel")}
                valueText={volumeText(soundVolume)}
              />
            </SettingRow>

            <SettingRow icon="music" label={t("settings.music")} sublabel={t("settings.musicSubtitle")} stacked>
              <Slider
                value={musicVolume}
                onValueChange={setMusicVolume}
                a11yLabel={t("settings.musicVolumeA11yLabel")}
                valueText={volumeText(musicVolume)}
              />
            </SettingRow>

            {hapticsAvailable && (
              <SettingRow icon="smartphone" label={t("settings.haptics")} sublabel={t("settings.hapticsSubtitle")}>
                <Toggle
                  value={hapticsEnabled}
                  onValueChange={toggleHaptics}
                  a11yLabel={t("settings.hapticsA11yLabel")}
                  a11yHint={t("settings.hapticsA11yHint")}
                />
              </SettingRow>
            )}

            <SettingRow icon="activity" label={t("settings.screenShake")} sublabel={t("settings.screenShakeSubtitle")}>
              <Toggle
                value={screenShake}
                onValueChange={setScreenShake}
                a11yLabel={t("settings.screenShakeA11yLabel")}
                a11yHint={t("settings.screenShakeA11yHint")}
              />
            </SettingRow>

            <SettingRow icon="film" label={t("settings.motion")} sublabel={t("settings.motionSubtitle")} stacked>
              <ChoiceChips
                choices={MOTION_CHOICES.map((v) => ({ value: v, label: t(MOTION_LABELS[v]) }))}
                value={motion}
                onChange={setMotion}
                weight="caption"
                a11yLabel={t("settings.motionA11yLabel")}
              />
            </SettingRow>

            <SettingRow icon="globe" label={t("settings.language")} sublabel={t("settings.languageSubtitle")}>
              <ChoiceChips
                choices={locales.map((code) => ({
                  value: code,
                  label: code.toUpperCase(),
                  a11yLabel: localeLabels[code],
                }))}
                value={locale}
                onChange={handleSelectLocale}
                weight="caption"
                fill={false}
              />
            </SettingRow>

            <View style={styles.divider} />

            {/* Opened in place rather than in a Modal of its own: this screen
                is already a Modal, and a second one over it is unreliable on
                iOS. One tap either way. */}
            <Pressable
              onPress={() => {
                uiFeedback("selection");
                setBugOpen((open) => !open);
              }}
              accessibilityLabel={t("settings.reportBug")}
              {...bugHint.props}
              {...a11yState({ role: "button", expanded: bugOpen })}
              style={({ pressed }) => [styles.bugBtn, pressed && { opacity: 0.8 }]}
            >
              {bugHint.node}
              <Feather name="alert-circle" size={FontSize.md} color={Colors.gold} {...a11yHidden()} />
              <Text style={styles.bugBtnText} {...a11yHidden()}>{t("settings.reportBug")}</Text>
            </Pressable>

            {bugOpen && (
              <KeyboardAvoidingView
                behavior={keyboardBehavior({ contentAdjustsInsets: false })}
                style={styles.bugForm}
              >
                <Text style={styles.bugHint}>{t("settings.reportBugPrompt")}</Text>
                <TextInput
                  value={bugText}
                  onChangeText={setBugText}
                  multiline
                  editable={!sendingBug}
                  placeholder={t("settings.reportBugPlaceholder")}
                  placeholderTextColor={Colors.textMuted}
                  accessibilityLabel={t("settings.reportBugFieldA11yLabel")}
                  style={styles.bugInput}
                />
                <Pressable
                  onPress={handleSendBugReport}
                  disabled={sendingBug || bugText.trim().length === 0}
                  accessibilityLabel={t("settings.reportBugSend")}
                  {...a11yState({
                    role: "button",
                    disabled: sendingBug || bugText.trim().length === 0,
                    busy: sendingBug,
                  })}
                  style={({ pressed }) => [
                    styles.bugSend,
                    (sendingBug || bugText.trim().length === 0) && styles.bugSendDisabled,
                    pressed && !sendingBug && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.bugSendText} {...a11yHidden()}>
                    {sendingBug ? t("settings.reportBugSending") : t("settings.reportBugSend")}
                  </Text>
                </Pressable>
              </KeyboardAvoidingView>
            )}

            <View style={styles.actions}>
              {user && (
                <ActionRow
                  icon="download"
                  label={t("settings.exportData")}
                  hint={t("settings.exportDataA11yHint")}
                  onPress={handleExport}
                  busy={exporting}
                  busyLabel={t("settings.exporting")}
                />
              )}
              <ActionRow
                icon="shield"
                label={t("legal.privacyPolicy")}
                hint={t("legal.opensInBrowserA11yHint")}
                onPress={() => showLegalPage("privacy")}
              />
              <ActionRow
                icon="file-text"
                label={t("legal.terms")}
                hint={t("legal.opensInBrowserA11yHint")}
                onPress={() => showLegalPage("terms")}
              />
            </View>

            {user && (
              <>
                <View style={styles.divider} />

                <Pressable
                  onPress={confirmLogout}
                  disabled={loggingOut}
                  accessibilityLabel={t("settings.logoutA11yLabel")}
                  {...a11yState({ role: "button", disabled: loggingOut, busy: loggingOut })}
                  style={({ pressed }) => [
                    styles.accountBtn,
                    pressed && !loggingOut && styles.logoutPressed,
                    loggingOut && styles.accountBtnDisabled,
                  ]}
                >
                  <Text style={styles.logoutLabel} {...a11yHidden()}>
                    {t("settings.logout")}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={confirmDelete}
                  disabled={deleting}
                  accessibilityLabel={t("settings.deleteAccount")}
                  {...deleteHint.props}
                  {...a11yState({ role: "button", disabled: deleting, busy: deleting })}
                  style={({ pressed }) => [
                    styles.accountBtn,
                    pressed && !deleting && styles.deletePressed,
                    deleting && styles.accountBtnDisabled,
                  ]}
                >
                  {deleteHint.node}
                  <Text style={styles.deleteLabel} {...a11yHidden()}>
                    {deleting ? t("settings.deleting") : t("settings.deleteAccount")}
                  </Text>
                </Pressable>
              </>
            )}

            {appVersion && <Text style={styles.version}>{t("settings.version", { version: appVersion })}</Text>}
          </ScrollView>
        </View>
        {/* A Modal is its own stacking context, so the root banners cannot
            paint over it. */}
        <NotificationBanner notification={notification} onDismiss={dismissNotification} />
        <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
        <OfflineBanner overTable />
      </GestureHandlerRootView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.lg,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    maxHeight: "90%",
    ...Shadow.overlay,
  },
  body: {
    flexShrink: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.sm,
  },
  title: {
    ...Type.heading,
    color: Colors.gold,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  closeBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    marginRight: -Spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET_MIN,
    paddingVertical: Spacing.slim,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  icon: { width: 24, textAlign: "center" },
  label: { ...Type.bodyStrong, color: Colors.text },
  sublabel: { ...Type.caption },
  stackRow: { gap: Spacing.slim, paddingVertical: Spacing.slim },
  rowLabels: { flexShrink: 1 },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  bugBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
  },
  bugBtnText: { ...Type.bodyStrong, color: Colors.text },
  bugForm: { gap: Spacing.sm, marginTop: Spacing.sm },
  actions: { gap: Spacing.sm, marginTop: Spacing.sm },
  version: { ...Type.caption, textAlign: "center", marginTop: Spacing.sm },
  bugHint: { ...Type.body, fontSize: FontSize.sm, color: Colors.textMuted },
  bugInput: {
    ...Type.body,
    fontSize: FontSize.md,
    color: Colors.text,
    minHeight: BUG_INPUT_MIN_H,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    textAlignVertical: "top",
  },
  bugSend: {
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
    backgroundColor: Colors.goldMuted,
  },
  bugSendDisabled: { opacity: 0.5 },
  bugSendText: { ...Type.body, fontSize: FontSize.md, color: Colors.goldLit },
  accountBtn: {
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
  },
  accountBtnDisabled: { opacity: 0.5 },
  logoutPressed: { backgroundColor: Colors.goldGhost },
  // Leaving is reversible and deleting is not, so only one of the two is
  // allowed to read as an alarm.
  logoutLabel: { ...Type.body, color: Colors.text, textAlign: "center" },
  deletePressed: { backgroundColor: Colors.dangerDim + "1A" },
  deleteLabel: { ...Type.body, color: Colors.dangerDim, textAlign: "center" },
});
