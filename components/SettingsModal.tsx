import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useRouter } from "expo-router";
import Constants from "expo-constants";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useNotification } from "@/context/NotificationContext";
import { useAuth } from "@/context/AuthContext";
import { AppModal } from "@/components/AppModal";
import { AddEmailDialog, ChangePasswordDialog, VerifyEmailDialog } from "@/components/AccountDialogs";
import { BugForm } from "@/components/BugForm";
import { ModalBanner } from "@/components/ModalBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import type { HomeMode } from "@/components/homeMenuModel";
import { MenuFrame } from "@/components/MenuLayout";
import { PageRoom } from "@/components/PageRoom";
import { HEADER_TABS_H, usePage } from "@/components/pageFrame";
import { Sunk, Track } from "@/components/parts/Track";
import { NEUTRAL_ROOM } from "@/components/roomMode";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SettingsControls } from "@/components/SettingsControls";
import { SettingsKeys, type SettingsAction } from "@/components/SettingsKeys";
import { useTextRoom } from "@/components/textRoom";
import { useOpenLegalPage } from "@/components/useOpenLegalPage";
import { shouldShowAddEmailCard, shouldShowVerifyEmailCard } from "@/lib/emailNudge";
import { api } from "@/lib/query-client";
import { useTranslation } from "@/lib/i18n";
import { saveAccountExport } from "@/lib/saveAccountExport";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Enamel, IconSize, Radius, Spacing, Type } from "@/lib/theme";

type SettingsView = "game" | "help";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Given, a row leads to how the game is played: home's, which has no other way there. */
  onRules?: () => void;
  /** Whose room it opens in. */
  room?: HomeMode;
  /** What it opens on: what a player sets, unless they come for their account. */
  first?: SettingsView;
}

/** The controls as they are drawn on a phone lying down stand in this much; more draws them larger, up to `most`. */
const CONSOLE = { h: 262, least: 0.9, most: 1.35 };

