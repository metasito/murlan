import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { router, useIsFocused, type Href } from "expo-router";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionSet, HomeActionButton } from "@/components/HomeAction";
import { HomeBackdrop, backdropPictures } from "@/components/HomeBackdrop";
import { HomeCards } from "@/components/HomeCards";
import { HomeLinks } from "@/components/HomeLinks";
import { HomeWords } from "@/components/HomeWords";
import { useNamePlace } from "@/components/bannerPlace";
import { brandPlace, homeLayout, nameLines, TITLE_LEADING, type HomeLayout } from "@/components/homeCardField";
import { fitSize } from "@/components/nameFit";
import { homeMenu, WAYS_TO_PLAY, type HomeAction, type HomeMode } from "@/components/homeMenuModel";
import { HOME_MODES } from "@/components/homeModes";
import { useConnectionClaim, useDeviceOffline } from "@/components/OfflineBanner";
import { setOpeningRoom, setOpeningStage, useOpening } from "@/components/openingStage";
import { flownOut, flyPast, useStandsUnderPages } from "@/components/pageFlight";
import { beatAt } from "@/components/parts/camera";
import { Opening } from "@/components/rooms/Opening";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { useRefusal } from "@/components/parts/useRefusal";
import { useSettingsDoor } from "@/components/useSettingsDoor";
import { keptDraft } from "@/components/rooms/flightPlan";
import { lastWay } from "@/components/rooms/way";
import { useRooms } from "@/components/rooms/roomsSlot";
import { useCamera } from "@/components/rooms/useCamera";
import { useCovered } from "@/components/rooms/useCovered";
import { SettingsSlot } from "@/components/menuSlots";
import { Wordmark } from "@/components/Wordmark";
import { useAuth } from "@/context/AuthContext";
import { useLocalSession } from "@/context/gameHooks";
import { TallRoom, useTextRoom } from "@/components/textRoom";
import { tallHome } from "@/components/textRoomModel";
import { useNotification } from "@/context/NotificationContext";
import { useInvites } from "@/context/SocketContext";
import { A11yStatus, a11yGroup, a11yHidden } from "@/lib/a11y";
import { useChosenCloth } from "@/lib/cosmetics";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { clamp01 } from "@/lib/timeline/easing";
import { event } from "@/lib/device/feedback";
import { e2e } from "@/lib/e2eConfig";
import { useFontScale, useOrientedWindow, useWholeWindow } from "@/lib/device/orientation";
import { useDensity } from "@/lib/sharp";
import { resumeOrDiscard } from "@/lib/game/resumeOrDiscard";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { fetchInTurn, fetchPictures } from "@/lib/pictures";
import { clipOverflow, webDeps } from "@/lib/platform";
import { queryKey, useApi } from "@/lib/queries";
import { holdsLiveTable } from "@/lib/tableHandles";
import {
  Colors,
  Font,
  FontSize,
  Layer,
  Menu,
  Motion,
  Radius,
  Spacing,
  TEXT_FIT_MIN_SCALE,
} from "@/lib/theme";
import { markTutorialSeen, tutorialSeen } from "@/lib/tutorialSeen";
import { evenly } from "@/lib/evenly";

const ACCOUNT_DESTINATION = { friends: "/(online)", online: "/(online)/quickmatch" } as const;

const FRIEND_REQUEST_STALE_MS = 15000;

/** How many friend requests are waiting, for whoever is signed in. */
function useFriendRequestCount() {
  const { user } = useAuth();
  const { data = [] } = useApi(queryKey("friends/requests"), {
    enabled: !!user,
    staleTime: FRIEND_REQUEST_STALE_MS,
    refetchOnWindowFocus: true,
  });
  return data.length;
}

