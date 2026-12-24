import React, { useEffect, useRef, useState } from "react";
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
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import { useSettings } from "@/context/SettingsContext";
import { useBanner, useNotification } from "@/context/NotificationContext";
import { useAuth } from "@/context/AuthContext";
import NotificationBanner from "@/components/NotificationBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { isTableRoute } from "@/components/tableFrame";
import { Slider } from "@/components/Slider";
import { volumeText } from "@/lib/audioLevel";
import { Toggle } from "@/components/Toggle";
import { ChoiceChips } from "@/components/ChoiceChips";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { api } from "@/lib/query-client";
import { reportablePlatform } from "@/lib/errorReporting";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useMoreBelow } from "@/components/useMoreBelow";
import { hapticsAvailable } from "@/lib/platform";
import { uiFeedback } from "@/lib/device/feedback";
import { Colors, Enamel, IconSize, Spacing, Radius, FontSize, Opacity, Surface, Type, withAlpha } from "@/lib/theme";
import { SettingsRow } from "@/components/SettingsRow";
import { MenuButton } from "@/components/MenuButton";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { useTranslation, type Locale, type TranslationKey } from "@/lib/i18n";
import { registerForPush } from "@/lib/device/pushRegistration";
import { useOpenLegalPage } from "./useOpenLegalPage";
import { saveAccountExport } from "@/lib/saveAccountExport";
import type { LegalPage } from "@/shared/legalPages";
import type { MotionPreference } from "@/lib/accessibility";
import { TurnClockRow } from "./TurnClockRow";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import Constants from "expo-constants";
import { AppModal } from "./AppModal";
import { DialogCard, dialogBackdrop } from "./DialogCard";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Given, a row leads to how the game is played: home's, which has no other way there. */
  onRules?: () => void;
}

/** Room for a couple of sentences without the send button leaving the screen. */
const BUG_INPUT_MIN_H = 96;
const CARD_MAX_W = 400;
/** Two columns beside each other, wherever a window has the width for both. */
const CARD_WIDE_W = 720;
const WIDE_FROM = 640;
const ROW_H = 52;
const MORE_BELOW_H = 44;
const ICON_W = 22;

/** A one-tap action: its label, busy while it runs, and where it leads. */
function ActionRow({
  icon,
  label,
  hint,
  testID,
  onPress,
  leaves = false,
  busy = false,
  busyLabel,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  hint?: string;
  testID?: string;
  onPress: () => void;
  /** Opens outside the app, so the trailing glyph says so. */
  leaves?: boolean;
  busy?: boolean;
  busyLabel?: string;
}) {
  const a11yHint = useA11yHint(hint);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={busy}
      accessibilityLabel={label}
      {...a11yHint.props}
      {...a11yState({ role: "button", disabled: busy, busy })}
      style={({ pressed }) => [styles.actionRow, pressed && !busy && styles.rowPressed, busy && styles.rowBusy]}
    >
      {a11yHint.node}
      <Ionicons name={icon} size={IconSize.m} color={Colors.textSecondary} style={styles.icon} {...a11yHidden()} />
      <Text style={styles.actionLabel} {...a11yHidden()}>{busy && busyLabel ? busyLabel : label}</Text>
      <Ionicons
        name={leaves ? "open-outline" : "chevron-forward-outline"}
        size={IconSize.m}
        color={Colors.textMuted}
        {...a11yHidden()}
      />
    </Pressable>
  );
}

const MOTION_CHOICES: MotionPreference[] = ["system", "on", "off"];
const MOTION_LABELS: Record<MotionPreference, TranslationKey> = {
  system: "settings.motionSystem",
  on: "settings.motionReduced",
  off: "settings.motionFull",
};


