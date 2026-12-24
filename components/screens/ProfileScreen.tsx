import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Pressable,
} from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { useNotification } from "@/context/NotificationContext";
import { Colors, Font, IconSize, Spacing, Radius, FontSize, Type, Motion, pressDim, Surface, TOUCH_TARGET_MIN } from "@/lib/theme";
import { HEADER_TABS_H, ScreenHeader } from "@/components/ScreenHeader";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { Track } from "@/components/parts/Track";
import { nameFit } from "@/components/nameFit";
import { MenuLayout } from "@/components/MenuLayout";
import { usePage, type Page } from "@/components/pageFrame";
import { useTextRoom } from "@/components/textRoom";
import { frameWidth } from "@/components/parts/Frame";
import { LookGround, lookFits, LookStage } from "@/components/LookTable";
import { Placing } from "@/components/PlaceMedal";
import { OwnCard } from "@/components/parts/OwnCard";
import { useSettings } from "@/context/SettingsContext";
import { MenuCard } from "@/components/MenuCard";
import { AppModal } from "@/components/AppModal";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { markStale, queryKey, stale, useApi } from "@/lib/queries";
import {
  recentForm,
  placementDistribution,
  byPlayerCount,
  newestFirst,
  RECENT_FORM_LIMIT,
} from "@/lib/profileStats";
import { MenuButton } from "@/components/MenuButton";
import { IconButton } from "@/components/IconButton";
import { LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { getLocale, useTranslation } from "@/lib/i18n";
import { relativeTime } from "@/lib/relativeTime";
import type { TranslationKey } from "@/lib/i18n";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { RatingSummary } from "@/components/RatingSummary";
import { a11yGroup, a11yHidden, a11yInvalid } from "@/lib/a11y";
import { shouldShowAddEmailCard, shouldShowVerifyEmailCard } from "@/lib/emailNudge";
import { HistoryRow } from "@/components/HistoryRow";
import { serverErrorMessage } from "@/lib/apiError";
import { useFormErrors } from "@/lib/useFormErrors";
import { FieldError, FormField, fieldStyles } from "@/components/FormField";
import { api } from "@/lib/query-client";
import { PASSWORD_MIN } from "@/shared/passwordLength";
import { USERNAME_MAX } from "@/shared/username";
import { placementColor, positionLabel } from "@/lib/placement";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";

/** How many hands the card lists before the door out to the rest. */
const HISTORY_ROWS_SHOWN = 5;


/** The floor a stat tile and an achievement row read at. Neither takes a press. */
const READABLE_ROW_H = 44;
const STAT_ROW_H = 32;
const FORM_KEY_W = 34;
const FORM_VALUE_W = 28;
const MODAL_INPUT_H = 52;


const OWN_CARD_UPRIGHT = 84;
/** Under the player's card: their name and the key beside it. */
const NAME_H = 56;
/** Its face is wider than the one names are fitted for. */
const NAME_FACE = 0.85;
/** The key to an account, small in the title row. */
const SIGN_IN = { w: 176, words: 14 };
const PLACING = 34;

/** One of the three figures a player is known by. */
function Figure({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.figure} {...a11yGroup(`${label}: ${value}`)}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={styles.figureValue} {...a11yHidden()}>{value}</Text>
      <Text style={styles.figureLabel} {...a11yHidden()}>{label}</Text>
    </View>
  );
}

function StatRow({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.statRow} {...a11yGroup(`${label}: ${value}`)}>
      <Text style={styles.statLabel} {...a11yHidden()}>{label}</Text>
      <Text style={styles.statValue} {...a11yHidden()}>{value}</Text>
    </View>
  );
}

