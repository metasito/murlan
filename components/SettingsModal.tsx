import React, { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Constants from "expo-constants";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useNotification } from "@/context/NotificationContext";
import { useAuth } from "@/context/AuthContext";
import { AddEmailDialog, ChangePasswordDialog, VerifyEmailDialog } from "@/components/AccountDialogs";
import { BugForm } from "@/components/BugForm";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { MenuFrame } from "@/components/MenuLayout";
import { PageRoom } from "@/components/PageRoom";
import { useOpenPage } from "@/components/pageFlight";
import { HEADER_TABS_H, usePage, type Page } from "@/components/pageFrame";
import { Track } from "@/components/parts/Track";
import { PressBeside } from "@/components/PressBeside";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SettingsControls } from "@/components/SettingsControls";
import { SwitchVisual } from "@/components/SwitchVisual";
import { serverErrorMessage } from "@/lib/apiError";
import { AccountKeys, HelpKeys, VERSION_H, type SettingsAction } from "@/components/SettingsKeys";
import { useTextRoom } from "@/components/textRoom";
import { useOpenLegalPage } from "@/components/useOpenLegalPage";
import { forgetGameCenterSender } from "@/lib/device/gameCenter";
import { shouldShowAddEmailCard, shouldShowVerifyEmailCard } from "@/lib/emailNudge";
import { api } from "@/lib/query-client";
import { leaveScreen } from "@/lib/goHome";
import { useTranslation } from "@/lib/i18n";
import { clipOverflow } from "@/lib/platform";
import { saveAccountExport } from "@/lib/saveAccountExport";
import { useSystemBack } from "@/lib/useBackGuard";
import { useInFront } from "@/lib/useInFront";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Enamel, IconSize, Menu, Spacing, Type } from "@/lib/theme";

const VIEWS = ["game", "account", "help"] as const;
type SettingsView = (typeof VIEWS)[number];

/** The controls stand in `h` as they are drawn; a lower page draws them smaller, and one from `roomy` on larger, up to `most`. */
const CONSOLE = { h: 236, least: 0.9, roomy: 400, most: 1.35 };

/** Outlives the page, which a swipe from an iPhone's edge takes away mid-sentence; `by` keeps it from the next account. */
let draft = { by: "", text: "" };