/** No connection, or no answer from the server, said where the ways to play are, with the one that still works named. */
function HomeOfflineNotice({ title, layout, refused }: { title: string; layout: HomeLayout; /** Counts the presses on a card it is the reason against. */ refused: number }) {
  const { t } = useTranslation();
  const beats = useRefusal(refused);
  const body = t("offlineBanner.homeBody");
  const text = NOTICE_TEXT * Math.max(1, layout.k);
  const size = { fontSize: text, lineHeight: text * NOTICE_LEADING };
  const { w, lineW } = layout.words;
  return (
    <View testID="home-offline-banner" style={{ marginTop: Spacing.xxs, maxWidth: Math.min(w, Math.max(lineW * NOTICE_W, text * NOTICE_EMS)) }}>
      <A11yStatus label={`${title}. ${body}`} role="alert" />
      <Animated.View testID="home-offline-banner-beat" style={[styles.notice, beats]} {...a11yHidden()}>
        <Text testID="home-offline-banner-body" style={[styles.noticeText, size]}>
          <Text style={styles.noticeTitle}>{title}.</Text> {body}
        </Text>
      </Animated.View>
    </View>
  );
}

/**
 * Whose invitation it is, in the title's place. The join cannot happen here: `joinRoom` lives in
 * `OnlineGameContext`, whose provider is mounted inside the `(online)` group alone. So the button
 * records which room was asked for, and the online group performs it.
 */
