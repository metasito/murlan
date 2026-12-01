import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
} from "react-native";
import { useIsLandscape, useOrientedWindow } from "@/lib/device/orientation";
import { router, useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  withSequence,
  Easing,
  ReduceMotion,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import { getLattice } from "@/components/cardFaceModel";
import { Avatar } from "@/components/Avatar";
import { DEFAULT_CARD_BACK } from "@/lib/cosmetics";
import { CardBacks } from "@/lib/tokens";
import {
  DEPTH_BANDS,
  LANDSCAPE_CARDS,
  PORTRAIT_CARDS,
  cardBox,
  restingPose,
  type FloatingCardSpec,
} from "@/components/homeCardField";
import { homeMenu, type HomeAction, type HomeTile } from "@/components/homeMenuModel";
import { holdsLiveTable } from "@/lib/tableHandles";
import { warmFelt } from "@/components/table/warmFelt";
import { uiFeedback } from "@/lib/device/feedback";
import Ionicons from "@expo/vector-icons/Ionicons";
import { queryKey, useApi } from "@/lib/queries";
import { useAuth } from "@/context/AuthContext";
import { useLocalSession } from "@/context/gameHooks";
import { useNotification } from "@/context/NotificationContext";
import { resumeOrDiscard } from "@/lib/game/resumeOrDiscard";
import { useInvites } from "@/context/SocketContext";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useLoop, type Loop } from "@/lib/motion";
import { useEntrance } from "@/lib/useEntrance";
import {
  Colors,
  FontSize,
  Gradient,
  Highlight,
  makeShadow,
  Motion,
  motionMs,
  Opacity,
  Radius,
  Shadow,
  Spacing,
  TOUCH_TARGET_MIN,
  Type,
} from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { SettingsModal } from "@/components/SettingsModal";
import { Wordmark } from "@/components/Wordmark";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { markTutorialSeen, tutorialSeen } from "@/lib/tutorialSeen";


/** The field borrows the lattice of the back a fresh install deals with. */
const LATTICE_SPACING = CardBacks[DEFAULT_CARD_BACK].lattice;
const LATTICE_INK = 0.22;
const LATTICE_STROKE = 0.6;

/**
 * The tail of a leg already `t0` of its *duration* through it.
 * `Easing.inOut(Easing.sin)` is exactly (1 - cos(pi t)) / 2, so a leg resumed
 * by restarting that ease leaves from a standstill — which is the tell that
 * the drift is a keyframe rather than motion that was already under way.
 */
function resumeSine(t0: number) {
  const covered = (1 - Math.cos(Math.PI * t0)) / 2;
  return (t: number) => {
    "worklet";
    return ((1 - Math.cos(Math.PI * (t0 + t * (1 - t0)))) / 2 - covered) / (1 - covered);
  };
}

/**
 * One drifting card. Two shared values carry three channels: the rise, and a
 * swing whose tilt and sideways travel peak together the way a hanging card's
 * do. Both start part-way through their first leg, so the field is already in
 * motion on first paint (components/homeCardField.ts).
 */