export function SettingsModal({ visible, onClose, onRules }: Props) {
  const {
    soundVolume,
    musicVolume,
    hapticsEnabled,
    screenShake,
    fourColourSuits,
    setFourColourSuits,
    motion,
    setSoundVolume,
    setMusicVolume,
    setHapticsEnabled,
    setScreenShake,
    setMotion,
  } = useSettings();
  const { width: windowW } = useOrientedWindow();
  const wide = windowW >= WIDE_FROM;
  const { hasMore, scroller } = useMoreBelow(MORE_BELOW_H);
  const { logout, forgetSession, user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const appVersion = Constants.expoConfig?.version;
  const { showNotification, notifyError } = useNotification();
  const openLegalPage = useOpenLegalPage();
  const { notification, dismissNotification } = useBanner();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const accountDeleted = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { t, locale, setLocale, locales, localeLabels } = useTranslation();
  // "0%" reads as a level, not as off.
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
    accountDeleted.current = true;
    await forgetSession();
  }

  // Once the account is gone from the app, not once the request answers: NotificationProvider empties
  // its queue when the account changes, and takes a banner shown before that with it.
  useEffect(() => {
    if (user || !accountDeleted.current) return;
    accountDeleted.current = false;
    showNotification({ type: "game_info", title: t("settings.deletedTitle"), message: t("settings.deletedBody") });
    router.replace("/auth");
  }, [user, showNotification, router, t]);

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
    void setLocale(next);
    // The server renders a push with no client in the loop, so this device's
    // language has to be re-registered here or the next invite arrives in the
    // old one. A no-op on every platform that cannot receive a push.
    void registerForPush();
  }

  return (
    <AppModal visible={visible} onRequestClose={onClose} onBackdropPress={onClose} accessibilityLabel={t("settings.title")}>
      {/* A Modal renders in its own native window, outside the root view the
          gesture handler attaches to, so the volume sliders need their own. */}
      <GestureHandlerRootView style={styles.backdrop} pointerEvents="box-none">
        <DialogCard title={t("settings.title")} close={{ label: t("settings.closeA11yLabel"), onPress: onClose }} style={wide ? styles.cardWide : styles.card}>
          <ScrollView
            testID="settings-scroll"
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            {...scroller}
          >
            <View style={wide && styles.columns}>
              <View style={wide && styles.column}>
                <View style={styles.group}>
                  <SettingsRow
                    icon={soundVolume === 0 ? "volume-mute-outline" : "volume-high-outline"}
                    label={t("settings.sounds")}
                    hint={t("settings.soundsSubtitle")}
                    stacked
                  >
                    <Slider
                      value={soundVolume}
                      onValueChange={setSoundVolume}
                      a11yLabel={t("settings.volumeA11yLabel")}
                      valueText={volumeText(t, soundVolume)}
                    />
                  </SettingsRow>
                  <SettingsRow icon="musical-notes-outline" label={t("settings.music")} hint={t("settings.musicSubtitle")} stacked>
                    <Slider
                      value={musicVolume}
                      onValueChange={setMusicVolume}
                      a11yLabel={t("settings.musicVolumeA11yLabel")}
                      valueText={volumeText(t, musicVolume)}
                    />
                  </SettingsRow>
                </View>

                <View style={styles.group}>
                  {hapticsAvailable && (
                    <SettingsRow icon="phone-portrait-outline" label={t("settings.haptics")} hint={t("settings.hapticsSubtitle")}>
                      <Toggle
                        value={hapticsEnabled}
                        onValueChange={setHapticsEnabled}
                        a11yLabel={t("settings.hapticsA11yLabel")}
                        a11yHint={t("settings.hapticsA11yHint")}
                      />
                    </SettingsRow>
                  )}
                  <SettingsRow icon="pulse-outline" label={t("settings.screenShake")} hint={t("settings.screenShakeSubtitle")}>
                    <Toggle
                      value={screenShake}
                      onValueChange={setScreenShake}
                      a11yLabel={t("settings.screenShakeA11yLabel")}
                      a11yHint={t("settings.screenShakeA11yHint")}
                    />
                  </SettingsRow>
                  <SettingsRow icon="film-outline" label={t("settings.motion")} hint={t("settings.motionSubtitle")} stacked>
                    <ChoiceChips
                      choices={MOTION_CHOICES.map((v) => ({ value: v, label: t(MOTION_LABELS[v]) }))}
                      fill={false}
                      value={motion}
                      onChange={setMotion}
                      weight="caption"
                      a11yLabel={t("settings.motionA11yLabel")}
                    />
                  </SettingsRow>
                </View>

              </View>
              <View style={wide && styles.column}>
                <View style={styles.group}>
                  <TurnClockRow />
                  <SettingsRow icon="color-palette-outline" label={t("settings.fourColourSuits")} hint={t("settings.fourColourSuitsSubtitle")}>
                    <Toggle
                      value={fourColourSuits}
                      onValueChange={setFourColourSuits}
                      a11yLabel={t("settings.fourColourSuits")}
                      a11yHint={t("settings.fourColourSuitsA11yHint")}
                    />
                  </SettingsRow>
                  <SettingsRow icon="globe-outline" label={t("settings.language")} hint={t("settings.languageSubtitle")} stacked>
                    <ChoiceChips
                      choices={locales.map((code) => ({ value: code, label: localeLabels[code] }))}
                      value={locale}
                      onChange={handleSelectLocale}
                      weight="caption"
                    />
                  </SettingsRow>
                </View>

                <View style={styles.group}>
                  {onRules ? <ActionRow testID="home-how-to-play" icon="book-outline" label={t("home.howToPlay")} onPress={onRules} /> : null}
                  {/* Opened in place rather than in a Modal of its own: this screen
                      is already a Modal, and a second one over it is unreliable on
                      iOS. One tap either way. */}
                  <View>
                    <Pressable
                      onPress={() => {
                        uiFeedback("selection");
                        setBugOpen((open) => !open);
                      }}
                      accessibilityLabel={t("settings.reportBug")}
                      {...bugHint.props}
                      {...a11yState({ role: "button", expanded: bugOpen })}
                      style={({ pressed }) => [styles.actionRow, pressed && styles.rowPressed]}
                    >
                      {bugHint.node}
                      <Ionicons name="alert-circle-outline" size={IconSize.m} color={Colors.textSecondary} style={styles.icon} {...a11yHidden()} />
                      <Text style={styles.actionLabel} {...a11yHidden()}>{t("settings.reportBug")}</Text>
                      <Ionicons
                        name={bugOpen ? "chevron-up-outline" : "chevron-down-outline"}
                        size={IconSize.m}
                        color={Colors.textMuted}
                        {...a11yHidden()}
                      />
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
                        <MenuButton
                          label={sendingBug ? t("settings.reportBugSending") : t("settings.reportBugSend")}
                          accessibilityLabel={t("settings.reportBugSend")}
                          onPress={handleSendBugReport}
                          disabled={sendingBug || bugText.trim().length === 0}
                          size="sm"
                        />
                      </KeyboardAvoidingView>
                    )}
                  </View>
                  {user && (
                    <ActionRow
                      icon="download-outline"
                      label={t("settings.exportData")}
                      hint={t("settings.exportDataA11yHint")}
                      onPress={handleExport}
                      busy={exporting}
                      busyLabel={t("settings.exporting")}
                    />
                  )}
                  <ActionRow
                    icon="shield-outline"
                    label={t("legal.privacyPolicy")}
                    hint={t("legal.opensInBrowserA11yHint")}
                    onPress={() => showLegalPage("privacy")}
                    leaves
                  />
                  <ActionRow
                    icon="document-text-outline"
                    label={t("legal.terms")}
                    hint={t("legal.opensInBrowserA11yHint")}
                    onPress={() => showLegalPage("terms")}
                    leaves
                  />
                </View>

                {user && (
                  <View style={styles.group}>
                    <Pressable
                      onPress={confirmLogout}
                      disabled={loggingOut}
                      accessibilityLabel={t("settings.logoutA11yLabel")}
                      {...a11yState({ role: "button", disabled: loggingOut, busy: loggingOut })}
                      style={({ pressed }) => [
                        styles.actionRow,
                        pressed && !loggingOut && styles.rowPressed,
                        loggingOut && styles.rowBusy,
                      ]}
                    >
                      <Ionicons name="log-out-outline" size={IconSize.m} color={Colors.textSecondary} style={styles.icon} {...a11yHidden()} />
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
                        styles.actionRow,
                        pressed && !deleting && styles.deletePressed,
                        deleting && styles.rowBusy,
                      ]}
                    >
                      {deleteHint.node}
                      <Ionicons name="trash-outline" size={IconSize.m} color={Colors.dangerDim} style={styles.icon} {...a11yHidden()} />
                      <Text style={styles.deleteLabel} {...a11yHidden()}>
                        {deleting ? t("settings.deleting") : t("settings.deleteAccount")}
                      </Text>
                    </Pressable>
                  </View>
                )}

                {appVersion && <Text style={styles.version}>{t("settings.version", { version: appVersion })}</Text>}
              </View>
            </View>
          </ScrollView>
          {hasMore && <LinearGradient testID="settings-more-below" pointerEvents="none" colors={[withAlpha(Enamel.ground, 0), Enamel.ground]} style={styles.moreBelow} {...a11yHidden()} />}
        </DialogCard>
        {/* A Modal is its own stacking context, so the root banners cannot
            paint over it. */}
        <NotificationBanner notification={notification} onDismiss={dismissNotification} onTable={isTableRoute(pathname)} />
        <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
        <OfflineBanner overTable />
      </GestureHandlerRootView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...dialogBackdrop, padding: Spacing.md },
  card: { maxWidth: CARD_MAX_W, maxHeight: "96%", paddingBottom: Spacing.snug, gap: Spacing.sm },
  cardWide: { maxWidth: CARD_WIDE_W, maxHeight: "96%", paddingBottom: Spacing.snug, gap: Spacing.sm },
  columns: { flexDirection: "row", gap: Spacing.lg },
  column: { flex: 1 },
  body: { flexShrink: 1 },
  moreBelow: { position: "absolute", left: Spacing.lg, right: Spacing.lg, bottom: Spacing.snug, height: MORE_BELOW_H },
  bodyContent: { gap: Spacing.cosy, paddingBottom: Spacing.lg },
  group: {
    paddingHorizontal: Spacing.cosy,
  },
  icon: { width: ICON_W, textAlign: "center" },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.cosy,
    minHeight: ROW_H,
    marginHorizontal: -Spacing.cosy,
    paddingHorizontal: Spacing.cosy,
  },
  actionLabel: { ...Type.subheading, color: Colors.text, flex: 1 },
  rowPressed: { backgroundColor: Colors.fill },
  rowBusy: { opacity: Opacity.disabled },
  bugForm: { gap: Spacing.sm, paddingBottom: Spacing.cosy },
  version: { ...Type.caption, textAlign: "center", marginTop: Spacing.xs },
  bugHint: { ...Type.body, color: Colors.textMuted },
  bugInput: {
    ...Type.body,
    fontSize: FontSize.md,
    color: Colors.text,
    minHeight: BUG_INPUT_MIN_H,
    padding: Spacing.cosy,
    borderRadius: Radius.md,
    ...Surface.sunk,
    textAlignVertical: "top",
  },
  // Leaving is reversible and deleting is not, so only one of the two is
  // allowed to read as an alarm.
  logoutLabel: { ...Type.subheading, color: Colors.text, flex: 1 },
  deletePressed: { backgroundColor: Colors.dangerFill },
  deleteLabel: { ...Type.subheading, color: Colors.dangerDim, flex: 1 },
});
