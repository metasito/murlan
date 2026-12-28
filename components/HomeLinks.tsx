import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated from "react-native-reanimated";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { Avatar } from "@/components/Avatar";
import { linkTall, type HomeLayout } from "@/components/homeCardField";
import { useSink } from "@/components/parts/press";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, Menu, Opacity, Radius, Spacing, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { boxStyle } from "@/components/boxStyle";

const GLYPH_BOX = "0 0 24 24";
const GLYPH_STROKE = 2;
const GLYPHS: Record<"customize" | "signIn" | "friends" | "ranking" | "rules" | "settings", ReactNode> = {
  customize: (
    <>
      <Rect x={5} y={3} width={14} height={18} rx={3} />
      <Path d="M12 8.2l2.8 3.8-2.8 3.8-2.8-3.8z" />
    </>
  ),
  signIn: <Path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14M4 12h10.5M10.5 8l4 4-4 4" />,
  friends: (
    <>
      <Rect x={2.6} y={3.4} width={10.4} height={14} rx={3} transform="rotate(-9 8 10)" />
      <Path d="M14.6 7.2l3.2.5a2.6 2.6 0 0 1 2.2 3l-1.3 8a2.6 2.6 0 0 1-3 2.2l-4.3-.7a2.6 2.6 0 0 1-2.1-1.9" />
    </>
  ),
  ranking: (
    <>
      <Rect x={9} y={3.5} width={6} height={17} rx={1.8} />
      <Path d="M9 10.5H4.8A1.8 1.8 0 0 0 3 12.3v6.4a1.8 1.8 0 0 0 1.8 1.8H9M15 13.5h4.2a1.8 1.8 0 0 1 1.8 1.8v3.4a1.8 1.8 0 0 1-1.8 1.8H15" />
    </>
  ),
  rules: (
    <>
      <Path d="M12 6.4C10.2 4.9 7.6 4.3 4.6 4.5A1.6 1.6 0 0 0 3 6.1v11a1.6 1.6 0 0 0 1.7 1.6c2.9-.2 5.5.4 7.3 1.8 1.8-1.4 4.4-2 7.3-1.8A1.6 1.6 0 0 0 21 17.1v-11a1.6 1.6 0 0 0-1.6-1.6c-3-.2-5.6.4-7.4 1.9z" />
      <Path d="M12 6.4v14" />
    </>
  ),
  settings: (
    <>
      <Path d="M3 7.5h8.5M17.5 7.5H21M3 16.5h3.5M12.5 16.5H21" />
      <Circle cx={14.5} cy={7.5} r={3} />
      <Circle cx={9.5} cy={16.5} r={3} />
    </>
  ),
};

const GAP = 28;
const GLYPH_GAP = 7;
const NAME_MAX = 96;
const SINK = { travel: 2, shrink: 0.03 };
const BADGE = 16;
/** Over the glyph's empty upper right corner, and so far past it that the word can keep 6 from it. */
const BADGE_OUT = { up: 5, right: 5, clear: 6 };
const BADGE_MAX = 9;
const TEXT_MIN = 14;
const TEXT = 15;
/** Upright, every link is a glyph over its word. */
const UPRIGHT_TEXT = 12;
const UPRIGHT_GLYPH = 20;
/** Narrower than this five words do not stand side by side upright: the rules are then one tap further, in the settings. */
const FIVE_FROM = 350;

interface LinkProps {
  text: string;
  label?: string;
  testID?: string;
  glyph?: keyof typeof GLYPHS;
  /** Stands where the glyph would. */
  face?: ReactNode;
  /** Left out where nothing is counted. */
  badge?: number;
  /** Why it is off, when it is. */
  offReason?: string;
  strong?: boolean;
  onPress: () => void;
}

