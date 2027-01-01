import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { AppModal } from "@/components/AppModal";
import { useCardPlace } from "@/components/AskCard";
import { Avatar } from "@/components/Avatar";
import { CardTold } from "@/components/CardTold";
import { DialogBody, DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { IconButton } from "@/components/IconButton";
import { MenuButton } from "@/components/MenuButton";
import { MenuLayout } from "@/components/MenuLayout";
import { nameSet, nameFits, nameWidth } from "@/components/nameFit";
import { ASIDE_GAP, HEADER_TABS_H, usePage } from "@/components/pageFrame";
import { OneCard } from "@/components/OneCard";
import { FRAME_TALL } from "@/components/parts/Frame";
import { Portrait, PortraitName } from "@/components/parts/Portrait";
import { UNDER_FRAME } from "@/components/parts/underFrame";
import { LIP, Slab } from "@/components/parts/Slab";
import { STRIP, Strip, StripList, useStripH } from "@/components/parts/Strip";
import { Track } from "@/components/parts/Track";
import { PlaceMedal } from "@/components/PlaceMedal";
import { PlayerMenu } from "@/components/PlayerMenu";
import { FreePlace } from "@/components/rooms/SunkPlace";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useTextRoom } from "@/components/textRoom";
import { useAuth } from "@/context/AuthContext";
import { useNotification } from "@/context/NotificationContext";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { PROVISIONAL_ROUNDS } from "@/lib/game/rating";
import { useFontScale } from "@/lib/device/orientation";
import { useTranslation, type TFn } from "@/lib/i18n";
import { podiumMetal } from "@/lib/placement";
import { ladderBoards, queryKey, useApi } from "@/lib/queries";
import { ratingWords } from "@/lib/ratingWords";
import { Colors, Enamel, Font, FontSize, Radius, Spacing, TOUCH_TARGET_MIN, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import gameCenter from "@/modules/murlan-game-center";
import type { LeaderboardEntryDto, RatingDto } from "@/shared/http";

/** Beside the list the podium has this share of the page, and more where its names need it and the list has its least to spare. */
const PODIUM_W = { share: 0.42, roomy: 0.56, names: 334, listLeast: 214 };
/** A page taller than this has more room than its list needs: the podium takes more of it. */
const ROOMY = 400;
/** How the three stand: the second to the left of the first, the third to the right. */
const STAND = [1, 0, 2] as const;
/** The step under each, and the medal set in it. */
const STEPS = [{ h: 82, medal: 34 }, { h: 68, medal: 30 }, { h: 58, medal: 26 }] as const;
const NAME_H = UNDER_FRAME.gap + UNDER_FRAME.name * UNDER_FRAME.leading;
const NAME_OUT = Spacing.xxs;
/** How much higher a step gets where its room is left over, and from where on its medal is larger with it. */
const GROWN = { most: 1.6, medalFrom: 1.3, medal: 1.3 };
/** A figure's hat stands this much of its frame's width out of it. */
const HAT = 0.1;
/** Of its column a frame takes this much, and the first's no more than this. */
const FACE = { share: 0.92, most: 150, least: 40 };
/** How many strips are drawn at first, and how many more each time their end comes near. */
const DRAWN = 16;
/** Upright, what the list keeps under the podium. */
const LIST_LEAST = 3;
/** Of a letter's size, how high a line of what is said of a rating is. */
const SAID_LEADING = 1.25;
/** Of a strip, what is not its name's: the figure, the key and what is between them, and what grows with the letters. */
const STRIP_TAKES = { wide: { fixed: 110, letters: 84 }, narrow: { fixed: 104, letters: 68 } };
/** A list less wide than this has its columns closer. */
const NARROW = 260;
const CLOSE_PLACE = 24;
const CLOSE_NUMBER = 44;

type Entry = LeaderboardEntryDto;

const spoken = (entry: Entry, self: boolean, t: TFn) =>
  t(self ? "ladder.rowSelfA11yLabel" : "ladder.rowA11yLabel", { rank: entry.rank, name: entry.username, rating: entry.rating });

type Named = { room: number; size: { fontSize: number } };

/** The names of one list in the room a strip has beside its figure, all of one size: a name too long even at the least size makes nobody else's smaller, and goes on a second line. */
function stripNames(names: readonly string[], w: number, text: number): Named {
  const { fixed, letters } = STRIP_TAKES[w < NARROW ? "narrow" : "wide"];
  const room = w - fixed - letters * text;
  const whole = names.filter((name) => nameFits(name, room));
  return { room, size: { fontSize: Math.min(FontSize.md, ...whole.map((name) => nameSet(name, room, FontSize.md, text))) } };
}

function StripName({ name, named: { room, size }, own }: { name: string; named: Named; own: boolean }) {
  const text = Math.max(1, useFontScale());
  const one = nameFits(name, room);
  const least = nameSet(name, room, FontSize.md, text);
  return <Text numberOfLines={one ? 1 : 2} style={[styles.name, one ? size : { fontSize: least, lineHeight: least * SAID_LEADING }, own && styles.ink]} {...a11yHidden()} adjustsFontSizeToFit={one} minimumFontScale={TEXT_FIT_MIN_SCALE}>{name}</Text>;
}

/** How high the line about the player's rating is, which holds all of it. */
function saidH(words: string, w: number, text: number, least: number): number {
  const room = w - TOUCH_TARGET_MIN - 2 * Spacing.cosy;
  return Math.max(least, Math.ceil(nameWidth(words, FontSize.sm * text) / room) * FontSize.sm * SAID_LEADING * text + 2 * Spacing.sm);
}

/** How wide a frame the podium has room for, and how high it is with that; where it `fills` its room the steps take what is left over, up to a height a step still has. */
function podiumSize(w: number, h: number, text: number, fills: boolean): { column: number; face: number; tall: number; steps: number } {
  const column = (w - (STAND.length - 1) * Spacing.sm) / STAND.length;
  const under = (STEPS[0].h + NAME_H) * text;
  const face = Math.max(FACE.least, Math.min(FACE.most, column * FACE.share, (h - under) / (FRAME_TALL + HAT)));
  const tall = face * (FRAME_TALL + HAT) + under;
  return { column, face, tall, steps: fills ? Math.min(GROWN.most * text, text + Math.max(0, h - tall) / STEPS[0].h) : text };
}

/** The first three, each on their step with their medal and their rating; a place nobody has yet shows its suit. */
function Podium({ entries, selfId, size: { column, face, steps } }: { entries: readonly Entry[]; selfId?: string; size: ReturnType<typeof podiumSize> }) {
  const { t } = useTranslation();
  const text = useTextRoom();
  const nameW = column + 2 * NAME_OUT;
  const grown = steps > GROWN.medalFrom * text;
  return (
    <View testID="ladder-podium" style={styles.podium}>
      {STAND.map((place) => {
        const entry = entries[place];
        const step = STEPS[place];
        const self = entry !== undefined && entry.userId === selfId;
        const portrait = entry && (
          <View style={[styles.framed, { width: column }]}>
            <Portrait name={entry.username} w={face} />
            <View style={[styles.podiumName, { minHeight: NAME_H * text }]} {...a11yHidden()}><PortraitName name={entry.username} room={nameW} /></View>
          </View>
        );
        return (
          <View key={place} style={[styles.framed, { width: column }]}>
            {entry ? (
              self ? portrait : <PlayerMenu player={{ id: entry.userId, username: entry.username }} opener={portrait} />
            ) : (
              <View style={{ paddingBottom: NAME_H * text }}><FreePlace w={face} seat={place} /></View>
            )}
            <Slab of={self ? "ivory" : "slab"} style={[styles.step, grown && styles.stepGrown, { width: column, height: step.h * steps }]}>
              <View style={styles.framed} {...(entry ? a11yGroup(spoken(entry, self, t)) : a11yHidden())}>
                <PlaceMedal metal={podiumMetal(place + 1)!} size={grown ? step.medal * GROWN.medal : step.medal}>{String(place + 1)}</PlaceMedal>
                {entry && <Text style={[styles.rating, styles.podiumRating, self && styles.ink]} {...a11yHidden()}>{entry.rating}</Text>}
              </View>
            </Slab>
          </View>
        );
      })}
    </View>
  );
}

/** Opens what a rating is made of. */
function WhatCounts({ me }: { me: RatingDto }) {
  const { t, tn } = useTranslation();
  const [asked, setAsked] = useState(false);
  const { season, rounds } = ratingWords(me, t, tn);
  const close = () => setAsked(false);
  return (
    <>
      <IconButton name="help-outline" label={t("ladder.whatCountsA11yLabel")} onPress={() => setAsked(true)} />
      <AppModal visible={asked} onRequestClose={close} onBackdropPress={close} accessibilityLabel={t("ladder.whatCountsTitle")}>
        <View style={dialogBackdrop} pointerEvents="box-none">
          <DialogCard title={t("ladder.whatCountsTitle")} close={{ label: t("common.close"), onPress: close }}>
            <DialogBody>
              <Text style={styles.strong}>{`${season}. ${rounds}.`}</Text>
              <Text style={styles.body}>{t("ladder.rankedOnlyNote", { playOnline: t("quickmatch.title"), mode2v2: t("quickmatch.mode2v2Label") })}</Text>
            </DialogBody>
          </DialogCard>
        </View>
      </AppModal>
    </>
  );
}

/** The player's own strip: their place or none yet, their name before anything else, and under it what stands behind their rating where that fits. */
function Mine({ me, rank, name, w, named }: { me: RatingDto; rank?: number; name: string; w: number; named: Named }) {
  const { t, tn } = useTranslation();
  const { short, spoken: said } = ratingWords(me, t, tn);
  const text = Math.max(1, useFontScale());
  const { room } = named;
  const close = w < NARROW;
  // Where the line is wider than the name's room it has the rating's too, which then stands beside the name alone.
  const under = !nameFits(short, room / text);
  const lineRoom = under ? room + CLOSE_NUMBER * text : room;
  const told = nameFits(short, lineRoom / text);
  const rating = <Text style={[styles.rating, close && styles.ratingClose, styles.ink]} {...a11yHidden()}>{me.rating}</Text>;
  return (
    <Strip own testID="ladder-mine" style={styles.strip}>
      <View style={[styles.told, close && styles.toldClose]} {...a11yGroup(rank === undefined ? said : `${rank}. ${said}`)}>
        <Text style={[styles.rank, close && styles.rankClose, text > 1 && { width: STRIP.place * text }, styles.ink]} {...a11yHidden()}>{rank === undefined ? "–" : rank}</Text>
        <Avatar name={name} size={close ? "xs" : "sm"} />
        <View style={styles.named} {...a11yHidden()}>
          <View style={styles.nameRow}>
            <StripName name={name} named={named} own />
            {told && under && rating}
          </View>
          {told && <Text numberOfLines={1} style={[styles.rounds, styles.ink, { fontSize: nameSet(short, lineRoom, FontSize.sm, text) }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{short}</Text>}
        </View>
        {!(told && under) && rating}
      </View>
      <WhatCounts me={me} />
    </Strip>
  );
}

/** For a player on the podium, whose place, name and rating stand there: what the rating is made of. */
function OnPodium({ me, w }: { me: RatingDto; w: number }) {
  const { t, tn } = useTranslation();
  const text = useTextRoom();
  const least = useStripH();
  const { rounds } = ratingWords(me, t, tn);
  return (
    <Strip testID="ladder-rounds" h={saidH(rounds, w, text, least)} style={styles.strip}>
      <Text style={styles.said}>{rounds}</Text>
      <WhatCounts me={me} />
    </Strip>
  );
}

/** Opens Game Center's own pages, or says where to sign in once it no longer asks. */
function GameCenterKey() {
  const { t } = useTranslation();
  const { showNotification } = useNotification();
  const open = async () => {
    if (await gameCenter!.openDashboard().catch(() => false)) return;
    showNotification({ type: "game_info", title: t("ladder.gameCenter"), message: t("ladder.gameCenterSignIn") });
  };
  return <IconButton name="trophy-outline" label={t("ladder.gameCenter")} onPress={open} />;
}

/** The current season's ranking: who leads it, everybody after them, and where the player stands. */
export function RankingScreen() {
  const { t, tn } = useTranslation();
  const { user } = useAuth();
  const [scope, setScope] = useState<keyof typeof ladderBoards>("global");
  const boardQuery = useApi(ladderBoards[scope]);
  const meQuery = useApi(queryKey("ratings/me"));
  const card = useCardPlace({ headed: true, tabbed: true });
  const text = useTextRoom();
  const scale = Math.max(1, useFontScale());
  const stripH = useStripH();

  const board = boardQuery.data ?? [];
  const me = meQuery.data;
  const nobody = boardQuery.isSuccess && scope === "global" && board.length === 0;
  const friendsAlone = boardQuery.isSuccess && scope === "friends" && board.length <= 1;
  const empty = nobody
    ? {
        title: t("ladder.emptyTitle"),
        body: t("ladder.emptyBody", { n: PROVISIONAL_ROUNDS, playOnline: t("quickmatch.title") }),
        key: { label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") },
      }
    : friendsAlone && {
        title: t("ladder.friendsEmptyTitle"),
        body: t("ladder.friendsEmptyBody"),
        key: { label: t("ladder.friendsEmptyAction"), onPress: () => router.push("/(online)/friends") },
      };
  const { lying, across, h: pageH } = usePage();
  const h = lying ? pageH - LIP : pageH - HEADER_TABS_H;
  const podiumW = lying ? Math.max(across * (pageH > ROOMY ? PODIUM_W.roomy : PODIUM_W.share), Math.min(PODIUM_W.names, across - ASIDE_GAP - PODIUM_W.listLeast)) : across;
  const w = lying ? across - podiumW - ASIDE_GAP : across;
  const place = board.findIndex((entry) => entry.userId === user?.id);
  const onPodium = place >= 0 && place < STAND.length;
  const rest = board.slice(STAND.length);
  const named = stripNames([...rest.map((entry) => entry.username), ...(user && !onPodium ? [user.username] : [])], w, scale);
  const mine = me && user && !onPodium ? <Mine me={me} rank={board[place]?.rank} name={user.username} w={w} named={named} /> : null;
  const underH = me && onPodium ? saidH(ratingWords(me, t, tn).rounds, w, text, stripH) + Spacing.sm : 0;
  const podium = podiumSize(podiumW, lying ? h : h - underH - Spacing.md - LIST_LEAST * (stripH + Spacing.sm), text, lying);
  const own = place - STAND.length;
  const [drawn, setDrawn] = useState(DRAWN);
  const close = w < NARROW;

  const failed = boardQuery.isError && (
    <ErrorBlock
      page
      stale={boardQuery.data !== undefined}
      title={t("ladder.errorTitle")}
      retry={{ label: t("common.retry"), a11yLabel: t("ladder.errorRetry"), onPress: () => Promise.all([boardQuery.refetch(), meQuery.refetch()]) }}
    />
  );
  const loading = (boardQuery.isLoading || meQuery.isLoading) && <LoadingBlock label={t(boardQuery.isLoading ? "ladder.loadingA11yLabel" : "ladder.meLoadingA11yLabel")} />;
  const ratingFailed = meQuery.isError && !boardQuery.isError && (
    <ErrorBlock
      stale={boardQuery.data !== undefined}
      title={t("ladder.meErrorTitle")}
      retry={{ label: t("common.retry"), a11yLabel: t("ladder.meRetryA11yLabel"), onPress: () => meQuery.refetch() }}
    />
  );
  const list = (
    <>
      {loading}
      {boardQuery.data !== undefined && failed}
      {rest.length > 0 && (
        <StripList key={scope} testID="ladder-list" h={(lying ? h : h - podium.tall - Spacing.md) - underH} count={rest.length} own={mine ? { at: place < 0 ? place : own, strip: mine } : undefined} onNear={() => setDrawn((n) => Math.min(rest.length, n + DRAWN))}>
          {rest.slice(0, drawn).map((entry) => {
            const self = entry.userId === user?.id;
            if (self && mine) return <React.Fragment key={entry.userId}>{mine}</React.Fragment>;
            return (
              <Strip key={entry.userId} own={self} style={styles.strip}>
                <View style={[styles.told, close && styles.toldClose]} {...a11yGroup(spoken(entry, self, t))}>
                  <Text style={[styles.rank, close && styles.rankClose, scale > 1 && { width: STRIP.place * scale }, self && styles.ink]} {...a11yHidden()}>{entry.rank}</Text>
                  <Avatar name={entry.username} size={close ? "xs" : "sm"} />
                  <StripName name={entry.username} named={named} own={self} />
                  <Text style={[styles.rating, close && styles.ratingClose, self && styles.ink]} {...a11yHidden()}>{entry.rating}</Text>
                </View>
                {self ? <View style={styles.menuSlot} /> : <PlayerMenu player={{ id: entry.userId, username: entry.username }} />}
              </Strip>
            );
          })}
        </StripList>
      )}
    </>
  );

  return (
    <MenuLayout
      header={
        <ScreenHeader
          title={t("ladder.title")}
          right={gameCenter && <GameCenterKey />}
          tabs={
            <Track
              views
              testID="ladder-scope"
              options={[
                { value: "global", label: t("ladder.scopeGlobal"), testID: "ladder-scope-global" },
                { value: "friends", label: t("ladder.scopeFriends"), testID: "ladder-scope-friends" },
              ]}
              value={scope}
              onChange={setScope}
            />
          }
        />
      }
      open
      card={empty ? card : undefined}
      scrollable={text > 1}
    >
      {failed && boardQuery.data === undefined ? (
        <View style={[styles.middle, { minHeight: h }]}>{failed}</View>
      ) : empty ? (
        <View testID={`ladder-rows-${scope}`}>
          <OneCard place={card} name={user?.username}>
            <CardTold title={empty.title} body={empty.body}>
              {me && user && <Mine me={me} rank={board[place]?.rank} name={user.username} w={card.column.w} named={stripNames([user.username], card.column.w, scale)} />}
              {loading}
              {ratingFailed}
              <MenuButton {...empty.key} variant="primary" />
            </CardTold>
          </OneCard>
        </View>
      ) : (
        <View testID={`ladder-rows-${scope}`} style={lying && [styles.toFoot, { height: h }]}>
          <View style={lying ? styles.beside : styles.under}>
            <Podium entries={board.slice(0, STAND.length)} selfId={user?.id} size={podium} />
            <View testID="ladder-board" style={[styles.board, { width: w }, !lying && styles.fills]}>
              {list}
              {rest.length === 0 && mine}
              {me && onPodium && <OnPodium me={me} w={w} />}
              {ratingFailed}
            </View>
          </View>
        </View>
      )}
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  beside: { flexDirection: "row", alignItems: "flex-end", gap: ASIDE_GAP },
  middle: { justifyContent: "center" },
  toFoot: { justifyContent: "flex-end" },
  under: { gap: Spacing.md },
  board: { gap: Spacing.sm },
  fills: { flexShrink: 1 },
  podium: { flexDirection: "row", alignItems: "flex-end", gap: Spacing.sm },
  framed: { alignItems: "center" },
  podiumName: { marginHorizontal: -NAME_OUT, paddingTop: UNDER_FRAME.gap },
  step: { justifyContent: "center", borderBottomLeftRadius: Radius.sm, borderBottomRightRadius: Radius.sm },
  stepGrown: { justifyContent: "flex-start", paddingTop: Spacing.cosy },
  podiumRating: { fontSize: FontSize.lg, minWidth: 0, textAlign: "center" },
  strip: { paddingRight: STRIP.end, gap: Spacing.xs },
  told: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  rank: { fontFamily: Font.title, fontSize: FontSize.md, color: Colors.textSecondary, width: STRIP.place, textAlign: "center", fontVariant: ["tabular-nums"] },
  toldClose: { gap: Spacing.xs },
  rankClose: { width: CLOSE_PLACE },
  ratingClose: { minWidth: CLOSE_NUMBER },
  name: { ...Type.bodyStrong, flex: 1, minWidth: 0 },
  named: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  rounds: Type.body,
  said: { ...Type.bodyStrong, flex: 1, lineHeight: FontSize.sm * SAID_LEADING },
  rating: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text, minWidth: STRIP.number, textAlign: "right", fontVariant: ["tabular-nums"] },
  ink: { color: Enamel.ivory.ink },
  menuSlot: { width: TOUCH_TARGET_MIN },
  strong: { ...Type.bodyStrong, fontSize: FontSize.md },
  body: { ...Type.body, color: Colors.text, lineHeight: FontSize.sm * 1.4 },
});
