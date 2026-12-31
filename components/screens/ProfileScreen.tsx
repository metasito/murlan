import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { router, useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { FieldInput, FormField } from "@/components/FormField";
import { IconButton } from "@/components/IconButton";
import { LookGround, lookFits, LookStage } from "@/components/LookTable";
import { MenuButton } from "@/components/MenuButton";
import { MenuLayout } from "@/components/MenuLayout";
import { ASIDE_GAP, HEADER_TABS_H, usePage, type Page } from "@/components/pageFrame";
import { Panel } from "@/components/Panel";
import { frameWidth, SHADE_H } from "@/components/parts/Frame";
import { drawnBy, figureAt } from "@/components/parts/figureModel";
import { OwnCard } from "@/components/parts/OwnCard";
import { PortraitName } from "@/components/parts/Portrait";
import { LIP, SlabKey, SlabText } from "@/components/parts/Slab";
import { Track } from "@/components/parts/Track";
import { Placing } from "@/components/PlaceMedal";
import { useOpenPage } from "@/components/pageFlight";
import { Strip, useStripH } from "@/components/parts/Strip";
import { emailTodo } from "@/lib/emailNudge";
import { FigureChoice } from "@/components/profile/FigureChoice";
import { MedalWall } from "@/components/profile/MedalWall";
import { ABREAST_UP_TO, Figured, NoRounds, Statistics } from "@/components/profile/Statistics";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useTextRoom } from "@/components/textRoom";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { a11yGroup, a11yHidden, a11yInvalid } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useFontScale } from "@/lib/device/orientation";
import { serverErrorMessage } from "@/lib/apiError";
import { useTranslation } from "@/lib/i18n";
import { positionLabel } from "@/lib/placement";
import { newestFirst, RECENT_FORM_LIMIT, recentForm } from "@/lib/profileStats";
import { markStale, queryKey, stale, useApi } from "@/lib/queries";
import { ratingWords } from "@/lib/ratingWords";
import { Colors, Font, FontSize, IconSize, Motion, Spacing, TOUCH_TARGET_MIN, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import type { RatingDto, RoundHistoryDto, UserStatsDto } from "@/shared/http";
import { isFigure } from "@/shared/figure";
import { USERNAME_MAX } from "@/shared/username";

type Shown = "me" | "earned" | "look";
/** What the page is asked for as `view`: the numbers alone, over the profile that led there, so that every way back leads to it. */
const NUMBERS = "numbers";

/** Under the player's card: their name and the key beside it. */
const NAME_H = 56;
/** The key to an account, small in the title row, and upright with one word on it. */
const SIGN_IN = { w: 176, upright: 96, words: 14 };
/** The three things beside the card, or under it upright. */
const H = { rating: 60, figure: 84, form: 68 };
/** What stands in the place of the last two while no round has been played, upright. */
const EMPTY_H = 320;
/** How much larger they stand with the height for it, and how much smaller where the way to the account stands over them. */
const GROWN = { least: 0.8, most: 1.35 };
const BESIDE_H = H.rating + H.figure + H.form + 2 * Spacing.sm;
/** The narrowest an upright window draws the card. */
const CARD_LEAST = 84;
/** The same with their figures under one another, where the letters are too large for a row: in points of the usual size. */
const STACKED = { rating: 100, known: 132 };
const PLACING = 32;
/** Narrower than this a rating has no room for its season. */
const SEASON_FROM = 430;

const More = () => <Ionicons name="chevron-forward-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />;

/** What the player is rated, which opens the ranking. */
function RatingKey({ rating, w, h }: { rating?: RatingDto; w: number; h: number }) {
  const { t, tn } = useTranslation();
  const letters = useFontScale();
  const stacked = letters > ABREAST_UP_TO && rating !== undefined;
  const words = rating && ratingWords(rating, t, tn);
  return (
    <SlabKey label={words ? `${t("ladder.open")}. ${words.spoken}` : t("ladder.open")} onPress={() => router.push("/(online)/leaderboard")} style={{ height: stacked ? STACKED.rating * letters : h }}>
      <View style={styles.key}>
        <Ionicons name="trophy-outline" size={IconSize.l} color={Colors.text} {...a11yHidden()} />
        {rating && !stacked && <Text style={styles.rating} {...a11yHidden()}>{rating.rating}</Text>}
        <View style={styles.words} {...a11yHidden()}>
          {stacked && <Text style={styles.rating}>{rating.rating}</Text>}
          {!(words && w < SEASON_FROM) && <Text numberOfLines={1} style={styles.strong} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{words ? words.season : t("ladder.open")}</Text>}
          {words && <Text numberOfLines={w < SEASON_FROM ? 3 : 1} style={[styles.label, styles.close]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{words.rounds}</Text>}
        </View>
        <More />
      </View>
    </SlabKey>
  );
}

/** The three figures a player is known by, which open the rest of them. */
function KnownKey({ stats, h }: { stats: UserStatsDto; h: number }) {
  const { t } = useTranslation();
  const letters = useFontScale();
  const stacked = letters > ABREAST_UP_TO;
  const { roundsPlayed, roundsWon, matchesWon, bombsPlayed } = stats;
  const known = [
    { value: `${Math.round((roundsWon / roundsPlayed) * 100)}%`, label: t("profile.statWinRate") },
    { value: String(matchesWon), label: t("profile.statMatchesWon") },
    { value: String(bombsPlayed), label: t("profile.statBombsPlayed") },
  ];
  return (
    <SlabKey testID="profile-known" label={`${t("profile.statsOpenA11yLabel")}. ${known.map(({ value, label }) => `${label}: ${value}`).join(", ")}`} onPress={() => router.push({ pathname: "/profile", params: { view: NUMBERS } })} style={{ height: stacked ? STACKED.known * letters : h }}>
      <View style={styles.key}>
        <View style={stacked ? styles.words : styles.abreast}>
          {known.map(({ value, label }) => <View key={label} style={!stacked && styles.known}><Figured value={value} label={label} line={stacked} /></View>)}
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
          <Text numberOfLines={1} style={styles.label} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{tn("profile.formSampleNote", shown.length)}</Text>
          <View style={styles.medals}>
            {shown.map((hand) => <Placing key={hand.id} placement={hand.placement} seats={hand.playerCount} size={PLACING} />)}
          </View>
        </View>
        <More />
      </View>
    </SlabKey>
  );
}

/** Another name for the player, and another figure while they have not chosen one: their card changes as it is typed. */
function Rename({ username, draft, drawn, tight, onDraft, onDone }: { username: string; /** On the shortest phones. */ tight: boolean; draft: string; /** Their name draws their figure. */ drawn: boolean; onDraft: (name: string) => void; onDone: () => void }) {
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
        <FieldInput
          value={draft}
          onChangeText={(name) => {
            onDraft(name);
            setError(null);
          }}
          placeholder={t("profile.renamePlaceholder")}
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
      {drawn && <Text style={styles.label}>{t("profile.renameFigure")}</Text>}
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

/** The way to what is said of the account in the settings, under the line that says why where there is one. */
function AccountKey({ word, note, onPress }: { word: string; note?: string; onPress: () => void }) {
  return (
    <Strip label={note ? `${word}. ${note}` : word} onPress={onPress}>
      <Ionicons name="mail-outline" size={IconSize.m} color={Colors.text} {...a11yHidden()} />
      <View style={styles.words} {...a11yHidden()}>
        {note && <Text numberOfLines={1} style={[styles.label, styles.close]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{note}</Text>}
        <Text numberOfLines={1} style={styles.strong} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{word}</Text>
      </View>
      <More />
    </Strip>
  );
}

/** The player themself: the card that turns, and the name they go by. */
function Own({ username, drawn, figure, page, under, onRename, onFigure }: { username: string; /** The name on the card as it is typed. */ drawn: string; figure: number; page: Page; /** How tall what stands under it upright is. */ under: number; onRename?: () => void; onFigure?: () => void }) {
  const { t } = useTranslation();
  const { cardBack } = useSettings();
  const text = useTextRoom();
  const { lying, w: room, h } = page;
  const w = lying ? frameWidth(page, SHADE_H * text) : Math.max(CARD_LEAST, frameWidth({ w: room, h: h - under - Spacing.md }, NAME_H * text));
  return (
    <View style={[styles.own, lying && { width: room, height: h, justifyContent: "center", alignSelf: "flex-start" }]}>
      <View testID="own-portrait">
        <OwnCard name={drawn} look={figureAt(figure)} back={cardBack} w={w} label={t("profile.turnCardA11yLabel")} />
        {onFigure && <IconButton name="color-palette-outline" label={t("profile.figureA11yLabel")} onPress={onFigure} style={styles.corner} testID="btn-figure" />}
      </View>
      <View style={styles.named}>
        <View style={styles.name} {...a11yGroup(t("profile.loggedInAs", { username }))}>
          <View {...a11yHidden()}><PortraitName name={drawn} room={room - TOUCH_TARGET_MIN - Spacing.sm} /></View>
        </View>
        {onRename && <IconButton name="pencil-outline" label={t("profile.renameA11yLabel")} onPress={onRename} testID="btn-rename" />}
      </View>
    </View>
  );
}

type Asked = Pick<ReturnType<typeof useApi>, "isError" | "isLoading" | "refetch">;

/** What a view waits for: one thing said about it, however many answers it is made of. Without the `first` of them there is nothing to show. */
function Answered({ page = false, first, others, has, says, children }: { /** It is all there is on the page. */ page?: boolean; first: Asked; others: Asked[]; has: boolean; says: { loading: string; title: string; retry: string }; children: React.ReactNode }) {
  const { t } = useTranslation();
  if (first.isLoading) return <LoadingBlock label={says.loading} />;
  const failed = [first, ...others].filter((query) => query.isError);
  return (
    <>
      {has && children}
      {failed.length > 0 && (
        <ErrorBlock
          page={page}
          stale={has}
          title={says.title}
          retry={{ label: t("common.retry"), a11yLabel: says.retry, onPress: () => failed.forEach((query) => void query.refetch()) }}
        />
      )}
    </>
  );
}

/** What the player's rounds come to, on a page over their profile. */
function NumbersPage() {
  const { t } = useTranslation();
  const page = usePage();
  const statsQuery = useApi(queryKey("stats/me"));
  const historyQuery = useApi(queryKey("stats/history"));
  return (
    <MenuLayout header={<ScreenHeader title={t("profile.statsTitle")} />} open>
      <Answered page first={statsQuery} others={[historyQuery]} has={statsQuery.data !== undefined} says={{ loading: t("profile.statsLoadingA11yLabel"), title: t("profile.statsErrorTitle"), retry: t("profile.retryStatsA11yLabel") }}>
        {statsQuery.data && <Statistics page={page} stats={statsQuery.data} history={historyQuery.data ?? []} />}
      </Answered>
    </MenuLayout>
  );
}

export function ProfileScreen() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  const { user } = useAuth();
  return user && view === NUMBERS ? <NumbersPage /> : <Profile />;
}

function Profile() {
  const { t } = useTranslation();
  // `loading` matters here in a way it never did inside the `(online)` group,
  // whose layout held a spinner until the session resolved. Outside it, `user`
  // is null for the first frames of every cold load, and a signed-in player
  // would be told they have no account until the session comes back.
  const { user, loading } = useAuth();
  const reduceMotion = usePrefersReducedMotion();
  const text = useTextRoom();
  const stripH = useStripH();
  const page = usePage();

  const openPage = useOpenPage();
  const openAccount = () => openPage({ pathname: "/settings", params: { view: "account" } });
  /** What is still wanted of the player's e-mail address. */
  const unproved = user ? emailTodo(user) : undefined;
  // A code is redeemed on its own screen; an address is given among the account's settings.
  const prove = unproved === "profile.verifyEmailTitle" ? () => openPage("/verify-email") : openAccount;

  const signedIn = !!user;
  const signedOut = !user && !loading;
  const statsQuery = useApi(queryKey("stats/me"), { enabled: signedIn });
  const historyQuery = useApi(queryKey("stats/history"), { enabled: signedIn });
  const ratingQuery = useApi(queryKey("ratings/me"), { enabled: signedIn });
  const stats = statsQuery.data;
  const history = historyQuery.data ?? [];

  const [view, setView] = useState<Shown>("me");
  const achievementsQuery = useApi(queryKey("stats/achievements"), { enabled: signedIn && view === "earned" });
  const achievements = achievementsQuery.data ?? [];
  /** The name being typed, while it is. */
  const [draft, setDraft] = useState<string | null>(null);
  /** The figure being chosen, while it is. */
  const [figureDraft, setFigureDraft] = useState<number | null>(null);
  const typed = draft?.trim() || (user?.username ?? "");
  const own = isFigure(user?.figure) ? user.figure : null;
  const figure = figureDraft ?? own ?? drawnBy(typed);
  // Signed out, home's door here is Customise, so the screen is that alone.
  const look = signedOut || view === "look";
  const tabsH = signedIn && !page.lying ? HEADER_TABS_H : 0;
  const laid = { ...page, top: page.top + tabsH, h: page.h - tabsH };
  const { lying, h } = laid;
  const w = lying ? page.slab : page.across;
  // Beside the card the three have its height, as far as that suits them; what else stands there takes from it.
  const accountH = unproved ? stripH + Spacing.sm : 0;
  const beside = h - LIP - 2 * Spacing.sm - accountH;
  const grown = lying ? Math.max(unproved ? GROWN.least : 1, Math.min(GROWN.most, beside / ((BESIDE_H - 2 * Spacing.sm) * text))) : 1;
  const entering = reduceMotion ? undefined : FadeIn.duration(Motion.duration.travel);

  const views = [
    { value: "me", label: t("profile.title") },
    { value: "earned", label: t("profile.achievementsTitle") },
    { value: "look", label: t("home.customize") },
  ] as const;
  const turnTo = (next: Shown) => {
    setDraft(null);
    setFigureDraft(null);
    setView(next);
  };

  const fresh = stats?.roundsPlayed === 0;

  const standing = (
    <Answered first={statsQuery} others={[ratingQuery, historyQuery]} has={stats !== undefined} says={{ loading: t("profile.statsLoadingA11yLabel"), title: t("profile.statsErrorTitle"), retry: t("profile.retryStatsA11yLabel") }}>
      {!(fresh && lying && h < RENAME_AIRY_H) && <RatingKey rating={ratingQuery.data} w={w} h={H.rating * text * grown} />}
      {fresh ? (
        <Panel style={lying && h < RENAME_AIRY_H ? styles.emptyTight : styles.empty}><NoRounds room={h - accountH - H.rating * text * grown} /></Panel>
      ) : (
        stats && <KnownKey stats={stats} h={H.figure * text * grown} />
      )}
      {history.length > 0 && <FormKey history={history} w={w} h={H.form * text * grown} />}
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
              <SlabKey label={t("profile.signedOutAction")} onPress={() => openPage("/auth")} style={{ width: page.lying ? SIGN_IN.w : SIGN_IN.upright, height: TOUCH_TARGET_MIN }}>
                <SlabText size={SIGN_IN.words} lines={2}>{t(page.lying ? "profile.signedOutAction" : "auth.tabLogin")}</SlabText>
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
          <Own username={user.username} drawn={typed} figure={figure} page={laid} under={(fresh ? H.rating + Spacing.sm + EMPTY_H : BESIDE_H) * text + accountH} onRename={draft === null && figureDraft === null ? () => setDraft(user.username) : undefined} onFigure={draft === null && figureDraft === null ? () => setFigureDraft(figure) : undefined} />
          {draft !== null ? (
            // At once: what is still arriving on the web is hidden, and a field that is hidden takes no focus.
            <View style={[styles.board, lying && { width: w }]}>
              <Rename username={user.username} draft={draft} drawn={own === null} tight={lying && h < RENAME_AIRY_H} onDraft={setDraft} onDone={() => setDraft(null)} />
              <AccountKey word={t("profile.accountDoor")} onPress={openAccount} />
            </View>
          ) : figureDraft !== null ? (
            <View style={[styles.board, lying && { width: w }]}>
              <FigureChoice figure={own} draft={figureDraft} tight={lying && h < RENAME_AIRY_H} onDraft={setFigureDraft} onDone={() => setFigureDraft(null)} />
            </View>
          ) : (
            <Animated.View entering={entering} style={[styles.board, lying && { width: w }]}>
              {unproved && <AccountKey word={t(unproved)} note={t(unproved === "profile.verifyEmailTitle" ? "profile.verifyEmailNote" : "profile.addEmailNote")} onPress={prove} />}
              {standing}
            </Animated.View>
          )}
        </View>
      )}
      {user && view === "earned" && (
        // Keyed so the fade is spent on the medals too, not only on the loading bars.
        <Animated.View key={String(achievementsQuery.isLoading)} entering={entering} style={[styles.earned, lying && { minHeight: h }]}>
          <Answered page first={achievementsQuery} others={[]} has={achievementsQuery.data !== undefined} says={{ loading: t("profile.achievementsLoadingA11yLabel"), title: t("profile.achievementsErrorTitle"), retry: t("profile.retryAchievementsA11yLabel") }}>
            {achievements.length > 0 && <MedalWall page={laid} achievements={achievements} />}
          </Answered>
        </Animated.View>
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
  board: { gap: Spacing.sm, paddingBottom: LIP },
  own: { alignItems: "center" },
  corner: { position: "absolute", right: -Spacing.md, bottom: -Spacing.sm },
  named: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.sm, maxWidth: "100%", height: NAME_H },
  name: { flexShrink: 1 },
  abreast: { flex: 1, flexDirection: "row", alignItems: "flex-start" },
  known: { flex: 1 },
  label: { ...Type.body, color: Colors.text },
  close: { lineHeight: FontSize.sm * 1.2 },
  strong: { ...Type.bodyStrong, fontSize: FontSize.md },
  key: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.cosy, paddingHorizontal: Spacing.wide },
  words: { flex: 1, alignItems: "flex-start", gap: Spacing.xxs },
  rating: { fontFamily: Font.title, fontSize: FontSize.hero, lineHeight: FontSize.hero, color: Colors.text, fontVariant: ["tabular-nums"] },
  medals: { flexDirection: "row", gap: Spacing.xs },
  empty: { paddingHorizontal: Spacing.wide, paddingVertical: Spacing.xs },
  emptyTight: { paddingHorizontal: Spacing.sm },
  rename: { padding: Spacing.wide, gap: Spacing.sm },
  tight: { padding: Spacing.sm, gap: Spacing.slim },
  actions: { flexDirection: "row", gap: Spacing.sm },
  action: { flex: 1 },
  actionKey: { paddingHorizontal: Spacing.xs },
});
