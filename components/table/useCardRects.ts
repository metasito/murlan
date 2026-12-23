import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { makeMutable, startMapper, stopMapper, useSharedValue, type SharedValue } from "react-native-reanimated";
import type { HandPose } from "@/components/fanGeometry";
import type { OpponentSide } from "@/components/seatLayout";
import { E2E_FAST } from "@/lib/e2eConfig";
import { designRect, sameRect, scopeOf, type CardRect, type CardRects, type DrawnCard, type Felt, type Point, type TableMotion } from "./cardRects";
import type { GlossLight } from "./cardGloss";
import type { GlossTracks, LightReader } from "./glossTrackStore";

/**
 * The one registry, and the laid-out places every owner measures its cards from, in window points.
 * A publisher's `read` takes the places and never `rects`: a mapper re-runs on every shared value its
 * closure reaches, so one reaching the registry would re-run on every other card's write.
 */
export interface CardTable {
  rects: SharedValue<CardRects>;
  felt: Felt;
  motion: SharedValue<TableMotion>;
  pile: Point;
  /** The hand zone's centre. */
  hand: Point;
  /** The span a scrolled hand row shows through, in window points. */
  handWindow: { x: number; w: number };
  seats: Record<OpponentSide, Point>;
  /** Where each seat's hand reports the pose it is drawn in, for a throw to leave from. */
  poses?: HandPoses;
  glossLight: SharedValue<GlossLight>;
  /** The lamp's pose without its sway, which an opponent's back reads where there are no `tracks` (`glossLightFor`). */
  stillLight: SharedValue<GlossLight>;
  /** On web, the lamp's rest the felt's end B plays off the compositor, and the light a back in flight reads through a glide. */
  tracks?: GlossTracks;
  /** The lamp's level alone, which a card's shade reads (`LevelShade`). */
  shadeLevel: SharedValue<number>;
}

/** Each seat's hand as it stands now, read on JS; a seat drawing none has no entry. */
export type HandPoses = Map<OpponentSide, () => HandPose>;

/** One publisher's own cards, mirrored from the registry: a reader of these re-runs on its owner's writes alone. */
export type OwnedRects = SharedValue<CardRects> & { readonly __owned: true };

const CardTableContext = createContext<CardTable | null>(null);
export const CardTableProvider = CardTableContext.Provider;

export function useCardTable(): CardTable | null {
  return useContext(CardTableContext);
}

const NEVER_SUBSCRIBED = () => () => {};
const NEVER_LIVE = () => false;

/** The light a card at `rectKey` reads: an opponent's back glints at the lamp's pose, the rest follow its sway; with `tracks`, a back drawn live through a glide, a kick or a dim follows it too, as the mockup's, in the tracks' own steps. */
export function useGlossLight(table: CardTable, rectKey: string): LightReader {
  const live = useSyncExternalStore(table.tracks?.subscribe ?? NEVER_SUBSCRIBED, table.tracks?.live ?? NEVER_LIVE);
  if (scopeOf(rectKey) !== "fan") return table.glossLight;
  return live && table.tracks ? table.tracks.light : table.stillLight;
}

type Places = Pick<CardTable, "pile" | "hand" | "handWindow" | "seats" | "felt">;

export function useCardTableValue(places: Places, motion: SharedValue<TableMotion>, glossLight: SharedValue<GlossLight>, stillLight: SharedValue<GlossLight>, shadeLevel: SharedValue<number>, tracks?: GlossTracks, poses?: HandPoses): CardTable {
  const rects = useSharedValue<CardRects>({});
  const key = JSON.stringify(places);
  useEffect(() => {
    if (!E2E_FAST) return;
    const e2e = globalThis as { murlanCardRects?: () => CardRects; murlanCardFelt?: () => Felt; murlanCardPile?: () => Places["pile"] };
    const read = () => ({ ...rects.get() });
    const felt = () => (JSON.parse(key) as Places).felt;
    const pile = () => (JSON.parse(key) as Places).pile;
    e2e.murlanCardRects = read;
    e2e.murlanCardFelt = felt;
    e2e.murlanCardPile = pile;
    return () => {
      if (e2e.murlanCardRects === read) delete e2e.murlanCardRects;
      if (e2e.murlanCardFelt === felt) delete e2e.murlanCardFelt;
      if (e2e.murlanCardPile === pile) delete e2e.murlanCardPile;
    };
  }, [rects, key]);
  return useMemo(() => ({ ...(JSON.parse(key) as Places), poses, rects, motion, glossLight, stillLight, tracks, shadeLevel }), [key, poses, rects, motion, glossLight, stillLight, tracks, shadeLevel]);
}