function FloatingCard({ spec, covered }: { spec: FloatingCardSpec; covered: boolean }) {
  const still = usePrefersReducedMotion() || covered;
  const band = DEPTH_BANDS[spec.depth];
  const { width, height } = cardBox(spec.depth);
  const { rise: restLift, swing: restSwing } = restingPose(spec);
  const lift = useSharedValue(restLift);
  const swing = useSharedValue(restSwing);

  /**
   * A there-and-back loop with no end, entered at `at` rather than at rest, so a
   * field of them is scattered and already moving on first paint. Under reduced
   * motion it is never started, and the card holds `at`: there is nothing here
   * to convey, only mood.
   *
   * How far along its *value* a card starts is not how far along its *time* it
   * starts — an ease is the difference between the two — so the entry point goes
   * back through the ease rather than standing in for a fraction of the leg.
   */
  const phased = (at: number, from: number, to: number, halfMs: number): Loop => {
    const t0 = Math.acos(1 - 2 * ((at - from) / (to - from))) / Math.PI;
    const leg = (target: number, ms: number) =>
      withTiming(target, { duration: ms, easing: Easing.inOut(Easing.sin) });
    return {
      lead: withTiming(to, { duration: halfMs * (1 - t0), easing: resumeSine(t0) }),
      cycle: withSequence(leg(from, halfMs), leg(to, halfMs)),
    };
  };
  useLoop(lift, covered ? null : () => phased(restLift, 0, 1, band.driftMs / 2));
  useLoop(swing, covered ? null : () => phased(restSwing, -1, 1, band.tiltMs / 2));
  useEffect(() => {
    if (!still) return;
    lift.set(restLift);
    swing.set(restSwing);
  }, [lift, still, restLift, restSwing, swing]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -lift.value * band.rise },
      { translateX: swing.value * band.sway },
      { rotate: `${spec.angle + swing.value * band.tilt}deg` },
    ],
  }));

  return (
    <Animated.View
      testID="floating-card"
      style={[
        styles.floatingCard,
        { left: `${spec.x * 100}%`, top: `${spec.y * 100}%`, width, height, opacity: band.opacity },
        makeShadow(Colors.shadow, 0, band.shadow.offsetY, band.shadow.opacity, band.shadow.radius, band.shadow.elevation),
        animStyle,
      ]}
    >
      {/* The shadow is cast by the view above, which does not clip: iOS reads
          `overflow: hidden` as masksToBounds, and a masked layer casts none. */}
      <View style={styles.floatingCardFace}>
        <LinearGradient colors={[Colors.feltLight, Colors.felt]} style={StyleSheet.absoluteFill} />
        <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path
            d={getLattice(width, height, LATTICE_SPACING)}
            stroke={Colors.gold}
            strokeOpacity={LATTICE_INK}
            strokeWidth={LATTICE_STROKE}
            fill="none"
          />
        </Svg>
        <View style={styles.floatingCardPattern} />
      </View>
    </Animated.View>
  );
}

/** The whole field, decorative and out of reach of both the tab order and
 * assistive technology. */
function CardField({ cards }: { cards: FloatingCardSpec[] }) {
  // A pushed screen leaves home mounted underneath it, still animating.
  const covered = !useIsFocused();
  return (
    <View testID="card-field" style={styles.cardField} pointerEvents="none" {...a11yHidden()}>
      {cards.map((spec) => (
        <FloatingCard key={`${spec.depth}-${spec.x}`} spec={spec} covered={covered} />
      ))}
    </View>
  );
}

function usePressScale() {
  const reduceMotion = usePrefersReducedMotion();
  const scale = useSharedValue(1);

  // Must precede the hook that reads `scale` — the React Compiler skips any
  // component that mutates a value a hook captured.
  const press = () => {
    if (reduceMotion) return;
    scale.value = withSequence(
      withTiming(PRESS_SCALE, { duration: Motion.duration.flash }),
      withTiming(1, { duration: Motion.duration.tap })
    );
  };

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return { style, press };
}

const PRESS_SCALE = 0.96;

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/**
 * The one thing on the screen worth doing next. Never two, never absent —
 * which of the ways to play is promoted is `homeMenu`'s decision, not this
 * component's.
 */
function HomeHero({
  label,
  sublabel,
  icon,
  onPress,
  step,
}: {
  label: string;
  sublabel?: string;
  icon: IconName;
  onPress: () => void;
  step: number;
}) {
  const entrance = useEntrance(step);
  const { style: pressed, press } = usePressScale();

  return (
    <Animated.View style={[styles.heroShell, entrance, pressed]}>
      <Pressable
        testID="home-hero"
        onPress={() => {
          press();
          uiFeedback("light");
          onPress();
        }}
        accessibilityLabel={sublabel ? `${label}. ${sublabel}` : label}
        {...a11yState({ role: "button" })}
        style={({ pressed: down }) => [styles.hero, down && styles.pressed]}
      >
        <LinearGradient
          colors={Gradient.menuButton}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.35, y: 1 }}
          style={StyleSheet.absoluteFill}
          {...a11yHidden()}
        />
        <View pointerEvents="none" style={styles.heroHighlight} />
        <View style={styles.heroDisc} {...a11yHidden()}>
          <Ionicons name={icon} size={HERO_ICON} color={Colors.gold} {...a11yHidden()} />
        </View>
        <View style={styles.heroText} {...a11yHidden()}>
          <Text style={styles.heroLabel} numberOfLines={1}>
            {label}
          </Text>
          {sublabel ? (
            <Text style={styles.heroSublabel} numberOfLines={1}>
              {sublabel}
            </Text>
          ) : null}
        </View>
        <Ionicons name="chevron-forward" size={HERO_CHEVRON} color={Colors.bg} {...a11yHidden()} />
      </Pressable>
    </Animated.View>
  );
}