export function SettingsModal() {
  const { logout, forgetSession, user, letFriendsWatch } = useAuth();
  const [exporting, setExporting] = useState(false);
  const { showNotification, notifyError } = useNotification();
  const openLegalPage = useOpenLegalPage();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  /** What it opens on: what a player sets, unless they come for their account. */
  const { view: first } = useLocalSearchParams<{ view?: string }>();
  const openPage = useOpenPage();
  const [deleting, setDeleting] = useState(false);
  const accountDeleted = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { t } = useTranslation();
  const [view, setView] = useState<SettingsView>(() => VIEWS.find((of) => of === first) ?? "game");
  const [bugOpen, setBugOpen] = useState(false);
  const [asked, setAsked] = useState<"password" | "addEmail" | "verifyEmail" | null>(null);
  const [bug, setBug] = useState(() => draft);
  const bugText = bug.by === (user?.id ?? "") ? bug.text : "";
  function writeBug(text: string) {
    draft = { by: user?.id ?? "", text };
    setBug(draft);
  }
  const closeBug = useCallback(() => setBugOpen(false), []);
  // Here and not in the form: what this screen asks to be told of Back stands over what the page under it asks.
  useSystemBack(useInFront() && bugOpen, closeBug);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setLoggingOut(false);
      openPage("/auth");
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
    accountDeleted.current = true;
    if (user) await forgetGameCenterSender(user.id).catch(() => {});
    await forgetSession();
    setDeleting(false);
  }

  // Once the account is gone from the app, not once the request answers: NotificationProvider empties
  // its queue when the account changes, and takes a banner shown before that with it.
  useEffect(() => {
    if (user || !accountDeleted.current) return;
    accountDeleted.current = false;
    showNotification({ type: "done", title: t("settings.deletedTitle"), brief: t("settings.deletedTitle"), message: t("settings.deletedBody") });
    openPage("/auth");
  }, [user, showNotification, openPage, t]);

  // Shown as pressed while the server is asked, and as it stood where that fails.
  const [asking, setAsking] = useState<boolean | null>(null);
  const mayWatch = asking ?? user?.friendsMayWatch !== false;
  async function letWatch(allowed: boolean) {
    setAsking(allowed);
    try {
      await letFriendsWatch(allowed);
    } catch (e: unknown) {
      notifyError(serverErrorMessage(e, t("common.error")));
    }
    setAsking(null);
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

  function toCode() {
    setAsked(null);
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
      confirmLabel: t("settings.deleteConfirmKey"),
      confirmA11yLabel: t("settings.deleteAccount"),
      destructive: true,
      onConfirm: handleDeleteAccount,
    });
  }

  const appVersion = Constants.expoConfig?.version;
  const version = appVersion ? <Text style={styles.version}>{t("settings.version", { version: appVersion })}</Text> : null;
  const lookedAfter: SettingsAction[][] = user
    ? [
        ...(shouldShowVerifyEmailCard(user) ? [[{ icon: <Ionicons name="mail-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("profile.verifyEmailTitle"), onPress: () => setAsked("verifyEmail") }]] : []),
        ...(shouldShowAddEmailCard(user) ? [[{ icon: <Ionicons name="mail-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("profile.addEmailTitle"), onPress: () => setAsked("addEmail") }]] : []),
        [
          ...(user.hasPassword === false ? [] : [{ icon: <Ionicons name="lock-closed-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("profile.changePasswordAction"), onPress: () => setAsked("password") }]),
          { icon: <Ionicons name="download-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: exporting ? t("settings.exporting") : t("settings.exportDataShort"), label: t("settings.exportData"), hint: t("settings.exportDataA11yHint"), busy: exporting, onPress: handleExport },
        ],
        [{ icon: <SwitchVisual on={mayWatch} scale={0.8} />, word: t("settings.friendsMayWatch"), hint: t("settings.friendsMayWatchA11yHint"), on: mayWatch, busy: asking !== null, onPress: () => void letWatch(!mayWatch) },
          { icon: <Ionicons name="log-out-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("settings.logout"), label: t("settings.logoutA11yLabel"), busy: loggingOut, onPress: confirmLogout }],
      ]
    : [];
  const final: SettingsAction = { icon: <Ionicons name="trash-outline" size={IconSize.m} color={Colors.dangerDim} {...a11yHidden()} />, word: deleting ? t("settings.deleting") : t("settings.deleteAccount"), label: t("settings.deleteAccount"), hint: t("settings.deleteAccountA11yHint"), busy: deleting, onPress: confirmDelete };
  const helps: SettingsAction[][] = [
    [{ icon: <Ionicons name="book-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("home.howToPlay"), onPress: () => openPage("/rules"), testID: "home-how-to-play" }],
    [{ icon: <Ionicons name="chatbubble-ellipses-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("settings.reportBug"), hint: t("settings.reportBugA11yHint"), onPress: () => setBugOpen(true) }],
    [
      { icon: <Ionicons name="shield-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("legal.privacyShort"), label: t("legal.privacyPolicy"), hint: t("legal.opensInBrowserA11yHint"), onPress: () => void openLegalPage("privacy") },
      { icon: <Ionicons name="document-text-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />, word: t("legal.termsShort"), label: t("legal.terms"), hint: t("legal.opensInBrowserA11yHint"), onPress: () => void openLegalPage("terms") },
    ],
  ];

  return (
    <View style={[styles.page, clipOverflow]} role="main">
      <PressBeside onPress={bugOpen ? closeBug : leaveScreen} />
      <PageRoom>
        {bugOpen ? (
          <BugForm
            text={bugText}
            onText={writeBug}
            onSent={() => {
              setBugOpen(false);
              writeBug("");
            }}
            onBack={closeBug}
          />
        ) : (
          <SettingsPage
            view={view}
            onView={setView}
            account={(page) => <AccountKeys page={page} user={user} rows={lookedAfter} last={final} onSignIn={() => openPage("/auth")} />}
            help={(page) => <HelpKeys page={page} rows={helps} foot={version} onTutorial={() => openPage("/tutorial")} />}
          />
        )}
      </PageRoom>
      {user && (
        <>
          <ChangePasswordDialog open={asked === "password"} onClose={() => setAsked(null)} />
          <AddEmailDialog open={asked === "addEmail"} onClose={() => setAsked(null)} onAdded={toCode} />
          {user.email && <VerifyEmailDialog open={asked === "verifyEmail"} onClose={() => setAsked(null)} email={user.email} onCode={toCode} />}
        </>
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </View>
  );
}

/** What a player sets, their account, and where to look for help: no view scrolls on any phone lying down. */
function SettingsPage({ view, onView, account, help }: { view: SettingsView; onView: (view: SettingsView) => void; account: (page: Page) => React.ReactNode; help: (page: Page) => React.ReactNode }) {
  const { t } = useTranslation();
  const page = usePage();
  const { lying, h } = page;
  const large = useTextRoom() > 1;
  const k = lying ? Math.max(CONSOLE.least, Math.min(h < CONSOLE.roomy ? 1 : CONSOLE.most, h / (h < CONSOLE.roomy ? CONSOLE.h : CONSOLE.roomy))) : 1;
  return (
    <MenuFrame
      open
      onBeside={leaveScreen}
      scrollTestID="settings-scroll"
      header={
        <ScreenHeader
          title={t("settings.title")}
          backLabel={t("settings.closeA11yLabel")}
          tabs={<Track views options={[{ value: "game", label: t("settings.viewGame") }, { value: "account", label: t("settings.viewAccount") }, { value: "help", label: t("settings.viewHelp") }]} value={view} onChange={onView} a11yLabel={t("settings.title")} />}
        />
      }
      style={styles.body}
    >
      {view === "game" ? (
        <SettingsControls lying={lying && !large} h={h - Spacing.xs} k={k} />
      ) : (
        (view === "account" ? account : help)(lying ? page : { ...page, h: page.h - HEADER_TABS_H })
      )}
    </MenuFrame>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, overflow: "hidden" },
  /** The last thing on it has a side of its own under it. */
  body: { gap: Spacing.md, paddingBottom: Spacing.xs },
  version: { ...Type.body, lineHeight: VERSION_H, color: Menu.words, textAlign: "right" },
});
