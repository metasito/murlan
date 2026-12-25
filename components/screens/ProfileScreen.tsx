import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { FormField, fieldStyles } from "@/components/FormField";
import { IconButton } from "@/components/IconButton";
import { LookGround, lookFits, LookStage } from "@/components/LookTable";
import { MenuButton } from "@/components/MenuButton";
import { MenuLayout } from "@/components/MenuLayout";
import { nameFit } from "@/components/nameFit";
import { ASIDE_GAP, HEADER_TABS_H, usePage, type Page } from "@/components/pageFrame";
import { Panel } from "@/components/Panel";
import { frameWidth } from "@/components/parts/Frame";
import { OwnCard } from "@/components/parts/OwnCard";
import { Slab, SlabKey, SlabText } from "@/components/parts/Slab";
import { Track } from "@/components/parts/Track";
import { Placing } from "@/components/PlaceMedal";
import { SettingsSlot } from "@/components/menuSlots";
import { useRoomMode } from "@/components/roomMode";
import { Strip } from "@/components/parts/Strip";
import { shouldShowAddEmailCard, shouldShowVerifyEmailCard } from "@/lib/emailNudge";
import { NoRounds, ProfileNumbers } from "@/components/profile/ProfileNumbers";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useTextRoom } from "@/components/textRoom";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { a11yGroup, a11yHidden, a11yInvalid } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { serverErrorMessage } from "@/lib/apiError";
import { useTranslation } from "@/lib/i18n";
import { positionLabel } from "@/lib/placement";
import { newestFirst, RECENT_FORM_LIMIT, recentForm } from "@/lib/profileStats";
import { markStale, queryKey, stale, useApi } from "@/lib/queries";
import { ratingWords } from "@/lib/ratingWords";
import { Colors, Font, FontSize, IconSize, Motion, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import type { RatingDto, RoundHistoryDto } from "@/shared/http";
import { USERNAME_MAX } from "@/shared/username";

type Shown = "me" | "earned" | "look";

/** Under the player's card: their name and the key beside it. */
const NAME_H = 56;
/** What a card as high as the page leaves under itself: its shadow falls further than the name does. */
const SHADE_H = 68;
/** Its face is wider than the one names are fitted for. */
const NAME_FACE = 0.85;
/** The key to an account, small in the title row. */
const SIGN_IN = { w: 176, words: 14 };
/** The three things beside the card, or under it upright. */
const H = { rating: 60, figure: 84, form: 68 };
const BESIDE_H = H.rating + H.figure + H.form + 2 * Spacing.sm;
/** The narrowest an upright window draws the card. */
const CARD_LEAST = 84;
const PLACING = 32;
/** Narrower than this a rating has no room for its season. */
const SEASON_FROM = 430;

/** One of the three figures a player is known by. */
function Known({ value, label, h }: { value: string; label: string; h: number }) {
  return (
    <View style={styles.known} {...a11yGroup(`${label}: ${value}`)}>
      <Slab style={[styles.plate, { minHeight: h }]}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.value} {...a11yHidden()}>{value}</Text>
        <Text numberOfLines={2} style={[styles.label, styles.middle]} {...a11yHidden()}>{label}</Text>
      </Slab>
    </View>
  );
}

const More = () => <Ionicons name="chevron-forward-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />;

/** What the player is rated, which opens the ranking. */
function RatingKey({ rating, w, h }: { rating?: RatingDto; w: number; h: number }) {
  const { t, tn } = useTranslation();
  const words = rating && ratingWords(rating, t, tn);
  return (
    <SlabKey label={words ? `${t("ladder.open")}. ${words.spoken}` : t("ladder.open")} onPress={() => router.push("/(online)/leaderboard")} style={{ height: h }}>
      <View style={styles.key}>
        <Ionicons name="trophy-outline" size={IconSize.l} color={Colors.accentText} {...a11yHidden()} />
        {rating && <Text style={styles.rating} {...a11yHidden()}>{rating.rating}</Text>}
        <View style={styles.words} {...a11yHidden()}>
          {!(words && w < SEASON_FROM) && <Text numberOfLines={1} style={styles.strong}>{words ? words.season : t("ladder.open")}</Text>}
          {words && <Text numberOfLines={w < SEASON_FROM ? 3 : 1} style={[styles.label, styles.close]}>{words.rounds}</Text>}
        </View>
        <More />
      </View>
    </SlabKey>
  );
}

