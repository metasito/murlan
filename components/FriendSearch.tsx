import React, { type ComponentProps, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { FormField, fieldStyles } from "@/components/FormField";
import { FigurePlace, FrameKey } from "@/components/FriendFigure";
import { IconButton } from "@/components/IconButton";
import { usePage } from "@/components/pageFrame";
import { FreePlace, SunkPlace } from "@/components/rooms/SunkPlace";
import { a11yHidden, a11yTabStop, useA11yHint } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Enamel, Font, FontSize, Menu, Spacing, Type } from "@/lib/theme";

/** Its side in the place's width, and its stroke in the drawing's own points. */
const PLUS = { long: 0.42, thick: 5 };
/** Narrower than this a key has no room for whom it adds. */
const KEY_SAYS_WHOM = 102;
const WORDS_MOST = 480;
/** Two lines, kept where there are none so that the field stays under the finger. */
const SAID_H = 48;

/** The first place in the row: nobody is in it yet, and all of it asks for a friend. */
export function AddPlace({ w, onPress }: { w: number; onPress: () => void }) {
  const { t } = useTranslation();
  const label = t("friends.sectionAddFriend");
  return (
    <FigurePlace w={w} stands={<FrameKey label={label} words={w < KEY_SAYS_WHOM ? t("friends.add") : label} onPress={onPress} />}>
      <Pressable onPress={onPress} accessibilityLabel={label} {...a11yHidden()} {...a11yTabStop(false)}>
        <SunkPlace w={w}>
          <Svg width={w * PLUS.long} height={w * PLUS.long} viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet">
            <Path d="M12 3v18M3 12h18" stroke={Enamel.ivory.foot} strokeWidth={PLUS.thick} strokeLinecap="round" />
          </Svg>
        </SunkPlace>
      </Pressable>
    </FigurePlace>
  );
}

/** Looking for somebody by name: the field, and beside it (upright under it) the place whoever is found comes to stand in. */
export function FriendSearch({
  w,
  query,
  onQuery,
  field,
  refused,
  nobody,
  busy,
  focus,
  onSearch,
  onClose,
  found,
}: {
  w: number;
  query: string;
  onQuery: (query: string) => void;
  /** The field's own way to be sent. */
  field: ComponentProps<typeof TextInput>;
  refused?: string;
  /** There is no friend yet at all. */
  nobody: boolean;
  busy: boolean;
  focus: boolean;
  onSearch: () => void;
  /** Absent where there is nothing to go back to. */
  onClose?: () => void;
  found: ReactNode;
}) {
  const { t } = useTranslation();
  const { lying } = usePage();
  const hint = useA11yHint(t("friends.searchA11yHint"));
  return (
    <View style={[styles.search, lying && styles.beside]}>
      <View style={[styles.words, lying && styles.shares]}>
        <Text accessibilityRole="header" style={styles.title}>{t("friends.sectionAddFriend")}</Text>
        <View style={styles.row}>
          <View style={styles.field}>
            <FormField icon="person-outline" refused={refused}>
              <TextInput
                style={fieldStyles.input}
                value={query}
                onChangeText={onQuery}
                placeholder={t("friends.usernamePlaceholder")}
                placeholderTextColor={Colors.textMuted}
                autoFocus={focus}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={30}
                returnKeyType="search"
                accessibilityLabel={t("friends.searchByUsername")}
                {...hint.props}
                {...field}
              />
            </FormField>
            {hint.node}
          </View>
          <IconButton name="search" label={t("friends.searchButtonA11yLabel")} onPress={onSearch} disabled={busy || !query.trim()} gold={!!query.trim() && !found} />
          {onClose && <IconButton name="close-outline" label={t("common.close")} onPress={onClose} />}
        </View>
        <View style={styles.said}>
          {refused ? (
            <Text style={styles.line} {...a11yHidden()}>{refused}</Text>
          ) : nobody ? (
            <>
              <Text style={styles.line}>{t("friends.emptyFriendsTitle")}</Text>
              <Text style={styles.small}>{t("friends.emptyFriendsBody")}</Text>
            </>
          ) : null}
        </View>
      </View>
      {found || (
        <FigurePlace w={w}>
          <FreePlace w={w} seat={0} />
        </FigurePlace>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  search: { alignSelf: "center", alignItems: "center", width: "100%", maxWidth: WORDS_MOST, gap: Spacing.md },
  beside: { flexDirection: "row", maxWidth: undefined, justifyContent: "center", gap: Spacing.xl },
  words: { alignSelf: "stretch", justifyContent: "center", gap: Spacing.sm },
  shares: { flexShrink: 1, flexBasis: WORDS_MOST },
  title: { fontFamily: Font.display, fontSize: FontSize.xl, color: Menu.words },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  field: { flex: 1 },
  said: { minHeight: SAID_H },
  line: { ...Type.body, fontSize: FontSize.md, color: Menu.line },
  small: { ...Type.body, color: Menu.line },
});