const HERO_ICON = 24;
const HERO_CHEVRON = 22;
const HERO_DISC = 48;
const HERO_TRACKING = 0.5;
const TILE_ICON = 22;
const TILE_DISC = 44;
const TILE_MIN_H = 104;
const LOCK_ICON = 12;

/** A way to play that is not the hero: icon over label, and nowhere to look next. */
function HomeModeTile({
  label,
  reason,
  icon,
  onPress,
  step,
}: {
  label: string;
  /** Why it cannot be taken — spoken only; sighted players read the lock and
      the hero's "Sign in to play" above it. */
  reason?: string;
  icon: IconName;
  onPress: () => void;
  step: number;
}) {
  const entrance = useEntrance(step);
  const { style: pressed, press } = usePressScale();
  const disabled = reason !== undefined;

  return (
    <Animated.View style={[styles.tileSlot, entrance, pressed]}>
      <Pressable
        testID="home-mode-tile"
        onPress={() => {
          press();
          uiFeedback("light");
          onPress();
        }}
        disabled={disabled}
        accessibilityLabel={disabled ? `${label}. ${reason}` : label}
        {...a11yState({ role: "button", disabled })}
        style={({ pressed: down }) => [
          styles.tile,
          disabled && styles.tileDisabled,
          down && styles.pressed,
        ]}
      >
        {disabled ? null : (
          <LinearGradient
            colors={Gradient.menuCard}
            start={{ x: 0.2, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={StyleSheet.absoluteFill}
            {...a11yHidden()}
          />
        )}
        <View pointerEvents="none" style={styles.tileHighlight} />
        {disabled ? (
          <View style={styles.tileLock} {...a11yHidden()}>
            <Ionicons name="lock-closed" size={LOCK_ICON} color={Colors.textSecondary} {...a11yHidden()} />
          </View>
        ) : null}
        <View style={[styles.tileDisc, disabled && styles.tileDiscDisabled]} {...a11yHidden()}>
          <Ionicons
            name={icon}
            size={TILE_ICON}
            color={disabled ? Colors.textMuted : Colors.gold}
            {...a11yHidden()}
          />
        </View>
        <Text
          {...a11yHidden()}
          style={[styles.tileLabel, disabled && styles.tileLabelDisabled]}
          numberOfLines={2}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const NAV_ICON = 20;
const ACCOUNT_ICON = 20;
const PILL_ICON = 16;

/** One of the quiet destinations along the bottom: icon over word, no fill. */
function HomeNavItem({
  label,
  icon,
  testID,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  testID: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      accessibilityLabel={label}
      {...a11yState({ role: "button" })}
      style={({ pressed }) => [styles.navItem, pressed && styles.pressed]}
    >
      <View {...a11yHidden()}>{icon}</View>
      <Text {...a11yHidden()} style={styles.navLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Everything that is not a way to play. Signed out, Customize stands here for
 * the profile there is none of: the same screen, which carries the card back
 * and the felt, local and needing no account (#98).
 */
function HomeNav({ onSettings, step }: { onSettings: () => void; step: number }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const entrance = useEntrance(step);

  return (
    <Animated.View style={[styles.nav, entrance]}>
      <HomeNavItem
        label={t("home.howToPlay")}
        testID="home-how-to-play"
        icon={<Ionicons name="book-outline" size={NAV_ICON} color={Colors.textSecondary} />}
        onPress={() => router.push("/rules")}
      />
      {user ? null : (
        <HomeNavItem
          label={t("home.customize")}
          testID="home-account-profile"
          icon={<Ionicons name="color-palette-outline" size={NAV_ICON} color={Colors.textSecondary} />}
          onPress={goProfile}
        />
      )}
      <HomeNavItem
        label={t("home.settingsA11yLabel")}
        testID="home-account-settings"
        icon={<Ionicons name="settings-outline" size={NAV_ICON} color={Colors.textSecondary} />}
        onPress={onSettings}
      />
    </Animated.View>
  );
}

/** A place you land on rather than pass through, which is why it has no chevron. */
function HomeAccountButton({
  label,
  icon,
  badge,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      accessibilityLabel={label}
      {...a11yState({ role: "button" })}
      style={({ pressed }) => [styles.accountBtn, pressed && styles.pressed]}
    >
      <View {...a11yHidden()}>{icon}</View>
      {badge ? (
        <View style={styles.badge} {...a11yHidden()}>
          <Text style={styles.badgeText}>{badge > BADGE_MAX ? `${BADGE_MAX}+` : String(badge)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const BADGE_MAX = 9;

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

const FRIEND_REQUEST_STALE_MS = 15000;

const goProfile = () => router.push("/profile");
const goFriends = () => router.push("/(online)/friends");
const goRanking = () => router.push("/(online)/leaderboard");
const goSignIn = () => router.push("/auth");

/** Signed out, the one account action there is, named in words. */
function HomeSignIn() {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={() => {
        uiFeedback("light");
        goSignIn();
      }}
      accessibilityLabel={t("auth.tabLogin")}
      {...a11yState({ role: "button" })}
      style={({ pressed }) => [styles.signIn, pressed && styles.pressed]}
    >
      <View {...a11yHidden()}>
        <Ionicons name="log-in-outline" size={PILL_ICON} color={Colors.gold} {...a11yHidden()} />
      </View>
      <Text {...a11yHidden()} style={styles.signInText}>
        {t("auth.tabLogin")}
      </Text>
    </Pressable>
  );
}

/** Portrait: who you are on the left, the places about other people on the right. */
function HomeTopBar() {
  const { user } = useAuth();
  const { t, tn } = useTranslation();
  const requests = useFriendRequestCount();
  const entrance = useEntrance(0);

  if (!user) {
    return (
      <Animated.View style={[styles.topBar, styles.topBarEnd, entrance]}>
        <HomeSignIn />
      </Animated.View>
    );
  }

  return (
    <Animated.View style={[styles.topBar, entrance]}>
      <Pressable
        testID="home-account-profile"
        onPress={() => {
          uiFeedback("light");
          goProfile();
        }}
        accessibilityLabel={`${user.username}, ${t("profile.title")}`}
        {...a11yState({ role: "button" })}
        style={({ pressed }) => [styles.profileChip, pressed && styles.pressed]}
      >
        <Avatar name={user.username} size="sm" ring />
        <Text {...a11yHidden()} style={styles.profileName} numberOfLines={1}>
          {user.username}
        </Text>
      </Pressable>
      <View style={styles.topBarActions}>
        <HomeAccountButton
          label={requests > 0 ? tn("home.friendsA11yLabel", requests) : t("home.friendsLabel")}
          icon={<Ionicons name="people-outline" size={ACCOUNT_ICON} color={Colors.gold} />}
          badge={requests}
          onPress={goFriends}
        />
        <HomeAccountButton
          label={t("ladder.title")}
          icon={<Ionicons name="podium-outline" size={ACCOUNT_ICON} color={Colors.gold} />}
          onPress={goRanking}
        />
      </View>
    </Animated.View>
  );
}

/**
 * Landscape: the same entries, composed down the brand column rather than
 * along one line. Friends and Ranking are both about other people and read as
 * a pair under the player they belong to.
 */
function HomePlayerUnit() {
  const { user } = useAuth();
  const { t, tn } = useTranslation();
  const requests = useFriendRequestCount();
  const entrance = useEntrance(1);

  if (!user) {
    return (
      <Animated.View style={[styles.playerUnit, entrance]}>
        <HomeSignIn />
      </Animated.View>
    );
  }

  return (
    <Animated.View style={[styles.playerUnit, entrance]}>
      <Pressable
        onPress={() => {
          uiFeedback("light");
          goProfile();
        }}
        accessibilityLabel={`${user.username}, ${t("profile.title")}`}
        {...a11yState({ role: "button" })}
        style={({ pressed }) => [styles.avatarBtn, pressed && styles.pressed]}
        testID="home-account-avatar"
      >
        <Avatar name={user.username} size="lg" ring />
        <Text {...a11yHidden()} style={styles.playerName} numberOfLines={1}>
          {user.username}
        </Text>
      </Pressable>

      <View style={styles.pillPair} testID="home-account-pair">
        <HomePill
          label={requests > 0 ? tn("home.friendsA11yLabel", requests) : t("home.friendsLabel")}
          text={t("home.friendsLabel")}
          icon={<Ionicons name="people-outline" size={PILL_ICON} color={Colors.gold} />}
          badge={requests}
          onPress={goFriends}
        />
        <HomePill
          label={t("ladder.title")}
          text={t("ladder.title")}
          icon={<Ionicons name="podium-outline" size={PILL_ICON} color={Colors.gold} />}
          onPress={goRanking}
        />
      </View>
    </Animated.View>
  );
}

function HomePill({
  label,
  text,
  icon,
  badge,
  onPress,
}: {
  label: string;
  text: string;
  icon: React.ReactNode;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      accessibilityLabel={label}
      {...a11yState({ role: "button" })}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
    >
      <View {...a11yHidden()}>{icon}</View>
      <Text {...a11yHidden()} style={styles.pillText}>
        {text}
      </Text>
      {badge ? (
        <View style={styles.pillBadge} {...a11yHidden()}>
          <Text style={styles.badgeText}>{badge > BADGE_MAX ? `${BADGE_MAX}+` : String(badge)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * An invitation, where the player already is, with the join on it.
 *
 * The join cannot happen here: `joinRoom` lives in `OnlineGameContext`, whose
 * provider is mounted inside the `(online)` group alone, and hoisting it would
 * put a socket-backed game context above every signed-out screen. So the tap
 * records which room the player asked for and the online group performs it —
 * `SocketContext` sits above the whole app, so nothing is carried across the
 * route and a back-navigation cannot re-trigger the join.
 */
function HomeInviteCard({
  from,
  roomCode,
  step,
}: {
  from: string;
  roomCode: string;
  step: number;
}) {
  const { t } = useTranslation();
  const entrance = useEntrance(step);
  const { accept: acceptInvite } = useInvites();

  return (
    <Animated.View style={[styles.inviteCard, entrance]}>
      <Ionicons name="mail-unread-outline" size={INVITE_ICON} color={Colors.gold} {...a11yHidden()} />
      <Text style={styles.inviteText} numberOfLines={1}>
        {t("home.inviteWaiting", { name: from })}
      </Text>
      <Pressable
        testID="home-invite-join"
        onPress={() => {
          uiFeedback("light");
          acceptInvite(roomCode);
          router.push("/(online)");
        }}
        accessibilityLabel={t("home.inviteJoin")}
        {...a11yState({ role: "button" })}
        style={({ pressed }) => [styles.inviteJoin, pressed && styles.pressed]}
      >
        <Text {...a11yHidden()} style={styles.inviteJoinText}>
          {t("home.inviteJoin")}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const INVITE_ICON = 18;

const TILE_ICONS: Record<HomeAction, IconName> = {
  returnToTable: "arrow-undo-outline",
  resume: "play-outline",
  offline: "person-outline",
  friends: "people-outline",
  online: "earth-outline",
  passAndPlay: "phone-portrait-outline",
};

/**
 * Explicit rows, not `flexWrap`: Yoga's line-breaking for a `flexWrap` row
 * combining a percentage `flexBasis` with `gap` has gone stale mid-session on
 * device and dropped every tile to its own line. A row the code builds itself
 * never depends on that wrap decision. Four tiles make a square in portrait
 * and one line in landscape; otherwise rows hold three.
 */
function tileRows(tiles: HomeTile[], landscape: boolean): HomeTile[][] {
  const perRow = tiles.length === 4 ? (landscape ? 4 : 2) : 3;
  const rows: HomeTile[][] = [];
  for (let i = 0; i < tiles.length; i += perRow) rows.push(tiles.slice(i, i + perRow));
  return rows;
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { user, loading: authLoading } = useAuth();
  const tutorialDecided = useRef(false);
  const { hasSavedGame, resumeGame, resetGame } = useLocalSession();
  const { showNotification } = useNotification();
  const { invites: gameInvites } = useInvites();
  const { t } = useTranslation();
  const isLandscape = useIsLandscape();
  const { width: windowWidth } = useOrientedWindow();
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [activeRoom, setActiveRoom] = useState(false);
  // Re-read on focus rather than from a context: `OnlineGameContext` holds the
  // table and unmounts with the `(online)` route, so the only moment home can
  // trust is the one it is looked at.
  const homeFocused = useIsFocused();
  useEffect(() => {
    let cancelled = false;
    const read = homeFocused && user ? holdsLiveTable() : Promise.resolve(false);
    read
      .then((live) => {
        if (!cancelled) setActiveRoom(live);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [homeFocused, user]);

  useEffect(() => {
    warmFelt();
  }, []);

  const reduceMotion = usePrefersReducedMotion();
  const titleOpacity = useSharedValue(0);
  const titleScale = useSharedValue(TITLE_FROM);

  useEffect(() => {
    titleOpacity.value = withTiming(1, { duration: motionMs("reveal", reduceMotion), reduceMotion: ReduceMotion.Never });
    titleScale.value = reduceMotion
      ? 1
      : withTiming(1, {
          duration: Motion.duration.reveal,
          easing: Easing.out(Easing.back(TITLE_OVERSHOOT)),
        });
  }, [reduceMotion, titleOpacity, titleScale]);

  // First-launch onboarding: offer the interactive tutorial automatically, once
  // ever. This runs on every mount of the title screen, and every
  // `router.replace("/")` in the app remounts it, so "once" has to come from
  // the stored answer alone: app/tutorial.tsx writes it when the screen opens,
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
        router.push("/tutorial");
        return;
      }
      // The device knows and the account does not, so the write that should
      // have told it never landed — offline, or on a session that had expired.
      // Same call, so the account catches up on the next launch instead of
      // re-offering the tutorial on the player's next phone.
      if (user && !user.tutorialSeenAt) void markTutorialSeen(user.id);
    });
  }, [authLoading, user]);

  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOpacity.value,
    transform: [{ scale: titleScale.value }],
  }));

  // A floor, not just the real inset: on a notchless device (most desktop
  // browsers) env(safe-area-inset-*) is genuinely 0, and content flush
  // against the browser's raw edge is not a safe area, it's a missing margin.
  const topPad = Math.max(insets.top, Spacing.roomy);
  const bottomPad = Math.max(insets.bottom, Spacing.roomy);
  const leftPad = isLandscape ? insets.left : 0;
  const rightPad = isLandscape ? insets.right : 0;

  const menu = homeMenu({ savedGame: hasSavedGame, account: !!user, activeRoom });
  // The most recent, because an invitation that has just arrived is the one
  // the player is looking for. `SocketContext` appends.
  const invite = gameInvites.at(-1) ?? null;
  const openSettings = () => setSettingsVisible(true);

  // Resuming restores the context first; the table renders from what it finds.
  const go: Record<HomeAction, () => void> = {
    returnToTable: () => router.push("/(online)"),
    resume: () => {
      if (resumeOrDiscard({ resumeGame, resetGame })) {
        router.push("/game");
        return;
      }
      showNotification({
        type: "game_info",
        title: t("offlineGame.saveDiscardedTitle"),
        message: t("offlineGame.resumeUnavailableBody"),
      });
    },
    offline: () => router.push({ pathname: "/lobby", params: { mode: "bot" } }),
    friends: () => router.push("/(online)"),
    online: () => router.push("/(online)/quickmatch"),
    passAndPlay: () => router.push({ pathname: "/lobby", params: { mode: "local" } }),
  };

  // Each way to play is called what its destination calls itself, read from
  // the destination's own key.
  const label: Record<HomeAction, string> = {
    returnToTable: t("home.returnToTable"),
    resume: t("home.resumeGame"),
    offline: t("lobby.titleVsBot"),
    friends: t("onlineLobby.title"),
    online: t("quickmatch.title"),
    passAndPlay: t("lobby.titlePassPlay"),
  };

  const hero = (
    <HomeHero
      label={label[menu.hero]}
      sublabel={
        menu.heroNeedsAccount
          ? t("home.playOnlineSignedOut")
          : menu.hero === "returnToTable"
            ? t("home.returnToTableSublabel")
            : undefined
      }
      icon={TILE_ICONS[menu.hero]}
      onPress={
        menu.heroNeedsAccount
          ? () => router.push({ pathname: "/auth", params: { next: "/(online)/quickmatch" } })
          : go[menu.hero]
      }
      step={STEP_HERO}
    />
  );

  const rows = tileRows(menu.tiles, isLandscape);
  const tiles = (
    <View style={styles.tileGrid}>
      {rows.map((row, r) => (
        <View key={row.map((tile) => tile.action).join("-")} style={styles.tileRow}>
          {row.map((tile, i) => (
            <HomeModeTile
              key={tile.action}
              label={label[tile.action]}
              reason={tile.disabled ? t("home.requiresAccount") : undefined}
              icon={TILE_ICONS[tile.action]}
              onPress={go[tile.action]}
              step={STEP_TILES + r * rows[0].length + i}
            />
          ))}
        </View>
      ))}
    </View>
  );

  const nav = <HomeNav onSettings={openSettings} step={STEP_TILES + menu.tiles.length} />;

  const wordmark = (
    <Animated.View style={[titleStyle, styles.wordmarkRow]}>
      <Wordmark width={isLandscape ? WORDMARK_W_LANDSCAPE : Math.min(WORDMARK_W, windowWidth - 2 * Spacing.xl)} />
      {__DEV__ && (
        <View style={styles.devBadge}>
          <Text style={styles.devBadgeText}>DEV</Text>
        </View>
      )}
    </Animated.View>
  );

  const backdrop = (
    <>
      <LinearGradient
        colors={[Colors.bg, Colors.bgCard, Colors.feltDark]}
        locations={GRADIENT_STOPS}
        style={StyleSheet.absoluteFill}
      />
      <CardField cards={isLandscape ? LANDSCAPE_CARDS : PORTRAIT_CARDS} />
    </>
  );

  if (isLandscape) {
    return (
      <View
        style={[
          styles.container,
          { paddingTop: topPad, paddingBottom: bottomPad, paddingLeft: leftPad, paddingRight: rightPad },
        ]}
      >
        {backdrop}
        <View style={styles.landscapeRow}>
          <View style={styles.brandColumn}>
            {wordmark}
            <HomePlayerUnit />
          </View>

          <ScrollView
            style={styles.playColumn}
            contentContainerStyle={styles.playColumnContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.playGroup}>
              {invite && <HomeInviteCard from={invite.from} roomCode={invite.roomCode} step={STEP_INVITE} />}
              {hero}
              {tiles}
            </View>
            {nav}
          </ScrollView>
        </View>
        <SettingsModal visible={settingsVisible} onClose={() => setSettingsVisible(false)} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: topPad, paddingBottom: bottomPad }]}>
      {backdrop}
      <HomeTopBar />

      {/* Logo and play are one group, centred in what the bars leave: the
          slack falls above the logo and below the tiles, never between. */}
      <ScrollView
        style={styles.portraitBody}
        contentContainerStyle={styles.portraitBodyContent}
        showsVerticalScrollIndicator={false}
      >
        {wordmark}
        <View style={styles.playBlock}>
          {invite && <HomeInviteCard from={invite.from} roomCode={invite.roomCode} step={STEP_INVITE} />}
          {hero}
          {tiles}
        </View>
      </ScrollView>

      <View style={styles.portraitNav}>{nav}</View>
      <SettingsModal visible={settingsVisible} onClose={() => setSettingsVisible(false)} />
    </View>
  );
}

const GRADIENT_STOPS = [0, 0.5, 1] as const;
const TITLE_FROM = 0.85;
const TITLE_OVERSHOOT = 1.5;
const STEP_INVITE = 1;
const STEP_HERO = 2;
const STEP_TILES = 3;

// The logo's width: the one thing on the screen that is not text to read.
const WORDMARK_W = 330;
const WORDMARK_W_LANDSCAPE = 200;
const HAIRLINE = 1;
const BADGE_SIZE = 18;
const BADGE_OFFSET = -4;
const BADGE_RING = 1.5;
const CARD_EDGE = 1.5;
const PROFILE_NAME_MAX = 160;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  pressed: { opacity: Opacity.pressed },

  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: Spacing.lg,
  },
  topBarEnd: { justifyContent: "flex-end" },
  topBarActions: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  profileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: TOUCH_TARGET_MIN,
    paddingLeft: Spacing.xs,
    paddingRight: Spacing.md,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgSurface,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldSoft,
  },
  profileName: { ...Type.bodyStrong, maxWidth: PROFILE_NAME_MAX },
  accountBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.full,
    backgroundColor: Colors.bgSurface,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldSoft,
  },
  signIn: {
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.slim,
    paddingHorizontal: Spacing.roomy,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgSurface,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldBorder,
  },
  signInText: { fontFamily: "Rajdhani_700Bold", fontSize: FontSize.md, color: Colors.gold },

  wordmarkRow: { alignSelf: "center" },
  devBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    backgroundColor: Colors.danger,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.slim,
    paddingVertical: Spacing.xxs,
  },
  devBadgeText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: FontSize.xxs,
    color: Colors.white,
    letterSpacing: 1,
  },

  portraitBody: { flex: 1 },
  portraitBodyContent: { flexGrow: 1, justifyContent: "center", gap: Spacing.lg },
  playBlock: { paddingHorizontal: Spacing.lg, gap: Spacing.cosy },
  portraitNav: { paddingHorizontal: Spacing.lg, marginTop: Spacing.md },

  heroShell: { borderRadius: Radius.full, ...Shadow.button },
  hero: {
    minHeight: HERO_DISC + 2 * Spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.wide,
    paddingLeft: Spacing.sm,
    paddingRight: Spacing.roomy,
    borderRadius: Radius.full,
    overflow: "hidden",
    backgroundColor: Colors.gold,
  },
  heroHighlight: {
    position: "absolute",
    top: 0,
    left: Spacing.xl,
    right: Spacing.xl,
    height: HAIRLINE,
    backgroundColor: Highlight.clear,
  },
  heroDisc: {
    width: HERO_DISC,
    height: HERO_DISC,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.bgCard,
  },
  heroText: { flex: 1 },
  heroLabel: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.xl,
    color: Colors.bg,
    letterSpacing: HERO_TRACKING,
  },
  heroSublabel: { fontFamily: "Inter_500Medium", fontSize: FontSize.xs, color: Colors.bg },

  tileGrid: { gap: Spacing.cosy },
  tileRow: { flexDirection: "row", gap: Spacing.cosy },
  tileSlot: { flex: 1 },
  tile: {
    flexGrow: 1,
    minHeight: TILE_MIN_H,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.lg,
    overflow: "hidden",
    backgroundColor: Colors.felt,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldBorder,
  },
  tileDisabled: { backgroundColor: Colors.bgCard, borderColor: Colors.border },
  tileHighlight: {
    position: "absolute",
    top: 0,
    left: Spacing.md,
    right: Spacing.md,
    height: HAIRLINE,
    backgroundColor: Highlight.soft,
  },
  tileLock: { position: "absolute", top: Spacing.cosy, right: Spacing.cosy },
  tileDisc: {
    width: TILE_DISC,
    height: TILE_DISC,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.goldGhost,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldSoft,
  },
  tileDiscDisabled: { backgroundColor: "transparent", borderColor: Colors.border },
  tileLabel: {
    fontFamily: "Rajdhani_600SemiBold",
    fontSize: FontSize.md,
    color: Colors.text,
    textAlign: "center",
  },
  tileLabelDisabled: { color: Colors.textSecondary },

  nav: {
    flexDirection: "row",
    alignSelf: "stretch",
    paddingTop: Spacing.sm,
    borderTopWidth: HAIRLINE,
    borderTopColor: Colors.border,
  },
  navItem: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.md,
  },
  navLabel: { ...Type.label },

  inviteCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.cosy,
    paddingVertical: Spacing.sm,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgSurface,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldBorder,
  },
  inviteText: { ...Type.bodyStrong, flex: 1 },
  inviteJoin: {
    minHeight: TOUCH_TARGET_MIN,
    justifyContent: "center",
    paddingHorizontal: Spacing.roomy,
    borderRadius: Radius.full,
    backgroundColor: Colors.gold,
  },
  inviteJoinText: { fontFamily: "Rajdhani_700Bold", fontSize: FontSize.md, color: Colors.bg },

  landscapeRow: { flex: 1, flexDirection: "row" },
  brandColumn: {
    width: "38%",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
    gap: Spacing.lg,
  },
  playColumn: { flex: 1 },
  playColumnContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  playGroup: { flexGrow: 1, justifyContent: "center", gap: Spacing.cosy },

  playerUnit: { alignItems: "center", gap: Spacing.cosy, alignSelf: "stretch" },
  avatarBtn: { alignItems: "center", gap: Spacing.xs, minHeight: TOUCH_TARGET_MIN },
  playerName: { ...Type.bodyStrong, maxWidth: "100%" },

  pillPair: { flexDirection: "row", gap: Spacing.sm, alignSelf: "stretch" },
  pill: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.slim,
    paddingHorizontal: Spacing.snug,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgSurface,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldSoft,
  },
  pillText: { ...Type.label, color: Colors.text },
  pillBadge: {
    minWidth: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: Radius.full,
    backgroundColor: Colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xs,
  },

  badge: {
    position: "absolute",
    top: BADGE_OFFSET,
    right: BADGE_OFFSET,
    minWidth: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: Radius.full,
    backgroundColor: Colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xs,
    borderWidth: BADGE_RING,
    borderColor: Colors.bg,
  },
  badgeText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: FontSize.xxs,
    color: Colors.white,
  },

  // The field clips, never a card: a card past the edge widens the page into a sideways scroll.
  cardField: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  floatingCard: {
    position: "absolute",
    borderRadius: Radius.sm,
    backgroundColor: Colors.felt,
  },
  floatingCardFace: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.sm,
    overflow: "hidden",
    borderWidth: CARD_EDGE,
    borderColor: Colors.goldDark,
  },
  floatingCardPattern: {
    position: "absolute",
    top: Spacing.xs,
    left: Spacing.xs,
    right: Spacing.xs,
    bottom: Spacing.xs,
    borderRadius: Radius.sm,
    borderWidth: HAIRLINE,
    borderColor: Colors.goldBorder,
  },
});
