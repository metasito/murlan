import React, { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { CardForm } from "@/components/CardForm";
import { CardHeading, saidTall, Says, type Said } from "@/components/CardTold";
import { cardPlace, EMPTY_NEEDS, FOOT_NEEDS, FORM, FORM_NEEDS, formFits, type CardPlace } from "@/components/cardPlace";
import { OneCard } from "@/components/OneCard";
import { HEADER_TABS_H, usePage } from "@/components/pageFrame";
import type { Mood } from "@/components/parts/Eyes";
import { useTextRoom } from "@/components/textRoom";
import { A11yHeading } from "@/lib/a11y";
import { useKeyboardLeaves } from "@/lib/device/keyboard";
import { Hold, Spacing } from "@/lib/theme";

/** Narrower than this a leaf cuts a long word of what its figure says. */
const SAYS_ON_LEAF = 150;
/** Narrower than this it breaks what came of the form into a word or two a line beside its mark. */
const MARK_BESIDE = 200;

/** Where a page's one card lies: `rows` for one that is typed in, which moves over the keyboard; `headed` where the page keeps its title row, `tabbed` with a track of views in it; `foot` where a view of it has words under its key, and whether this is the one. */
export function useCardPlace({ rows = 0, abreast, headed = false, tabbed = false, foot }: { rows?: number; abreast?: number; headed?: boolean; tabbed?: boolean; foot?: "here" | "elsewhere" } = {}): CardPlace {
  const page = usePage();
  const text = useTextRoom();
  const left = useKeyboardLeaves();
  const under = tabbed && !page.lying ? HEADER_TABS_H : 0;
  return cardPlace({ ...page, top: page.top + under, h: page.h - under }, { needs: rows ? FORM_NEEDS : EMPTY_NEEDS, rows, abreast, headed, text, left: rows ? left : null, foot: foot && { h: FOOT_NEEDS, stands: foot === "here" } });
}

/** A name once it is no longer being typed: whose it is then turns up on the card. */
function useSettled(name: string): string {
  const [settled, setSettled] = useState(name);
  useEffect(() => {
    const soon = setTimeout(() => setSettled(name), Hold.glance);
    return () => clearTimeout(soon);
  }, [name]);
  return settled;
}

export type Asked = Omit<ComponentProps<typeof CardForm>, "place" | "head" | "headH" | "title" | "told">;

/** The card with something to fill in: who it is about on the one half, the fields and their key on the other. */
export function AskCard({ place, title, tabs, name = "", mood, said, form }: { place: CardPlace; title: string; /** The form's views, which leave the title no row: the figure says it, while it has nothing else to say. */ tabs?: ReactNode; name?: string; mood?: Mood; said?: Said | null; form: Asked }) {
  const settled = useSettled(name);
  const onLeaf = place.leaf !== null && place.leaf.w >= SAYS_ON_LEAF && !place.strip;
  const over = !onLeaf && !place.strip && said;
  const saidH = over ? saidTall(said.text, place.column.w) : 0;
  // On the lowest phones the title gives its place to what is said rather than push the key out of sight.
  const both = FORM.head + Spacing.sm + saidH;
  const instead = over && !tabs && !formFits(form.rows ?? 3, place.column.h, both);
  const titled = onLeaf && !!tabs && !said;
  const heading = tabs ? <>{!titled && <A11yHeading>{title}</A11yHeading>}{tabs}</> : <CardHeading>{title}</CardHeading>;
  return (
    <OneCard place={place} name={settled} mood={mood} says={onLeaf && said ? <Says {...said} narrow={place.leaf!.w < MARK_BESIDE} /> : titled ? <Says text={title} heading /> : undefined}>
      <CardForm
        {...form}
        place={place}
        headH={instead ? Math.max(FORM.head, saidH) : over ? both : undefined}
        head={over ? <View style={styles.headed}>{instead ? <A11yHeading>{title}</A11yHeading> : heading}<Says {...said} bare /></View> : heading}
        told={!!said?.of}
        title={said?.of ? <Says {...said} bare /> : <CardHeading small>{title}</CardHeading>}
      />
    </OneCard>
  );
}

const styles = StyleSheet.create({
  headed: { gap: Spacing.sm },
});