/** The signed-in player, and the one control that changes who they are. */
function UserCard({ user, room, editing, onDone }: { user: { username: string }; /** What the name has beside its key. */ room: number; editing: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const { rename } = useAuth();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(user.username);
  const [error, setError] = useState<string | null>(null);

  const { busy: saving, submit: save, field: saveField } = useGuardedSubmit(async () => {
    const name = draft.trim();
    if (name === user.username) {
      onDone();
      return;
    }
    setError(null);
    try {
      await rename(name);
      markStale(queryClient, stale.afterRename);
      onDone();
    } catch (e: unknown) {
      setError(serverErrorMessage(e, t("profile.renameFailed")));
    }
  });

  if (!editing) {
    return (
      <View style={styles.name} {...a11yGroup(t("profile.loggedInAs", { username: user.username }))}>
        <Text style={[styles.username, { fontSize: nameFit(user.username, room * NAME_FACE, Type.heading.fontSize) }]} numberOfLines={1} adjustsFontSizeToFit {...a11yHidden()}>
          {user.username}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.renameCard}>
      <FormField label={t("auth.usernameLabel")} icon="person-outline" error={error ?? undefined}>
        <TextInput
          style={fieldStyles.input}
          value={draft}
          onChangeText={(v) => {
            setDraft(v);
            setError(null);
          }}
          placeholder={t("profile.renamePlaceholder")}
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          maxLength={USERNAME_MAX}
          returnKeyType="done"
          {...saveField}
          {...a11yInvalid(!!error)}
          accessibilityLabel={t("auth.usernameLabel")}
          testID="input-rename"
        />
      </FormField>

      <View style={styles.renameActions}>
        <View style={styles.modalAction}>
          <MenuButton
            label={t("common.cancel")}
            variant="ghost"
            style={styles.renameKey}
            onPress={() => onDone()}
            disabled={saving}
          />
        </View>
        <View style={styles.modalAction}>
          <MenuButton
            label={saving ? t("profile.renameSaving") : t("common.save")}
            style={styles.renameKey}
            onPress={save}
            disabled={saving}
          />
        </View>
      </View>
    </View>
  );
}

/**
 * A logged-in user who still knows their current password sets a new one.
 * Requires the current password (a live session alone is not proof of intent
 * to change a credential — server/http/routes/auth.ts's change-password route) and
 * clears every other session for the account on success.
 */
function ChangePasswordCard() {
  const { t } = useTranslation();
  const { changePassword } = useAuth();
  const { showNotification } = useNotification();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const errors = useFormErrors(["currentPassword", "newPassword"]);

  const { busy: saving, submit, field: submitField } = useGuardedSubmit(async () => {
    errors.dismiss();
    try {
      await changePassword(currentPassword, newPassword);
      setOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      showNotification({
        type: "game_info",
        title: t("profile.passwordChangedTitle"),
        message: t("profile.passwordChangedBody"),
      });
    } catch (e: unknown) {
      errors.refuse(e, t("profile.changePasswordFailed"));
    }
  });

  function close() {
    if (saving) return;
    setOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    errors.dismiss();
  }

  return (
    <>
      <MenuCard title={t("profile.securityTitle")}>
        <MenuButton
          label={t("profile.changePasswordAction")}
          variant="secondary"
          onPress={() => setOpen(true)}
        />
      </MenuCard>

      <AppModal visible={open} onRequestClose={close} onBackdropPress={close} accessibilityLabel={t("profile.changePasswordModalTitle")}>
        <View style={styles.modalBackdrop} pointerEvents="box-none">
          <DialogCard title={t("profile.changePasswordModalTitle")}>
            <TextInput
              style={styles.modalInput}
              value={currentPassword}
              onChangeText={(v) => { setCurrentPassword(v); errors.dismiss(); }}
              placeholder={t("profile.changePasswordCurrentPlaceholder")}
              placeholderTextColor={Colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              accessibilityLabel={t("profile.changePasswordCurrentA11yLabel")}
              editable={!saving}
              {...a11yInvalid(!!errors.fields.currentPassword)}
              testID="input-current-password"
            />
            {errors.fields.currentPassword && (
              <FieldError text={errors.fields.currentPassword} testID="current-password-error" />
            )}
            <TextInput
              style={styles.modalInput}
              value={newPassword}
              onChangeText={(v) => { setNewPassword(v); errors.dismiss(); }}
              placeholder={t("profile.changePasswordNewPlaceholder")}
              placeholderTextColor={Colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              accessibilityLabel={t("profile.changePasswordNewA11yLabel")}
              {...submitField}
              {...a11yInvalid(!!errors.fields.newPassword)}
              testID="input-new-password"
            />
            {errors.fields.newPassword ? (
              <FieldError text={errors.fields.newPassword} testID="change-password-field-error" />
            ) : (
              <Text style={styles.modalHint}>{t("auth.passwordRule", { min: PASSWORD_MIN })}</Text>
            )}

            {errors.form && (
              <Text style={styles.modalError} accessibilityLiveRegion="polite" testID="change-password-error">
                {errors.form}
              </Text>
            )}

            <View style={styles.modalActions}>
              <View style={styles.modalAction}>
                <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} disabled={saving} />
              </View>
              <View style={styles.modalAction}>
                <MenuButton
                  label={saving ? t("profile.changePasswordSaving") : t("common.save")}
                  onPress={submit}
                  disabled={saving || !currentPassword || !newPassword}
                />
              </View>
            </View>
          </DialogCard>
        </View>
      </AppModal>
    </>
  );
}

/**
 * The non-blocking nudge for an account that predates the email requirement
 * (#863, `lib/emailNudge.ts`) — never a login wall, never an `Alert`. Submitting
 * mints an `email_verify` token and sends it through the same machinery signup
 * uses; server/http/routes/auth.ts's `POST auth/verify-email` (reached from the emailed
 * link, not from this screen) is what redeems it and makes the card disappear
 * on the next `GET auth/me`.
 */
function AddEmailCard() {
  const { t } = useTranslation();
  const { addEmail } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { busy: saving, submit, field: submitField } = useGuardedSubmit(async () => {
    setError(null);
    try {
      await addEmail(email.trim());
      setOpen(false);
      setEmail("");
      // A freshly-added address has nothing verified yet — straight into the
      // screen that redeems the code rather than leaving the player to find
      // the card below on their own.
      router.push("/verify-email");
    } catch (e: unknown) {
      setError(serverErrorMessage(e, t("profile.addEmailFailed")));
    }
  });

  function close() {
    if (saving) return;
    setOpen(false);
    setEmail("");
    setError(null);
  }

  return (
    <>
      <MenuCard title={t("profile.addEmailTitle")}>
        <Text style={styles.addEmailBody}>{t("profile.addEmailBody")}</Text>
        <MenuButton
          label={t("profile.addEmailAction")}
          variant="secondary"
          onPress={() => setOpen(true)}
        />
      </MenuCard>

      <AppModal visible={open} onRequestClose={close} onBackdropPress={close} accessibilityLabel={t("profile.addEmailModalTitle")}>
        <View style={styles.modalBackdrop} pointerEvents="box-none">
          <DialogCard title={t("profile.addEmailModalTitle")}>
            <TextInput
              style={styles.modalInput}
              value={email}
              onChangeText={(v) => { setEmail(v); setError(null); }}
              placeholder={t("profile.addEmailPlaceholder")}
              placeholderTextColor={Colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="done"
              accessibilityLabel={t("profile.addEmailA11yLabel")}
              {...submitField}
              testID="input-add-email"
            />

            {error && (
              <Text style={styles.modalError} accessibilityLiveRegion="polite" testID="add-email-error">
                {error}
              </Text>
            )}

            <View style={styles.modalActions}>
              <View style={styles.modalAction}>
                <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} disabled={saving} />
              </View>
              <View style={styles.modalAction}>
                <MenuButton
                  label={saving ? t("profile.addEmailSaving") : t("common.save")}
                  onPress={submit}
                  disabled={saving || !email.trim()}
                />
              </View>
            </View>
          </DialogCard>
        </View>
      </AppModal>
    </>
  );
}

/**
 * #893: the state a player returns to the app in, having read the
 * verification mail on another device — an address is on the row, but
 * nothing has redeemed its token yet.
 */
function VerifyEmailCard({ email }: { email: string }) {
  const { t } = useTranslation();
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resend() {
    setResending(true);
    setError(null);
    try {
      await api("POST auth/resend-verification", { body: { locale: getLocale() } });
      setResent(true);
    } catch (e: unknown) {
      setResent(false);
      setError(serverErrorMessage(e, t("profile.verifyEmailResendFailed")));
    }
    setResending(false);
  }

  return (
    <MenuCard title={t("profile.verifyEmailTitle")}>
      <Text style={styles.addEmailBody}>{t("profile.verifyEmailBody", { email })}</Text>

      {error && (
        <Text style={styles.modalError} accessibilityLiveRegion="polite" testID="verify-email-resend-error">
          {error}
        </Text>
      )}
      {resent && !error && (
        <Text style={styles.verifyEmailResentNotice} accessibilityLiveRegion="polite">
          {t("profile.verifyEmailResendSuccess")}
        </Text>
      )}

      <View style={styles.stackedActions}>
        <MenuButton
          label={t("profile.verifyEmailEnterCode")}
          onPress={() => router.push("/verify-email")}
        />
        <MenuButton
          label={resending ? t("profile.verifyEmailResendSaving") : t("profile.verifyEmailResend")}
          variant="secondary"
          onPress={resend}
          disabled={resending}
        />
      </View>
    </MenuCard>
  );
}

/** The player themself. */
function Own({ user, page }: { user: { username: string }; page: Page }) {
  const { t } = useTranslation();
  const { cardBack } = useSettings();
  const { lying, w } = page;
  const [renaming, setRenaming] = useState(false);
  return (
    <View style={[styles.own, !lying && !renaming && styles.ownUpright]}>
      {renaming ? null : (
        <OwnCard name={user.username} back={cardBack} w={lying ? frameWidth(page, NAME_H) : OWN_CARD_UPRIGHT} label={t("profile.turnCardA11yLabel")} />
      )}
      <View style={[styles.named, renaming && styles.renaming]}>
        <UserCard key={String(renaming)} user={user} room={w - TOUCH_TARGET_MIN - Spacing.sm} editing={renaming} onDone={() => setRenaming(false)} />
        {!renaming && <IconButton name="pencil-outline" label={t("profile.renameA11yLabel")} onPress={() => setRenaming(true)} testID="btn-rename" />}
      </View>
    </View>
  );
}

export function ProfileScreen() {
  const { t, tn } = useTranslation();
  // `loading` matters here in a way it never did inside the `(online)` group,
  // whose layout held a spinner until the session resolved. Outside it, `user`
  // is null for the first frames of every cold load, and a signed-in player
  // would be told they have no account until the session comes back.
  const { user, loading } = useAuth();
  const reduceMotion = usePrefersReducedMotion();

  const signedIn = !!user;
  const signedOut = !user && !loading;
  const statsQuery = useApi(queryKey("stats/me"), { enabled: signedIn });
  const historyQuery = useApi(queryKey("stats/history"), { enabled: signedIn });
  const achievementsQuery = useApi(queryKey("stats/achievements"), { enabled: signedIn });
  const ratingQuery = useApi(queryKey("ratings/me"), { enabled: signedIn });

  const stats = statsQuery.data;
  const page = usePage();
  const placing = Math.min(PLACING, (page.slab - 2 * Spacing.md) / RECENT_FORM_LIMIT - Spacing.xs);
  const [view, setView] = useState<"me" | "look">("me");
  // Signed out, home's door here is Customise, so the screen is that alone.
  const look = signedOut || view === "look";
  const large = useTextRoom();
  const tabsH = signedIn && !page.lying ? HEADER_TABS_H : 0;
  const laid = { ...page, top: page.top + tabsH, h: page.h - tabsH };
  const history = historyQuery.data ?? [];
  const achievements = achievementsQuery.data ?? [];
  const rating = ratingQuery.data;
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const winRate = stats && stats.roundsPlayed > 0 ? Math.round((stats.roundsWon / stats.roundsPlayed) * 100) : 0;

  const achievementsTitle = achievementsQuery.isSuccess
    ? `${t("profile.achievementsTitle")} · ${unlockedCount}/${achievements.length}`
    : t("profile.achievementsTitle");

  const entering = reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel);

  const account = user && (
    <>
      <ChangePasswordCard />
      {shouldShowAddEmailCard(user) && <AddEmailCard />}
      {shouldShowVerifyEmailCard(user) && <VerifyEmailCard email={user.email!} />}
    </>
  );

  return (
    <MenuLayout
      header={
        <ScreenHeader
          title={look ? t("home.customize") : t("profile.title")}
          tabs={signedIn ? <Track views options={[{ value: "me", label: t("profile.title") }, { value: "look", label: t("home.customize") }]} value={view} onChange={setView} a11yLabel={t("profile.title")} /> : undefined}
          right={
            signedOut ? (
              <SlabKey label={t("profile.signedOutAction")} onPress={() => router.push("/auth")} style={styles.signIn}>
                <SlabText size={SIGN_IN.words} lines={2}>{t("profile.signedOutAction")}</SlabText>
              </SlabKey>
            ) : undefined
          }
        />
      }
      open={look || !user}
      scrollable={!look || !lookFits(laid, large)}
      ground={look ? <LookGround page={laid} /> : undefined}
      aside={(page) => user && !look && <Own user={user} page={page} />}
    >
        {loading && !user && <LoadingBlock label={t("profile.statsLoadingA11yLabel")} />}
        {look && <LookStage page={laid} />}
        {user && !look && (
          <>
          <Animated.View entering={entering} style={styles.first}>
            <View style={styles.standing}>
              <View style={styles.rating}>
                {ratingQuery.isLoading && <LoadingBlock label={t("ladder.loadingA11yLabel")} />}
                {rating && <RatingSummary rating={rating} />}
                {ratingQuery.isError && (
                  <ErrorBlock
                    stale={rating !== undefined}
                    title={t("ladder.errorTitle")}
                    retry={{ label: t("common.retry"), a11yLabel: t("ladder.errorRetry"), onPress: () => ratingQuery.refetch() }}
                  />
                )}
              </View>
              <IconButton name="trophy-outline" label={t("ladder.open")} onPress={() => router.push("/(online)/leaderboard")} />
            </View>
            {statsQuery.isLoading && <LoadingBlock label={t("profile.statsLoadingA11yLabel")} />}
            {statsQuery.isError && (
              <ErrorBlock
                stale={statsQuery.data !== undefined}
                title={t("profile.statsErrorTitle")}
                retry={{ label: t("common.retry"), a11yLabel: t("profile.retryStatsA11yLabel"), onPress: () => statsQuery.refetch() }}
              />
            )}
            {stats && stats.roundsPlayed === 0 && (
              <EmptyBlock
                title={t("profile.statsEmptyTitle")}
                body={t("profile.statsEmptyBody")}
                action={{ label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") }}
              />
            )}
            {stats && stats.roundsPlayed > 0 && (
              <View style={styles.figures}>
                <Figure value={`${winRate}%`} label={t("profile.statWinRate")} />
                <Figure value={String(stats.matchesWon)} label={t("profile.statMatchesWon")} />
                <Figure value={String(stats.bombsPlayed)} label={t("profile.statBombsPlayed")} />
              </View>
            )}
            {history.length > 0 && (
              <View style={styles.recent}>
                <Text style={styles.formNote}>{tn("profile.formSampleNote", Math.min(history.length, RECENT_FORM_LIMIT))}</Text>
                <View
                  style={styles.formStrip}
                  {...a11yGroup(
                    t("profile.formRecentA11yLabel", {
                      results: recentForm(history)
                        .map((p) => positionLabel(p, t))
                        .join(", "),
                    })
                  )}
                >
                  {newestFirst(history).slice(0, RECENT_FORM_LIMIT).map((hand, i) => (
                    <Placing key={i} placement={hand.placement} seats={hand.playerCount} size={placing} />
                  ))}
                </View>
              </View>
            )}
          </Animated.View>
          {stats && stats.roundsPlayed > 0 && (
            <Animated.View entering={entering}>
              <MenuCard title={t("profile.statsTitle")}>
                <View testID="profile-stats">
                  <StatRow value={stats.roundsPlayed} label={t("profile.statRoundsPlayed")} />
                  <StatRow value={stats.roundsWon} label={t("profile.statRoundsWon")} />
                  <StatRow value={stats.currentStreak} label={t("profile.statCurrentStreak")} />
                  <StatRow value={stats.bestStreak} label={t("profile.statBestStreak")} />
                  <StatRow value={stats.dailyStreak} label={t("profile.statDailyStreak")} />
                </View>
              </MenuCard>
            </Animated.View>
          )}
          {history.length > 0 && (
            <Animated.View entering={entering}>
              <MenuCard title={t("profile.formTitle")}>
                <Text style={styles.formLabel}>{t("profile.formDistributionLabel")}</Text>
                {placementDistribution(history).map((slice) => {
                  const posText = positionLabel(slice.placement, t);
                  return (
                    <View
                      key={slice.placement}
                      style={styles.formBarRow}
                      {...a11yGroup(
                        tn("profile.formPlacementRowA11yLabel", history.length, {
                          position: posText,
                          n: slice.played,
                        })
                      )}
                    >
                      <Text style={styles.formBarKey} {...a11yHidden()}>{posText}</Text>
                      <View style={styles.formBarTrack}>
                        <View
                          style={[
                            styles.formBarFill,
                            {
                              width: `${Math.round(slice.share * 100)}%`,
                              backgroundColor: placementColor(slice.placement),
                            },
                          ]}
                        />
                      </View>
                      <Text style={styles.formBarValue} {...a11yHidden()}>{slice.played}</Text>
                    </View>
                  );
                })}

                <Text style={styles.formLabel}>{t("profile.formByPlayersLabel")}</Text>
                {byPlayerCount(history).map((slice) => (
                  <View
                    key={slice.playerCount}
                    style={styles.formCountRow}
                    {...a11yGroup(
                      t("profile.formByPlayersRowA11yLabel", {
                        players: tn("history.players", slice.playerCount),
                        played: slice.played,
                        won: slice.won,
                        avg: slice.averagePlacement,
                      })
                    )}
                  >
                    <Text style={styles.formCountKey} {...a11yHidden()}>
                      {tn("history.players", slice.playerCount)}
                    </Text>
                    <Text style={styles.formCountValue} {...a11yHidden()}>
                      {t("profile.formAveragePlacement", { n: slice.averagePlacement })}
                    </Text>
                  </View>
                ))}
              </MenuCard>
            </Animated.View>
          )}
          <Animated.View entering={entering}>
            <MenuCard title={t("history.cardTitle")}>
              {historyQuery.isLoading && <LoadingBlock label={t("history.loadingA11yLabel")} />}
              {historyQuery.isError && (
                <ErrorBlock
                  stale={historyQuery.data !== undefined}
                  title={t("history.errorTitle")}
                  retry={{ label: t("common.retry"), a11yLabel: t("history.retryA11yLabel"), onPress: () => historyQuery.refetch() }}
                />
              )}
              {historyQuery.isSuccess && history.length === 0 && (
                <EmptyBlock
                  title={t("history.emptyTitle")}
                  body={t("history.emptyBody")}
                />
              )}
              {history.length > 0 && (
                <View style={styles.listBlock}>
                  {history.slice(0, HISTORY_ROWS_SHOWN).map((h) => (
                    <HistoryRow key={h.id} hand={h} />
                  ))}
                  {history.length > HISTORY_ROWS_SHOWN && (
                    <Pressable
                      style={pressDim(styles.doorRow)}
                      onPress={() => router.push("/(online)/history")}
                      accessibilityRole="button"
                      accessibilityLabel={t("history.doorA11yLabel", {
                        n: history.length,
                      })}
                    >
                      <Text style={styles.doorText} {...a11yHidden()}>
                        {t("history.door", { count: history.length })}
                      </Text>
                      <Ionicons
                        name="chevron-forward-outline"
                        size={IconSize.m}
                        color={Colors.accentText}
                        {...a11yHidden()}
                      />
                    </Pressable>
                  )}
                </View>
              )}
            </MenuCard>
          </Animated.View>
          <Animated.View entering={entering}>
            <MenuCard title={achievementsTitle}>
              {achievementsQuery.isLoading && <LoadingBlock label={t("profile.achievementsLoadingA11yLabel")} />}
              {achievementsQuery.isError && (
                <ErrorBlock
                  stale={achievementsQuery.data !== undefined}
                  title={t("profile.achievementsErrorTitle")}
                  retry={{ label: t("common.retry"), a11yLabel: t("profile.retryAchievementsA11yLabel"), onPress: () => achievementsQuery.refetch() }}
                />
              )}
              {achievements.length > 0 && (
                <View style={styles.listBlock}>
                  {achievements.map((a) => {
                    const name = t(a.nameKey as TranslationKey);
                    const desc = t(a.descKey as TranslationKey);
                    const statusText = a.unlocked
                      ? t("profile.achievementUnlockedOn", { time: relativeTime(a.unlockedAt, t, tn) })
                      : t("profile.achievementLockedLabel");
                    const rowLabel = `${name}. ${desc}. ${statusText}`;
                    return (
                      <View
                        key={a.id}
                        style={[styles.achievementRow, !a.unlocked && styles.achievementRowLocked]}
                        {...a11yGroup(rowLabel)}
                      >
                        <View
                          style={[styles.achievementIcon, a.unlocked && styles.achievementIconUnlocked]}
                          {...a11yHidden()}
                        >
                          <Ionicons
                            name={a.unlocked ? "trophy-outline" : "lock-closed-outline"}
                            size={IconSize.m}
                            color={a.unlocked ? Colors.iconInk : Colors.textMuted}
                            {...a11yHidden()}
                          />
                        </View>
                        <View style={styles.rowInfo} {...a11yHidden()}>
                          <Text style={[styles.achievementName, !a.unlocked && styles.achievementNameLocked]}>
                            {name}
                          </Text>
                          <Text style={styles.achievementDesc}>{desc}</Text>
                          {a.unlocked && <Text style={styles.achievementUnlockedText}>{statusText}</Text>}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </MenuCard>
          </Animated.View>
          {account}
          </>
        )}
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  addEmailBody: {
    ...Type.body,
    lineHeight: FontSize.sm * 1.4,
    marginBottom: Spacing.sm,
  },
  verifyEmailResentNotice: { ...Type.caption, color: Colors.success, marginBottom: Spacing.sm },
  own: { alignItems: "center", gap: Spacing.sm },
  ownUpright: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.md },
  named: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, maxWidth: "100%" },
  renaming: { alignSelf: "stretch" },
  name: { flexShrink: 1 },
  signIn: { width: SIGN_IN.w, height: TOUCH_TARGET_MIN },
  first: { gap: Spacing.sm, marginBottom: Spacing.lg },
  standing: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  rating: { flex: 1 },
  renameCard: { flex: 1, gap: Spacing.sm },
  renameKey: { paddingHorizontal: Spacing.xs },
  renameActions: { flexDirection: "row", gap: Spacing.xs },
  stackedActions: { gap: Spacing.sm },
  username: Type.heading,

  modalBackdrop: dialogBackdrop,
  modalInput: {
    minHeight: MODAL_INPUT_H,
    paddingHorizontal: Spacing.wide,
    borderRadius: Radius.md,
    ...Surface.sunk,
    fontFamily: Font.text,
    fontSize: FontSize.md,
    color: Colors.text,
  },
  modalHint: { ...Type.caption, color: Colors.textMuted },
  modalError: { ...Type.caption, color: Colors.dangerDim },
  modalActions: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.sm },
  modalAction: { flex: 1 },


  figures: { flexDirection: "row", gap: Spacing.sm },
  figure: { flex: 1, gap: Spacing.xxs },
  figureValue: { fontFamily: Font.title, fontSize: FontSize.hero, lineHeight: FontSize.hero, color: Colors.text, fontVariant: ["tabular-nums"] },
  figureLabel: Type.caption,
  recent: { gap: Spacing.sm },
  statRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: STAT_ROW_H },
  statLabel: { ...Type.body, color: Colors.textSecondary },
  statValue: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text, fontVariant: ["tabular-nums"] },

  formNote: {
    ...Type.caption,
    color: Colors.textMuted,
  },
  formLabel: {
    ...Type.caption,
    color: Colors.headingText,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  formStrip: {
    flexDirection: "row",
    gap: Spacing.xs,
    alignItems: "center",
  },
  formBarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  formBarKey: {
    ...Type.caption,
    width: FORM_KEY_W,
  },
  formBarTrack: {
    flex: 1,
    height: Spacing.sm,
    borderRadius: Radius.sm,
    ...Surface.sunk,
  },
  formBarFill: {
    height: Spacing.sm,
    borderRadius: Radius.sm,
  },
  formBarValue: {
    ...Type.caption,
    color: Colors.textMuted,
    width: FORM_VALUE_W,
    textAlign: "right",
  },
  formCountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.xs,
  },
  formCountKey: {
    ...Type.caption,
  },
  formCountValue: {
    ...Type.caption,
    color: Colors.textMuted,
  },
  listBlock: { gap: Spacing.sm },
  doorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    minHeight: TOUCH_TARGET_MIN,
  },
  doorText: { ...Type.label, color: Colors.accentText },

  rowInfo: { flex: 1, gap: Spacing.xxs },

  achievementRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: Spacing.xs,
    gap: Spacing.sm,
    minHeight: READABLE_ROW_H,
  },
  achievementRowLocked: { opacity: 0.7 },
  achievementIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    ...Surface.sunk,
    alignItems: "center",
    justifyContent: "center",
  },
  achievementIconUnlocked: { backgroundColor: Colors.mark },
  achievementName: { ...Type.bodyStrong },
  achievementNameLocked: { color: Colors.textSecondary },
  achievementDesc: { ...Type.caption, lineHeight: 16, marginTop: Spacing.xxs },
  achievementUnlockedText: { ...Type.caption, color: Colors.accentText, marginTop: Spacing.xxs },
});