function HomeInvite({ from, layout }: { from: string; layout: HomeLayout }) {
  const { t } = useTranslation();
  const said = t("home.inviteWaiting", { name: from });
  const [before, after] = aroundName(t("home.inviteWaiting", { name: NAME_HERE }));
  const { title, w } = layout.words;
  const fits = fitSize(said.length, w, { letter: INVITE_LETTER, least: 0, full: title });
  // A long name goes over to a line of its own: the two stand in the height of a title.
  const size = fits >= title * INVITE_LEAST ? fits : fitSize(from.length, w, { letter: INVITE_LETTER, least: FontSize.xs, full: title / 2 });
  const line = { fontSize: size, lineHeight: size * TITLE_LEADING };
  return (
    <>
    <A11yStatus label={said} />
    <View testID="home-invite" style={{ minHeight: title * TITLE_LEADING }} {...a11yGroup(said)}>
      <View style={[styles.inviteLine, { columnGap: size * INVITE_SPACE }]} {...a11yHidden()}>
        {!!before && <Text numberOfLines={1} style={[styles.inviteText, line]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{before}</Text>}
        <Text numberOfLines={1} style={[styles.inviteText, styles.inviteName, line]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{from}</Text>
        {!!after && <Text numberOfLines={1} style={[styles.inviteText, line]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{after}</Text>}
      </View>
    </View>
    </>
  );
}

/** A small key under the title, beside or in place of its sentence. */
function WordKey({ text, label = text, testID, k, onPress }: { k: number; text: string; label?: string; testID: string; onPress: () => void }) {
  return (
    <SlabKey testID={testID} label={label} onPress={onPress} face={WORD_KEY_H * Math.max(1, k) * Math.max(1, useFontScale())} style={styles.wordKey}>
      <View style={styles.wordKeyText}>
        <SlabText size={FontSize.md * Math.max(1, k)}>{text}</SlabText>
      </View>
    </SlabKey>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { user, loading: authLoading, remembering, unanswered } = useAuth();
  // Until the server has answered for a session this device has no copy of, home is laid out signed
  // out and says neither.
  const unknown = (authLoading || unanswered) && !user;
  const tutorialDecided = useRef(false);
  const { hasSavedGame: savedNow, resumeGame, resetGame } = useLocalSession();
  const { showNotification } = useNotification();
  const { invites: gameInvites, accept: acceptInvite, dismiss: dismissInvite, shownHere } = useInvites();
  const { t, locale } = useTranslation();
  const noInternet = useDeviceOffline();
  // A server that does not answer leaves the same ways to play as no connection, and is called what it is.
  const offline = noInternet || unanswered;
  const lost = t(noInternet ? "offlineBanner.text" : "home.serverSilent");
  const { width, height } = useOrientedWindow();
  const tall = useTextRoom();
  const layout = tallHome(homeLayout({ width, height }, insets), tall);
  const [linksTall, setLinksTall] = useState(0);
  const friendRequests = useFriendRequestCount();
  const settings = useSettingsDoor();
  const settingsVisible = settings.visible;
  const [activeRoom, setActiveRoom] = useState(false);
  const [chosen, setChosen] = useState<HomeMode | null>(lastWay);
  // Another player's choice says nothing about this one's: home opens anew when the account changes.
  const who = unknown ? undefined : (user?.id ?? null);
  const [was, setWas] = useState(who);
  if (who !== undefined && who !== was) {
    setWas(who);
    if (was !== undefined) setChosen(null);
  }
  // Re-read on focus rather than from a context: `OnlineGameContext` holds the
  // table and unmounts with the `(online)` route, so the only moment home can
  // trust is the one it is looked at.
  const homeFocused = useIsFocused();
  useConnectionClaim(homeFocused);
  // The table's first and last moves change it while home stands behind them: a whole screen nobody sees, drawn in their frame.
  const [hasSavedGame, setHasSavedGame] = useState(savedNow);
  if (homeFocused && hasSavedGame !== savedNow) setHasSavedGame(savedNow);
  const brand = useNamePlace(homeFocused, brandPlace(layout, width, insets));
  useEffect(() => {
    let cancelled = false;
    const read = homeFocused && user ? holdsLiveTable() : Promise.resolve(false);
    read
      .then((live) => {
        if (cancelled) return;
        setActiveRoom(live);
        if (live) setChosen(null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [homeFocused, user]);

  // First-launch onboarding: offer the interactive tutorial automatically, once
  // ever. This runs on every mount of the title screen, and every
  // `router.replace("/")` in the app remounts it, so "once" has to come from
  // the stored answer alone: components/TutorialScreen.tsx writes it when the screen opens,
  // not when it is completed. Never gates play — the player can leave by any
  // route.
  //
  // Nothing is asked until AuthProvider has answered once — the account half of
  // the answer arrives late and this screen renders before it. An unreachable
  // server answers `null`, and the device is then the whole answer. The ref
  // holds the decision to one per mount, not one per identity settled on.
  useEffect(() => {
    if (authLoading || tutorialDecided.current) return;
    tutorialDecided.current = true;
    tutorialSeen(user).then((seen) => {
      if (!seen) {
        // What was learnt there, or skipped, is best tried against the bots.
        setChosen("offline");
        router.push("/tutorial", { inTransition: true });
        return;
      }
      // The device knows and the account does not, so the write that should
      // have told it never landed — offline, or on a session that had expired.
      // Same call, so the account catches up on the next launch instead of
      // re-offering the tutorial on the player's next phone.
      if (user && !user.tutorialSeenAt) void markTutorialSeen(user.id);
    });
  }, [authLoading, user]);

  // The most recent, because an invitation that has just arrived is the one the player is looking
  // for. `SocketContext` appends.
  const invite = gameInvites.at(-1) ?? null;
  const [heard, setHeard] = useState<string | null>(null);
  if ((invite?.roomCode ?? null) !== heard) {
    setHeard(invite?.roomCode ?? null);
    if (invite && !activeRoom) setChosen("friends");
  }
  const saysInvites = homeFocused && !offline && !settingsVisible;
  useEffect(() => {
    shownHere(saysInvites);
    return () => shownHere(false);
  }, [saysInvites, shownHere]);

  const has = { savedGame: hasSavedGame, account: !!user, unknown, activeRoom, offline, invited: !!invite };
  const menu = homeMenu({ ...has, chosen });
  const front = menu.cards.findIndex((card) => card.mode === menu.front);
  const { stage } = useOpening();
  // What stood in front while nobody was known stays there as the answer lands.
  if (unknown && !remembering && stage === "done" && chosen === null) setChosen(menu.front);
  const turn = useOwnedValue(front);
  const reduceMotion = usePrefersReducedMotion();
  const calm = reduceMotion || e2e.noFlight;
  useEffect(() => setOpeningRoom(menu.front), [menu.front]);
  const deal = useOwnedValue(stage === "done" ? 1 : 0);
  useEffect(() => {
    if (stage === "reveal" && !reduceMotion) deal.set(withTiming(1, { duration: DEAL_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    // A hand half dealt deals itself out, whatever ended the opening.
    else if (stage === "done" && deal.get() === 0) deal.set(1);
  }, [deal, reduceMotion, stage]);
  const [warm, setWarm] = useState(false);
  /** The front room has all it needs, so the ones behind may be drawn too. */
  const [others, setOthers] = useState(false);
  /** What every room and its table opens with is in. */
  const [roomsIn, setRoomsIn] = useState(false);
  const rooms = useRooms();
  const settled = stage === "done";
  const cloth = useChosenCloth();
  const density = useDensity();
  const { width: wholeW, height: wholeH } = useWholeWindow();
  const inHand = useRef(menu.front);
  useEffect(() => {
    inHand.current = menu.front;
  }, [menu.front]);
  useEffect(() => {
    // Nothing is fetched or drawn behind a game.
    if (!settled || !rooms || !homeFocused) return;
    let wanted = true;
    const later = setTimeout(() => {
      setWarm(true);
      if (offline) return;
      const of = (way: HomeMode) => [...backdropPictures(way, { width, height }, density), ...rooms.insidePictures(way, { width, height }, density)];
      const first = inHand.current;
      const rest = WAYS_TO_PLAY.filter((way) => way !== first);
      void fetchInTurn([of(first), rooms.roomPictures({ width, height }, density)], () => wanted).then(() => {
        if (!wanted) return;
        setOthers(true);
        return fetchInTurn([...rest.map(of), rooms.tableOfRooms(cloth, locale)], () => wanted).then(() => wanted && setRoomsIn(true));
      });
    }, WARM_AFTER_MS);
    return () => {
      wanted = false;
      clearTimeout(later);
    };
  }, [cloth, density, height, homeFocused, locale, offline, rooms, settled, width]);
  useEffect(() => {
    // Of the room in front alone: each is a quarter of a megabyte, and only one is played next.
    if (roomsIn && rooms && homeFocused && !offline) fetchPictures([rooms.sharpTableOf(menu.front, cloth, { width: wholeW, height: wholeH }, insets)]);
  }, [cloth, homeFocused, insets, menu.front, offline, rooms, roomsIn, wholeH, wholeW]);
  const arriving = useAnimatedStyle(() => {
    const here = clamp01((deal.get() - ARRIVE_AFTER) / (1 - ARRIVE_AFTER));
    return { opacity: here, transform: [{ translateY: (1 - here) * ARRIVE_FROM }] };
  });
  const [refused, setRefused] = useState(0);
  const [risen, setRisen] = useState<HomeMode | null>(null);
  const choose = (mode: HomeMode) => {
    setRisen(null);
    setChosen(mode);
  };
  const { flight, trip, passing, homeward, open, enter, dive, whenHome: onHome, pressed } = useCamera(homeFocused, rooms !== null && tall === 1, (mode) => {
    setRisen(mode);
    setChosen(mode);
  }, turn, useCovered(homeFocused));
  const whenHome = (press: () => void) =>
    onHome(() => {
      if (!settings.isTaken()) press();
    });
  const left = !!trip || !!passing || settingsVisible || !homeFocused;
  /** 0 where home was left with the opening's logo still on its way: there is one logo, which goes, until the camera comes back. */
  const ownLogo = useOwnedValue(1);
  const leaveOpening = useCallback(() => {
    if (stage !== "reveal") return;
    ownLogo.set(0);
    deal.set(withTiming(1, { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never }));
    setOpeningStage("done");
  }, [deal, ownLogo, stage]);
  useEffect(() => {
    if (left) leaveOpening();
  }, [left, leaveOpening]);
  useEffect(() => {
    if (!left) ownLogo.set(1);
  }, [left, ownLogo]);
  useAnimatedReaction(
    () => flight.heading.get() < 0,
    (back) => {
      if (back) ownLogo.set(1);
    },
    webDeps([flight, ownLogo])
  );
  useStandsUnderPages(menu.front, flight);
  const leaveSettings = (to: "/rules" | "/tutorial" | "/auth") =>
    flownOut(() => {
      settings.leave(to);
      open(() => router.push(to, { inTransition: true }));
    });
  const logoGone = useAnimatedStyle(() => {
    const e = beatAt("home", flight.clock.get(), flight.heading.get());
    return {
      opacity: stage === "done" ? ownLogo.get() : 0,
      transform: [{ translateX: -LOGO_OUT.x * width * e }, { translateY: -LOGO_OUT.y * height * e }, { rotate: `${-LOGO_OUT.turn * e}deg` }, ...evenly(1 + LOGO_OUT.grow * e)],
    };
  });
  const linksGone = useAnimatedStyle(() => ({
    transform: [{ translateY: beatAt("home", flight.clock.get(), flight.heading.get()) * (height - layout.links.y + LINKS_CLEAR) }],
  }));
  const step = (by: 1 | -1) => {
    const count = menu.cards.length;
    let next = front;
    do next = (next + by + count) % count;
    while (menu.cards[next].unreachable);
    choose(menu.cards[next].mode);
  };
  const arrows = useRef(step);
  useEffect(() => {
    arrows.current = (by) => whenHome(() => step(by));
  });
  useEffect(() => {
    if (Platform.OS !== "web" || !homeFocused || settingsVisible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") arrows.current(1);
      else if (e.key === "ArrowLeft") arrows.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [homeFocused, settingsVisible]);

  // Resuming restores the context first; the table renders from what it finds.
  const openPage = (to: Href) =>
    whenHome(() =>
      open(() => {
        leaveOpening();
        // As a transition a page is made in slices, and what the camera goes past moves on meanwhile.
        const push = () => router.push(to, { inTransition: true });
        if (calm) push();
        else flyPast(push);
      })
    );
  const signInFor = (next: string) => () => openPage({ pathname: "/auth", params: { next } });
  const go: Record<HomeAction, () => void> = {
    returnToTable: () => dive("online", () => router.push("/(online)", { inTransition: true })),
    resume: () => {
      if (resumeOrDiscard({ resumeGame, resetGame })) {
        dive("offline", () => router.push("/game", { inTransition: true }));
        return;
      }
      showNotification({
        type: "game_info",
        title: t("offlineGame.saveDiscardedTitle"),
        message: t("offlineGame.resumeUnavailableBody"),
      });
    },
    join: () => {
      if (!invite) return;
      acceptInvite(invite.roomCode);
      dive("friends", () => router.push("/(online)", { inTransition: true }));
    },
    offline: () => enter("offline"),
    friends: () => enter("friends"),
    online: () => enter("online"),
    passAndPlay: () => enter("passAndPlay"),
  };

  // Each way to play is called what its destination calls itself, read from the destination's own key.
  const label: Record<HomeAction, string> = {
    returnToTable: t("home.returnToTable"),
    resume: t("home.resumeGame"),
    join: t("home.inviteJoin"),
    offline: t("lobby.titleVsBot"),
    friends: t("onlineLobby.title"),
    online: t("quickmatch.title"),
    passAndPlay: t("lobby.titlePassPlay"),
  };

  const act = menu.actionNeedsAccount ? signInFor(ACCOUNT_DESTINATION[menu.action as "friends" | "online"]) : go[menu.action];
  const plain = menu.action === menu.front && !menu.actionNeedsAccount;
  const actionText = plain ? t("gameTable.playLabel") : menu.actionNeedsAccount ? t("home.playOnlineSignedOut") : label[menu.action];
  const actionLabel = menu.actionNeedsAccount
    ? `${label[menu.action]}. ${actionText}`
    : menu.action === "join" && invite
      ? `${actionText}. ${t("home.inviteWaiting", { name: invite.from })}`
      : menu.action === "returnToTable"
      ? `${actionText}. ${t("home.returnToTableSublabel")}`
      : label[menu.action];

  /** A card that waits comes forward, and where its room is all it leads to the camera goes on into it. */
  const take = (mode: HomeMode) => {
    choose(mode);
    const { action, actionNeedsAccount } = homeMenu({ ...has, chosen: mode });
    if (action === mode && !actionNeedsAccount) enter(mode, true);
  };

  const refuse = () => {
    event([{ kind: "reject" }]);
    setRefused((n) => n + 1);
  };

  const underFront = offline ? (
    <HomeOfflineNotice title={lost} layout={layout} refused={refused} />
  ) : menu.offersOwnRoom ? (
    <View style={[styles.wordKeys, { marginTop: layout.words.under }]}>
      {(!layout.landscape || layout.k > OWN_ROOM_FROM) && <WordKey testID="home-own-room" k={layout.k} text={t("home.ownRoom")} onPress={go.friends} />}
      <WordKey testID="home-not-now" k={layout.k} text={t("home.inviteNotNow")} label={`${t("home.inviteNotNow")}. ${t("friends.dismissInviteA11yLabel", { username: invite?.from ?? "" })}`} onPress={() => invite && dismissInvite(invite.roomCode)} />
    </View>
  ) : menu.offersNewMatch ? (
    <View style={{ marginTop: layout.words.under }}>
      <WordKey testID="home-new-match" k={layout.k} text={t("result.newMatch")} label={`${t("result.newMatch")}. ${label.offline}`} onPress={go.offline} />
    </View>
  ) : menu.action === "returnToTable" ? (
    t("home.returnToTableSublabel")
  ) : null;

  const words = menu.cards.map(({ mode }) => ({
    title: mode === menu.front && menu.offersOwnRoom && invite ? <HomeInvite from={invite.from} layout={layout} /> : t(HOME_MODES[mode].title),
    under: (mode === menu.front && underFront) || t(HOME_MODES[mode].line),
  }));
  const cards = menu.cards.map(({ mode, locked, unreachable }) => {
    const reason = unreachable ? lost : locked ? t("home.requiresAccount") : undefined;
    return {
      mode,
      name: nameLines(t(HOME_MODES[mode].title), layout.cards),
      label: reason ? `${label[mode]}. ${reason}` : label[mode],
      unreachable,
      guest: mode === "friends" && !offline ? invite?.from : undefined,
    };
  });

  const ready = warm && homeFocused && menu.action === menu.front && !menu.actionNeedsAccount ? menu.front : null;
  const behind = trip?.mode ?? ready;

  return (
    <View role="main" style={[styles.container, clipOverflow, remembering && styles.unread]}>
      <HomeBackdrop mode={menu.front} turn={turn} warm={others && !offline} flight={flight} />
      <View testID="home-things" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <TallRoom by={tall} height={layout.links.y + linksTall + insets.bottom}>
      <HomeCards
        cards={cards}
        front={front}
        chosen={chosen === menu.front && risen !== menu.front}
        taken={trip?.way === "in" && trip.taken}
        turn={turn}
        deal={deal}
        flight={flight}
        flies={trip && rooms?.bringsObject(trip.mode, trip.way === "out" ? trip.draft : keptDraft(trip.mode), user?.username ?? t("lobby.defaultPlayerName1"), t) ? trip.mode : null}
        field={layout.cards}
        onChoose={(mode) => whenHome(() => choose(mode))}
        onTake={(mode) => whenHome(() => take(mode))}
        onRefuse={refuse}
        onPlay={() => whenHome(act)}
      />
      <View testID="home-brand" style={styles.over}>
        <Animated.View style={[{ position: "absolute", left: layout.logo.x, top: layout.logo.y }, logoGone]}>
          <Animated.View style={brand}>
          {/* The largest picture of all, and unseen until then: on the web it would keep the opening's own waiting. */}
          {stage !== "covered" && <Wordmark width={layout.logo.w} />}
          </Animated.View>
          {__DEV__ && (
            <View style={styles.devBadge}>
              <Text style={styles.devBadgeText}>DEV</Text>
            </View>
          )}
        </Animated.View>
        <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, arriving]}>
          <HomeWords words={words} front={front} turn={turn} layout={layout} flight={flight} />
          <HomeActionButton set={actionSet(actionText, layout.k)} label={actionLabel} box={layout.action} k={layout.k} flight={flight} onPress={() => whenHome(act)} />
          <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, linksGone]}>
            <HomeLinks
              layout={layout}
              username={user?.username}
              asks={!unknown && !menu.actionNeedsAccount}
              tall={tall > 1}
              onTall={setLinksTall}
              friendRequests={friendRequests}
              offReason={offline ? lost : undefined}
              onProfile={() => openPage("/profile")}
              onSignIn={() => openPage("/auth")}
              onFriends={() => openPage("/(online)/friends")}
              onRanking={() => openPage("/(online)/leaderboard")}
              onRules={() => openPage("/rules")}
              onSettings={() => whenHome(settings.open)}
            />
          </Animated.View>
        </Animated.View>
      </View>
      </TallRoom>
      </View>
      {behind && rooms ? (
        <rooms.FlyingRoom
          key={behind}
          mode={behind}
          carried={trip?.way === "out" ? trip.draft : undefined}
          flight={flight}
          shown={!!trip}
          leaving={homeward}
          was={actionSet(actionText, layout.k)}
          {...pressed}
        />
      ) : null}
      {passing ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.inside]}>
          <Opening mode={passing} flight={flight} />
        </View>
      ) : null}
      <SettingsSlot
        visible={settingsVisible}
        room={menu.front}
        onClose={() => flownOut(settings.shut)}
        onLeave={leaveSettings}
      />
    </View>
  );
}

/** Shorter than the logo's flight home (components/openingMotion.ts), so nothing is cut off as it lands. */
const DEAL_MS = 800;
const ARRIVE_FROM = 14;
/** The words start while the logo is still on its way, once it has left the place they stand in. */
const ARRIVE_AFTER = 0.3;
/** Where the logo goes as the camera passes it, in windows, how far it turns, and how much larger it grows. */
const LOGO_OUT = { x: 0.34, y: 0.3, turn: 8, grow: 0.35 };
const LINKS_CLEAR = 10;
/** Beside "not now", the way to one's own room clears the front card from here on; below, it is on the friends' card once the invite is away. */
const OWN_ROOM_FROM = 0.95;
const NOTICE_TEXT = 14;
const NOTICE_LEADING = 1.25;
/** It fills its lines, where the sentence of a way to play ends short of the front card by itself. */
const NOTICE_W = 0.88;
/** Narrower than this it takes a fourth line, which has no room on a small phone. */
const NOTICE_EMS = 11;
const WORD_KEY_H = 38;
/** The invitation keeps to one line down to this share of a title, and its spaces, in its own font size. */
const INVITE_LEAST = 0.6;
const INVITE_SPACE = 0.25;
/** A letter's share of its size in the title's face, capitals and digits among them. */
const INVITE_LETTER = 0.62;
/** Stands for the inviter in the sentence, so that a long name goes over to a line of its own. */
const NAME_HERE = "\u0000";
const aroundName = (sentence: string): string[] => sentence.split(NAME_HERE).map((words) => words.trim());
/** Home has been still for this long before it fetches what it does not show yet. */
const WARM_AFTER_MS = 1500;

const styles = StyleSheet.create({
  // For the moment before the device has said who plays, so that no other player's home flashes by.
  unread: { opacity: 0 },
  container: { flex: 1, backgroundColor: Menu.night, overflow: "hidden" },
  over: { ...StyleSheet.absoluteFill, zIndex: Layer.overlay, pointerEvents: "box-none" },
  inside: { zIndex: Layer.overlay + 1 },
  devBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    backgroundColor: Colors.danger,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.slim,
    paddingVertical: Spacing.xxs,
  },
  devBadgeText: { fontFamily: Font.small, fontSize: FontSize.xs, color: Colors.dangerInk },

  notice: { transformOrigin: "left center" },
  noticeTitle: { fontFamily: Font.small, color: Menu.words },
  noticeText: { fontFamily: Font.textStrong, color: Menu.line },
  inviteLine: { flexDirection: "row", flexWrap: "wrap" },
  inviteName: { maxWidth: "100%" },
  inviteText: { flexShrink: 0, fontFamily: Font.display, color: Menu.words },
  wordKeys: { flexDirection: "row", gap: Spacing.sm },
  wordKey: { alignSelf: "flex-start" },
  wordKeyText: { paddingHorizontal: Spacing.md },
});
