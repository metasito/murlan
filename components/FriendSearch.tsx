import React, { useRef, type ComponentProps } from "react";
import { StyleSheet, Text, View, type TextInputInstance } from "react-native";
import { TextInput } from "@/components/parts/TextInput";
import { Pressable } from "@/components/parts/Pressable";
import Svg, { Path } from "react-native-svg";
import { AskCard } from "@/components/AskCard";
import type { CardPlace } from "@/components/cardPlace";
import { FieldInput, FormField } from "@/components/FormField";
import { FigurePlace, FrameKey } from "@/components/FriendFigure";
import { IconButton } from "@/components/IconButton";
import { SunkPlace } from "@/components/rooms/SunkPlace";
import { a11yHidden, a11yTabStop, useA11yHint } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Enamel, FontSize, Menu, Type } from "@/lib/theme";
import { USERNAME_MAX } from "@/shared/username";

/** Its side in the place's width, and its stroke in the drawing's own points. */
const PLUS = { long: 0.42, thick: 5 };
/** Narrower than this a key has no room for whom it adds. */
const KEY_SAYS_WHOM = 102;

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

/** Looking for somebody by name, on the page's one card: whoever is found turns up on it in the player's own place. */
export function FriendCard({ place, self, focus, first, query, onQuery, field, refused, busy, onSearch, found }: {
  place: CardPlace;
  /** Whose page it is. */
  self?: string;
  /** It was asked for, so the field is the next thing to touch. */
  focus: boolean;
  /** There is no friend at all yet, and it says what one is for. */
  first: boolean;
  query: string;
  onQuery: (query: string) => void;
  field: ComponentProps<typeof TextInput>;
  refused?: string;
  busy: boolean;
  onSearch: () => void;
  found: { username: string; adding: boolean; onAdd: () => void; onMore: () => void } | null;
}) {
  const { t } = useTranslation();
  const hint = useA11yHint(t("friends.searchA11yHint"));
  const ref = useRef<TextInputInstance>(null);
  const input = (
    <FormField label={t("friends.searchByUsername")} icon="person-outline" error={refused} refused={refused}>
      <FieldInput
        ref={ref}
        value={query}
        onChangeText={onQuery}
        placeholder={t("friends.usernamePlaceholder")}
        autoFocus={focus}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={USERNAME_MAX}
        returnKeyType="search"
        accessibilityLabel={t("friends.searchByUsername")}
        {...hint.props}
        {...field}
      />
      {hint.node}
    </FormField>
  );
  return (
    <AskCard
      place={place}
      title={found && place.strip ? found.username : t("friends.sectionAddFriend")}
      name={found?.username ?? self}
      said={found ? { text: found.username } : null}
      form={{
        rows: 2,
        fields: [{ name: "username", ref, node: input, error: refused }],
        submit: found
          ? { label: t("friends.add"), a11yLabel: t("friends.sendRequestA11yLabel", { username: found.username }), onPress: found.onAdd, loading: found.adding }
          : { label: t("friends.searchButtonA11yLabel"), onPress: query.trim() ? onSearch : () => ref.current?.focus(), loading: busy },
        link: found ? (
          <IconButton name="ellipsis-horizontal-outline" testID="player-menu" label={t("playerMenu.openA11yLabel", { username: found.username })} onPress={found.onMore} />
        ) : first && (
          <View style={styles.told}>
            <Text style={styles.line}>{t("friends.emptyFriendsTitle")}</Text>
            <Text style={styles.small}>{t("friends.emptyFriendsBody")}</Text>
          </View>
        ),
      }}
    />
  );
}

const styles = StyleSheet.create({
  told: { alignSelf: "stretch" },
  line: { ...Type.body, fontSize: FontSize.md, color: Menu.line },
  small: { ...Type.body, color: Menu.line },
});