function forget(rects: SharedValue<CardRects>, key: string, prefix: boolean) {
  rects.modify((r) => {
    "worklet";
    for (const k of Object.keys(r)) if (prefix ? k.startsWith(key) : k === key) delete r[k];
    return r;
  });
}

/**
 * Publishes one card from the UI thread whenever a shared value `read` reaches moves; null while it is
 * not drawn. A commit queues its writes in order — the last run's forget, then this run's rect, read on
 * the UI thread from values the commit has already set — so a card still drawn is never left out once
 * the UI thread has run them. On native nothing on JS sees them within the commit. `inputs` holds every
 * shared value `read` reaches, directly or inside a plain object or array: the publish re-runs on those
 * alone, so one left out freezes the card's rect on the table.
 */
export function useCardRect(
  table: CardTable | null,
  key: string,
  drawn: boolean,
  inputs: readonly unknown[],
  read: () => CardRect | null
): OwnedRects {
  const rects = table?.rects;
  const own = useSharedValue<CardRects>({}) as OwnedRects;
  useLayoutEffect(() => {
    if (!rects) return;
    if (!drawn) {
      own.value = {};
      return forget(rects, key, false);
    }
    const alive = makeMutable(true);
    const publish = () => {
      "worklet";
      // A new object on a change and `r` itself on none: with `forceUpdate` off, only a change notifies.
      rects.modify((r) => {
        "worklet";
        const rect = alive.value ? read() : null;
        if (!alive.value || sameRect(r[key], rect)) return r;
        own.value = rect ? { [key]: rect } : {};
        const next = { ...r };
        if (rect) next[key] = rect;
        else delete next[key];
        return next;
      }, false);
    };
    publish();
    const mapper = startMapper(publish, [...inputs]);
    return () => {
      alive.value = false;
      stopMapper(mapper);
      own.value = {};
      forget(rects, key, false);
    };
  }, [rects, own, key, drawn, inputs, read]);
  return own;
}

/**
 * Publishes a group's cards, all under `prefix`: replaced in the commit that draws them, moved with the table and with
 * `inputs`, which hold every shared value `read` reaches, as `useCardRect`'s do.
 */
export function useCardGroupRects(table: CardTable | null, prefix: string, inputs: readonly unknown[], read: () => readonly DrawnCard[]): OwnedRects {
  const rects = table?.rects;
  const felt = table?.felt;
  const motion = table?.motion;
  const own = useSharedValue<CardRects>({}) as OwnedRects;
  useLayoutEffect(() => {
    if (!rects || !felt || !motion) return;
    const alive = makeMutable(true);
    const publish = () => {
      "worklet";
      rects.modify((r) => {
        "worklet";
        if (!alive.value) return r;
        for (const k of Object.keys(r)) if (k.startsWith(prefix)) delete r[k];
        const mine: CardRects = {};
        read().forEach((c, i) => {
          mine[`${prefix}${i}`] = designRect(c, felt, motion.value);
        });
        own.value = mine;
        return Object.assign(r, mine);
      });
    };
    publish();
    const mapper = startMapper(publish, [motion, ...inputs]);
    return () => {
      alive.value = false;
      stopMapper(mapper);
      own.value = {};
      forget(rects, prefix, true);
    };
  }, [rects, own, felt, motion, prefix, inputs, read]);
  return own;
}