function HomeLink({ text, label = text, testID, glyph, face, badge, offReason, strong = false, onPress, layout, beside }: LinkProps & { layout: HomeLayout; /** Its word beside the glyph, not under it. */ beside: boolean }) {
  const { k } = layout;
  const off = offReason !== undefined;
  // The room for a number is there before the number is, so that nothing moves as it comes.
  const counted = badge !== undefined;
  const { sunk, sink } = useSink(SINK.travel, SINK.shrink);
  const size = beside ? linkTall(k) : UPRIGHT_GLYPH;
  return (
    <Pressable
      testID={testID}
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      disabled={off}
      accessibilityLabel={off ? `${label}. ${offReason}` : label}
      {...a11yState({ role: "button", disabled: off })}
      style={[beside ? styles.link : styles.uprightLink, off && styles.off]}
    >
      <Animated.View style={[beside ? [styles.linkInner, { gap: Math.max(GLYPH_GAP * k, counted ? BADGE_OUT.right + BADGE_OUT.clear : 0) }] : styles.uprightInner, sunk]}>
      <View {...a11yHidden()}>
        {face ?? (
          <Svg width={size} height={size} viewBox={GLYPH_BOX} preserveAspectRatio="xMidYMid meet" fill="none" stroke={Menu.words} strokeWidth={GLYPH_STROKE} strokeLinecap="round" strokeLinejoin="round">
            {glyph ? GLYPHS[glyph] : null}
          </Svg>
        )}
        {badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {badge > BADGE_MAX ? `${BADGE_MAX}+` : String(badge)}
            </Text>
          </View>
        ) : null}
      </View>
      <Text
        {...a11yHidden()}
        numberOfLines={1}
        style={[styles.text, strong && styles.strong, { fontSize: beside ? Math.max(TEXT_MIN, TEXT * k) : UPRIGHT_TEXT }, strong && beside && { maxWidth: NAME_MAX * k }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
        {text}
      </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Everything on home that is not a way to play, in one quiet row along the bottom. */
export function HomeLinks({
  layout,
  username,
  asks,
  friendRequests,
  offReason,
  onProfile,
  onSignIn,
  onFriends,
  onRanking,
  onRules,
  onSettings,
  tall,
  onTall,
}: {
  layout: HomeLayout;
  /** Absent with nobody signed in. */
  username?: string;
  /** Whether to sign in is offered here: not before the server has said who is playing, nor where the button says it. */
  asks: boolean;
  friendRequests: number;
  /** Why what needs the server is off, when it is. */
  offReason?: string;
  onProfile: () => void;
  onSignIn: () => void;
  onFriends: () => void;
  onRanking: () => void;
  onRules: () => void;
  onSettings: () => void;
  /** Text is too large for one row: the links go over as many as they need, and say how tall that is. */
  tall: boolean;
  onTall: (height: number) => void;
}) {
  const { t, tn } = useTranslation();
  const { landscape, k, links } = layout;
  const signedIn = username !== undefined;
  const link = (props: LinkProps) => <HomeLink {...props} beside={landscape || tall} layout={layout} />;

  const profile = signedIn
    ? link({
        text: username,
        label: `${username}, ${t("profile.title")}`,
        testID: landscape ? "home-account-avatar" : "home-account-profile",
        face: <Avatar name={username} size={landscape ? "md" : "sm"} ring />,
        strong: true,
        onPress: onProfile,
      })
    : link({ text: t("home.customize"), testID: "home-account-profile", glyph: "customize", onPress: onProfile });
  const signIn = signedIn || !asks ? null : link({ text: t("auth.tabLogin"), glyph: "signIn", onPress: onSignIn });
  const friends = signedIn
    ? link({
        text: t("home.friendsLabel"),
        testID: "home-friends",
        label: friendRequests > 0 ? tn("home.friendsA11yLabel", friendRequests) : undefined,
        glyph: "friends",
        badge: friendRequests,
        offReason,
        onPress: onFriends,
      })
    : null;
  const ranking = signedIn ? link({ text: t("ladder.title"), testID: "home-ranking", glyph: "ranking", offReason, onPress: onRanking }) : null;
  const rules = link({ text: t("home.rulesLabel"), label: t("home.howToPlay"), testID: "home-rules", glyph: "rules", onPress: onRules });
  const settings = link({ text: t("home.settingsA11yLabel"), testID: "home-account-settings", glyph: "settings", onPress: onSettings });

  if (tall)
    return (
      <View testID="home-links-tall" onLayout={(e) => onTall(e.nativeEvent.layout.height)} style={[styles.wrapped, { left: links.x, top: links.y, width: links.w, columnGap: GAP * k }]}>
        {profile}
        {signIn}
        {friends}
        {ranking}
        {rules}
        {settings}
      </View>
    );
  const place = boxStyle(links);
  if (landscape) {
    const gap = { gap: GAP * k };
    return (
      <View style={[styles.row, place]}>
        <View style={[styles.group, gap]}>
          {profile}
          {signIn}
          {friends}
        </View>
        <View style={[styles.group, gap]}>
          {ranking}
          {rules}
          {settings}
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.row, place]}>
      <View style={styles.column}>{profile}</View>
      {signedIn ? (
        <>
          <View style={styles.column}>{friends}</View>
          <View style={styles.column}>{ranking}</View>
        </>
      ) : (
        <View style={styles.columns}>{signIn}</View>
      )}
      {links.w >= FIVE_FROM ? <View style={styles.column}>{rules}</View> : null}
      <View style={styles.column}>{settings}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: "absolute", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  wrapped: { position: "absolute", flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  group: { flexDirection: "row", alignItems: "center" },
  link: { justifyContent: "center", minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN },
  column: { flex: 1 },
  /** The room of the friends and the ranking, so nothing moves once the server says who is playing. */
  columns: { flex: 2 },
  uprightLink: { alignItems: "center", justifyContent: "center", minHeight: TOUCH_TARGET_MIN },
  linkInner: { flexDirection: "row", alignItems: "center" },
  uprightInner: { alignItems: "center", gap: Spacing.xs, maxWidth: "100%" },
  off: { opacity: Opacity.disabled },
  text: { fontFamily: Font.textStrong, color: Menu.words },
  strong: { fontFamily: Font.small },
  badge: {
    position: "absolute",
    top: -BADGE_OUT.up,
    right: -BADGE_OUT.right,
    minWidth: BADGE,
    minHeight: BADGE,
    borderRadius: Radius.full,
    backgroundColor: Menu.mark,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xs,
  },
  badgeText: { fontFamily: Font.small, fontSize: FontSize.xs, color: Colors.textPrimary },
});