export function SettingsModal({ visible, onClose, onRules, room = NEUTRAL_ROOM, first = "game" }: Props) {
  const { logout, forgetSession, user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const { showNotification, notifyError } = useNotification();
  const openLegalPage = useOpenLegalPage();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const accountDeleted = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { t } = useTranslation();
  const [view, setView] = useState(first);
  const [bugOpen, setBugOpen] = useState(false);
  const [asked, setAsked] = useState<"password" | "addEmail" | "verifyEmail" | null>(null);
  const [bugText, setBugText] = useState("");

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
    showNotification({ type: "done", title: t("settings.deletedTitle"), message: t("settings.deletedBody") });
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

  function toCode() {
    setAsked(null);
    onClose();
    router.push("/verify-email");
  }

  function confirmLogout() {
    setConfirming({
      title: t("settings.logoutConfirmTitle"),
      body: t("settings.logoutConfirmBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("settings.logout"),
      plain: true,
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

  const appVersion = Constants.expoConfig?.version;
  const version = appVersion ? (
    <View style={styles.version}>
      <Sunk corner={Radius.md} />
      <Text style={styles.versionWords}>{t("settings.version", { version: appVersion })}</Text>
    </View>
  ) : null;
  const actions: SettingsAction[] = [
    ...(onRules ? [{ icon: <Ionicons name="book-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, rank: "asked" as const, word: t("home.howToPlay"), onPress: onRules, testID: "home-how-to-play" }] : []),
    { icon: <Ionicons name="chatbubble-ellipses-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, rank: "asked", word: t("settings.reportBug"), hint: t("settings.reportBugA11yHint"), onPress: () => setBugOpen(true) },
    ...(user
      ? [
          ...(shouldShowVerifyEmailCard(user) ? [{ icon: null, rank: "theirs" as const, word: t("profile.verifyEmailTitle"), onPress: () => setAsked("verifyEmail") }] : []),
          ...(shouldShowAddEmailCard(user) ? [{ icon: null, rank: "theirs" as const, word: t("profile.addEmailTitle"), onPress: () => setAsked("addEmail") }] : []),
          { icon: <Ionicons name="lock-closed-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, rank: "account" as const, word: t("profile.changePasswordAction"), onPress: () => setAsked("password") },
          { icon: <Ionicons name="download-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, rank: "account" as const, word: exporting ? t("settings.exporting") : t("settings.exportDataShort"), label: t("settings.exportData"), hint: t("settings.exportDataA11yHint"), busy: exporting, onPress: handleExport },
          { icon: <Ionicons name="log-out-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("settings.logout"), label: t("settings.logoutA11yLabel"), busy: loggingOut, onPress: confirmLogout },
        ]
      : []),
    { icon: <Ionicons name="shield-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("legal.privacyShort"), label: t("legal.privacyPolicy"), hint: t("legal.opensInBrowserA11yHint"), onPress: () => void openLegalPage("privacy") },
    { icon: <Ionicons name="document-text-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("legal.termsShort"), label: t("legal.terms"), hint: t("legal.opensInBrowserA11yHint"), onPress: () => void openLegalPage("terms") },
    ...(user
      ? [
          { icon: <Ionicons name="trash-outline" size={IconSize.m} color={Colors.dangerDim} {...a11yHidden()} />, word: deleting ? t("settings.deleting") : t("settings.deleteAccount"), label: t("settings.deleteAccount"), hint: t("settings.deleteAccountA11yHint"), busy: deleting, rank: "final" as const, onPress: confirmDelete },
        ]
      : []),
  ];

  return (
    <AppModal visible={visible} onRequestClose={onClose} onBackdropPress={onClose} animation="none" page accessibilityLabel={t("settings.title")}>
      {/* A Modal renders in its own native window, outside the root view the
          gesture handler attaches to, so the volume sliders need their own. */}
      <GestureHandlerRootView style={styles.page} pointerEvents="box-none">
        <PageRoom mode={room}>
          {bugOpen ? (
            <BugForm
              text={bugText}
              onText={setBugText}
              onSent={() => {
                setBugOpen(false);
                setBugText("");
              }}
              onBack={() => setBugOpen(false)}
            />
          ) : (
            <SettingsPage view={view} onView={setView} actions={actions} name={user?.username ?? null} version={version} onClose={onClose} />
          )}
        </PageRoom>
        <ModalBanner over="tabbed" />
        {user && (
          <>
            <ChangePasswordDialog open={asked === "password"} onClose={() => setAsked(null)} />
            <AddEmailDialog open={asked === "addEmail"} onClose={() => setAsked(null)} onAdded={toCode} />
            {user.email && <VerifyEmailDialog open={asked === "verifyEmail"} onClose={() => setAsked(null)} email={user.email} onCode={toCode} />}
          </>
        )}
        <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
        {bugOpen && <OfflineBanner over="page" overTable />}
      </GestureHandlerRootView>
    </AppModal>
  );
}

/** What a player sets, and behind the track in the title row what is not a setting: neither view scrolls on any phone lying down. */
function SettingsPage({ view, onView, actions, name, version, onClose }: { view: SettingsView; onView: (view: SettingsView) => void; actions: readonly SettingsAction[]; name: string | null; version: React.ReactNode; onClose: () => void }) {
  const { t } = useTranslation();
  const page = usePage();
  const { lying, h } = page;
  const large = useTextRoom() > 1;
  const k = lying ? Math.max(CONSOLE.least, Math.min(CONSOLE.most, h / CONSOLE.h)) : 1;
  return (
    <MenuFrame
      open
      scrollTestID="settings-scroll"
      header={
        <ScreenHeader
          title={t("settings.title")}
          onBack={onClose}
          backLabel={t("settings.closeA11yLabel")}
          tabs={<Track views options={[{ value: "game", label: t("settings.viewGame") }, { value: "help", label: t("settings.viewHelp") }]} value={view} onChange={onView} a11yLabel={t("settings.title")} />}
        />
      }
      style={styles.body}
    >
      {view === "game" ? (
        <SettingsControls lying={lying && !large} k={k} />
      ) : (
        <SettingsKeys actions={actions} name={name} page={lying ? page : { ...page, h: page.h - HEADER_TABS_H }} foot={version} />
      )}
    </MenuFrame>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  /** The last thing on it has a side of its own under it. */
  body: { gap: Spacing.md, paddingBottom: Spacing.xs },
  version: { alignSelf: "flex-start", paddingHorizontal: Spacing.cosy, paddingVertical: Spacing.sm },
  versionWords: { ...Type.caption, color: Colors.text },
});