/** Where the last rounds ended, which opens all of them. */
function FormKey({ history, w, h }: { history: RoundHistoryDto[]; w: number; h: number }) {
  const { t, tn } = useTranslation();
  const text = useTextRoom();
  const room = w - 2 * Spacing.wide - IconSize.m - Spacing.sm;
  const fits = Math.min(RECENT_FORM_LIMIT, Math.floor((room + Spacing.xs) / (PLACING * text + Spacing.xs)));
  const shown = newestFirst(history).slice(0, fits);
  const results = recentForm(history, fits).map((place) => positionLabel(place, t)).join(", ");
  return (
    <SlabKey label={`${t("history.doorA11yLabel", { n: history.length })}. ${t("profile.formRecentA11yLabel", { results })}`} onPress={() => router.push("/(online)/history")} style={{ height: h }}>
      <View style={styles.key}>
        <View style={styles.words} {...a11yHidden()}>
          <Text numberOfLines={1} style={styles.label}>{tn("profile.formSampleNote", shown.length)}</Text>
          <View style={styles.medals}>
            {shown.map((hand) => <Placing key={hand.id} placement={hand.placement} seats={hand.playerCount} size={PLACING} />)}
          </View>
        </View>
        <More />
      </View>
    </SlabKey>
  );
}

/** Another name for the player, which is another figure: their card changes as it is typed. */
function Rename({ username, draft, tight, onDraft, onDone }: { username: string; /** On the shortest phones. */ tight: boolean; draft: string; onDraft: (name: string) => void; onDone: () => void }) {
  const { t } = useTranslation();
  const { rename } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const { busy: saving, submit: save, field: saveField } = useGuardedSubmit(async () => {
    const name = draft.trim();
    if (name === username) {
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

  return (
    <Panel style={[styles.rename, tight && styles.tight]}>
      <FormField label={t("auth.usernameLabel")} icon="person-outline" error={error ?? undefined}>
        <TextInput
          style={fieldStyles.labelled}
          value={draft}
          onChangeText={(name) => {
            onDraft(name);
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
      <Text style={styles.label}>{t("profile.renameFigure")}</Text>
      <View style={styles.actions}>
        <View style={styles.action}>
          <MenuButton label={t("common.cancel")} variant="ghost" style={styles.actionKey} onPress={onDone} disabled={saving} />
        </View>
        <View style={styles.action}>
          <MenuButton label={saving ? t("profile.renameSaving") : t("common.save")} style={styles.actionKey} onPress={save} disabled={saving} />
        </View>
      </View>
    </Panel>
  );
}

/** The way to what is said of the account in the settings. */
function AccountKey({ word, onPress }: { word: string; onPress: () => void }) {
  return (
    <Strip label={word} onPress={onPress}>
      <Ionicons name="mail-outline" size={IconSize.m} color={Colors.text} {...a11yHidden()} />
      <Text numberOfLines={1} style={[styles.strong, styles.words]} {...a11yHidden()}>{word}</Text>
      <More />
    </Strip>
  );
}

/** The player themself: the card that turns, and the name they go by. */
function Own({ username, drawn, page, onRename }: { username: string; /** The name the figure is drawn for. */ drawn: string; page: Page; onRename?: () => void }) {
  const { t } = useTranslation();
  const { cardBack } = useSettings();
  const text = useTextRoom();
  const { lying, w: room, h } = page;
  const w = lying ? frameWidth(page, SHADE_H * text) : Math.max(CARD_LEAST, frameWidth({ w: room, h: h - BESIDE_H * text - Spacing.md }, NAME_H * text));
  return (
    <View style={[styles.own, lying && { width: room, height: h, justifyContent: "center", alignSelf: "flex-start" }]}>
      <OwnCard name={drawn} back={cardBack} w={w} label={t("profile.turnCardA11yLabel")} />
      <View style={styles.named}>
        <View style={styles.name} {...a11yGroup(t("profile.loggedInAs", { username }))}>
          <Text style={[styles.username, { fontSize: nameFit(drawn, (room - TOUCH_TARGET_MIN - Spacing.sm) * NAME_FACE, Type.heading.fontSize) }]} numberOfLines={1} adjustsFontSizeToFit {...a11yHidden()}>
            {drawn}
          </Text>
        </View>
        {onRename && <IconButton name="pencil-outline" label={t("profile.renameA11yLabel")} onPress={onRename} testID="btn-rename" />}
      </View>
    </View>
  );
}

type Asked = Pick<ReturnType<typeof useApi>, "isError" | "isLoading" | "refetch">;

/** What a view waits for: one thing said about it, however many answers it is made of. Without the `first` of them there is nothing to show. */
function Answered({ first, others, has, says, children }: { first: Asked; others: Asked[]; has: boolean; says: { loading: string; title: string; retry: string }; children: React.ReactNode }) {
  const { t } = useTranslation();
  if (first.isLoading) return <LoadingBlock label={says.loading} />;
  const failed = [first, ...others].filter((query) => query.isError);
  return (
    <>
      {has && children}
      {failed.length > 0 && (
        <ErrorBlock
          stale={has}
          title={says.title}
          retry={{ label: t("common.retry"), a11yLabel: says.retry, onPress: () => failed.forEach((query) => void query.refetch()) }}
        />
      )}
    </>
  );
}

export function ProfileScreen() {
  const { t } = useTranslation();
  // `loading` matters here in a way it never did inside the `(online)` group,
  // whose layout held a spinner until the session resolved. Outside it, `user`
  // is null for the first frames of every cold load, and a signed-in player
  // would be told they have no account until the session comes back.
  const { user, loading } = useAuth();
  const reduceMotion = usePrefersReducedMotion();
  const text = useTextRoom();
  const page = usePage();

  const room = useRoomMode();
  const [account, setAccount] = useState(false);
  /** What is still wanted of the player's e-mail address. */
  const unproved = user && (shouldShowVerifyEmailCard(user) ? t("profile.verifyEmailTitle") : shouldShowAddEmailCard(user) ? t("profile.addEmailTitle") : undefined);

  const signedIn = !!user;
  const signedOut = !user && !loading;
  const statsQuery = useApi(queryKey("stats/me"), { enabled: signedIn });
  const historyQuery = useApi(queryKey("stats/history"), { enabled: signedIn });
  const achievementsQuery = useApi(queryKey("stats/achievements"), { enabled: signedIn });
  const ratingQuery = useApi(queryKey("ratings/me"), { enabled: signedIn });
  const stats = statsQuery.data;
  const history = historyQuery.data ?? [];
  const achievements = achievementsQuery.data ?? [];

  const [view, setView] = useState<Shown>("me");
  /** The name being typed, while it is. */
  const [draft, setDraft] = useState<string | null>(null);
  // Signed out, home's door here is Customise, so the screen is that alone.
  const look = signedOut || view === "look";
  const tabsH = signedIn && !page.lying ? HEADER_TABS_H : 0;
  const laid = { ...page, top: page.top + tabsH, h: page.h - tabsH };
  const { lying, h } = laid;
  const w = lying ? page.slab : page.across;
  const winRate = stats && stats.roundsPlayed > 0 ? Math.round((stats.roundsWon / stats.roundsPlayed) * 100) : 0;
  const entering = reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel);

  const views = [
    { value: "me", label: t("profile.title") },
    { value: "earned", label: t("profile.achievementsTitle") },
    { value: "look", label: t("home.customize") },
  ] as const;
  const turnTo = (next: Shown) => {
    setDraft(null);
    setView(next);
  };

  const fresh = stats?.roundsPlayed === 0;

  const standing = (
    <Answered first={statsQuery} others={[ratingQuery, historyQuery]} has={stats !== undefined} says={{ loading: t("profile.statsLoadingA11yLabel"), title: t("profile.statsErrorTitle"), retry: t("profile.retryStatsA11yLabel") }}>
      {!(fresh && lying && h < RENAME_AIRY_H) && <RatingKey rating={ratingQuery.data} w={w} h={H.rating * text} />}
      {fresh ? (
        <NoRounds />
      ) : (
        <View style={styles.knownBy}>
          <Known value={`${winRate}%`} label={t("profile.statWinRate")} h={H.figure * text} />
          <Known value={String(stats?.matchesWon)} label={t("profile.statMatchesWon")} h={H.figure * text} />
          <Known value={String(stats?.bombsPlayed)} label={t("profile.statBombsPlayed")} h={H.figure * text} />
        </View>
      )}
      {history.length > 0 && <FormKey history={history} w={w} h={H.form * text} />}
    </Answered>
  );

  return (
    <MenuLayout
      header={
        <ScreenHeader
          title={signedOut ? t("home.customize") : t("profile.title")}
          tabs={signedIn ? <Track views options={views} value={view} onChange={turnTo} a11yLabel={t("profile.title")} /> : undefined}
          right={
            signedOut ? (
              <SlabKey label={t("profile.signedOutAction")} onPress={() => router.push("/auth")} style={styles.signIn}>
                <SlabText size={SIGN_IN.words} lines={2}>{t("profile.signedOutAction")}</SlabText>
              </SlabKey>
            ) : undefined
          }
        />
      }
      open
      scrollable={!look || !lookFits(laid, text)}
      ground={look ? <LookGround page={laid} /> : undefined}
    >
      {loading && !user && <LoadingBlock label={t("profile.statsLoadingA11yLabel")} />}
      {look && <LookStage page={laid} />}
      {user && view === "me" && (
        <View style={lying ? [styles.beside, { minHeight: h }] : styles.under}>
          <Own username={user.username} drawn={draft?.trim() || user.username} page={laid} onRename={draft === null ? () => setDraft(user.username) : undefined} />
          {draft !== null ? (
            // At once: what is still arriving on the web is hidden, and a field that is hidden takes no focus.
            <View style={[styles.board, lying && { width: w }]}>
              <Rename username={user.username} draft={draft} tight={lying && h < RENAME_AIRY_H} onDraft={setDraft} onDone={() => setDraft(null)} />
              <AccountKey word={t("profile.accountDoor")} onPress={() => setAccount(true)} />
            </View>
          ) : (
            <Animated.View entering={entering} style={[styles.board, lying && { width: w }]}>
              {unproved && <AccountKey word={unproved} onPress={() => setAccount(true)} />}
              {standing}
            </Animated.View>
          )}
        </View>
      )}
      {user && view === "earned" && (
        <Animated.View entering={entering} style={[styles.earned, lying && { minHeight: h }]}>
          <Answered first={achievementsQuery} others={[statsQuery, historyQuery]} has={achievementsQuery.data !== undefined} says={{ loading: t("profile.achievementsLoadingA11yLabel"), title: t("profile.achievementsErrorTitle"), retry: t("profile.retryAchievementsA11yLabel") }}>
            <ProfileNumbers page={laid} stats={stats} history={history} achievements={achievements} />
          </Answered>
        </Animated.View>
      )}
      {account && (
        <SettingsSlot
          visible
          first="help"
          room={room}
          onClose={() => setAccount(false)}
          onRules={() => {
            setAccount(false);
            router.push("/rules");
          }}
        />
      )}
    </MenuLayout>
  );
}

/** What a new name takes with its air. */
const RENAME_AIRY_H = 252;

const styles = StyleSheet.create({
  beside: { flexDirection: "row", alignItems: "center", gap: ASIDE_GAP },
  under: { gap: Spacing.md },
  earned: { justifyContent: "center" },
  board: { gap: Spacing.sm },
  own: { alignItems: "center" },
  named: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.sm, maxWidth: "100%", height: NAME_H },
  name: { flexShrink: 1 },
  username: Type.heading,
  signIn: { width: SIGN_IN.w, height: TOUCH_TARGET_MIN },
  knownBy: { flexDirection: "row", gap: Spacing.sm },
  known: { flex: 1 },
  plate: { alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.xs, paddingVertical: Spacing.sm },
  value: { fontFamily: Font.title, fontSize: FontSize.hero, lineHeight: FontSize.hero, color: Colors.text, fontVariant: ["tabular-nums"] },
  label: { ...Type.body, color: Colors.text },
  close: { lineHeight: FontSize.sm * 1.2 },
  middle: { textAlign: "center" },
  strong: { ...Type.bodyStrong, fontSize: FontSize.md },
  key: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.cosy, paddingHorizontal: Spacing.wide },
  words: { flex: 1, alignItems: "flex-start", gap: Spacing.xxs },
  rating: { fontFamily: Font.title, fontSize: FontSize.hero, lineHeight: FontSize.hero, color: Colors.accentText, fontVariant: ["tabular-nums"] },
  medals: { flexDirection: "row", gap: Spacing.xs },
  rename: { padding: Spacing.wide, gap: Spacing.sm },
  tight: { padding: Spacing.sm, gap: Spacing.slim },
  actions: { flexDirection: "row", gap: Spacing.sm },
  action: { flex: 1 },
  actionKey: { paddingHorizontal: Spacing.xs },
});
