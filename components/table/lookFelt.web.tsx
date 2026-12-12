// PROTOTYPE (claude/table-look-proto, never merged): the felt and the event light of the `?look=` variants.
// Every motion here is a Web Animation on opacity or transform, cancelled once it has run, so a table at
// rest runs none.
import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import type { SharedValue } from "react-native-reanimated";
import type { FeltStops } from "@/lib/cosmetics";
import { TABLE_LOOK } from "@/lib/tableLook";
import { FeltFallback } from "./feltFallback";
import type { Pool } from "./lampRig";
import { RAIL_BAND, ringRect } from "./rail";
import { useBombBeat } from "./useBombBeat";
import type { LandingSignal } from "./useFlightClock";
import type { Point } from "./cardRects";
import type { FlyDirection } from "../seatLayout";

const LIGHT = "255, 222, 160";
const TWILL_PX = 4;

function feltBox(sx: number, sy: number): CSSProperties {
  const r = ringRect(RAIL_BAND);
  return { position: "absolute", left: r.x * sx, top: r.y * sy, width: r.w * sx, height: r.h * sy, borderRadius: `${r.r * sx}px / ${r.r * sy}px`, overflow: "hidden", pointerEvents: "none" };
}

/** A 2/2 twill: ribs one thread wide climbing to the right, `lit` the raised threads alone. */
function twillTile(lit: boolean): string {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const n = Math.round(TWILL_PX * dpr);
  const cv = document.createElement("canvas");
  cv.width = cv.height = n;
  const c = cv.getContext("2d")!;
  const img = c.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x + y) / n;
      const rib = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 2);
      const thread = 0.5 + 0.5 * Math.cos((y / n) * Math.PI * 2 * 3);
      const v = rib * 0.8 + thread * 0.2;
      const i = (y * n + x) * 4;
      if (lit) {
        img.data.set([255, 255, 255, Math.round(Math.pow(v, 3) * 255)], i);
      } else {
        const g = v > 0.5 ? 255 : 0;
        img.data.set([g, g, g, Math.round(Math.abs(v - 0.5) * 2 * 200)], i);
      }
    }
  c.putImageData(img, 0, 0);
  return `url(${cv.toDataURL()})`;
}

function play(el: HTMLElement | null, keyframes: Keyframe[], options: KeyframeAnimationOptions): void {
  if (!el) return;
  const a = el.animate(keyframes, { fill: "forwards", ...options });
  a.onfinish = () => {
    try {
      a.commitStyles();
    } catch {
      // Detached: nothing to keep.
    }
    a.cancel();
  };
}

export function LookFelt({ stops, pool, sx, sy }: { stops: FeltStops; pool: Pool; sx: number; sy: number }) {
  const twill = useMemo(() => (TABLE_LOOK === "C" ? twillTile(false) : null), []);
  const box = feltBox(sx, sy);
  return (
    <>
      <FeltFallback stops={stops} pool={pool} sx={sx} sy={sy} />
      {twill && <div style={{ ...box, backgroundImage: twill, backgroundSize: `${TWILL_PX}px ${TWILL_PX}px`, mixBlendMode: "soft-light", opacity: 0.3 }} />}
      {TABLE_LOOK !== "A" && <div style={{ ...box, background: `radial-gradient(ellipse 70% 75% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.38) 100%)` }} />}
    </>
  );
}

export interface LookEventsProps {
  W: number;
  H: number;
  sx: number;
  sy: number;
  scale: number;
  anchors: Record<FlyDirection, Point> & { pile: Point };
  /** Whose turn the table shows, null when nobody's. */
  seat: FlyDirection | null;
  landing: SharedValue<LandingSignal>;
  /** The round's outcome once shown, and where its winner sits. */
  outcome: string | null;
  winner: Point | null;
}

const SEATS: FlyDirection[] = ["bottom", "left", "top", "right"];

export function LookEvents(p: LookEventsProps) {
  if (TABLE_LOOK === "B") return <EventLight {...p} />;
  if (TABLE_LOOK === "C") return <Sheen {...p} />;
  return null;
}

function EventLight({ W, H, sx, sy, scale, anchors, seat, landing, outcome, winner }: LookEventsProps) {
  const glows = useRef<Partial<Record<FlyDirection, HTMLDivElement | null>>>({});
  const bloom = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const sweep = useRef<HTMLDivElement>(null);
  const crown = useRef<HTMLDivElement>(null);
  const lit = useRef<FlyDirection | null>(null);
  const R = 190 * scale;
  // A seat sits on the rail: its glow is pulled in onto the cloth in front of it.
  const inward = (d: FlyDirection): Point => ({ x: anchors[d].x + (W / 2 - anchors[d].x) * 0.22, y: anchors[d].y + (H / 2 - anchors[d].y) * 0.22 });

  useEffect(() => {
    const was = lit.current;
    if (was === seat) return;
    lit.current = seat;
    if (was) play(glows.current[was] ?? null, [{ opacity: 0 }], { duration: 450, easing: "ease-out" });
    if (seat) play(glows.current[seat] ?? null, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0.42 }], { duration: 1400, easing: "ease-out" });
  }, [seat]);

  useBombBeat(landing, false, () => {
    "worklet";
    play(bloom.current, [{ opacity: 0, transform: "scale(0.3)" }, { opacity: 1, transform: "scale(1)", offset: 0.18 }, { opacity: 0, transform: "scale(1.9)" }], { duration: 1100, easing: "cubic-bezier(.2,.7,.3,1)" });
    play(wash.current, [{ opacity: 0 }, { opacity: 0.55, offset: 0.12 }, { opacity: 0 }], { duration: 900, easing: "ease-out" });
  });

  useEffect(() => {
    if (!outcome) return;
    play(sweep.current, [{ opacity: 0, transform: `translateX(${-W * 0.9}px) rotate(18deg)` }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.7 }, { opacity: 0, transform: `translateX(${W * 0.9}px) rotate(18deg)` }], { duration: 1600, easing: "cubic-bezier(.45,0,.25,1)" });
    play(crown.current, [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1, offset: 0.7 }, { opacity: 0.5 }], { duration: 2600, easing: "ease-out" });
  }, [outcome, W]);

  const glow = (a: number): CSSProperties => ({ position: "absolute", width: R * 2, height: R * 2, marginLeft: -R, marginTop: -R, borderRadius: "50%", background: `radial-gradient(circle, rgba(${LIGHT},${a}) 0%, rgba(${LIGHT},${a * 0.45}) 35%, rgba(${LIGHT},0) 70%)`, mixBlendMode: "screen", opacity: 0, pointerEvents: "none" });
  const pile = anchors.pile;
  const box = feltBox(sx, sy);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, pointerEvents: "none" }} data-testid="look-events">
      {SEATS.map((d) => (
        <div key={d} ref={(el) => void (glows.current[d] = el)} style={{ ...glow(0.5), left: inward(d).x, top: inward(d).y }} />
      ))}
      <div ref={wash} style={{ ...box, background: `radial-gradient(ellipse 60% 60% at ${((pile.x / sx - ringRect(RAIL_BAND).x) / ringRect(RAIL_BAND).w) * 100}% 50%, rgba(255,236,200,0.5), rgba(255,236,200,0) 70%)`, mixBlendMode: "screen", opacity: 0 }} />
      <div ref={bloom} style={{ ...glow(0.9), width: R * 3, height: R * 3, marginLeft: -R * 1.5, marginTop: -R * 1.5, left: pile.x, top: pile.y }} />
      <div style={box}>
        <div ref={sweep} style={{ position: "absolute", left: "27%", top: "-50%", width: "46%", height: "200%", background: `linear-gradient(90deg, rgba(${LIGHT},0), rgba(${LIGHT},0.1) 25%, rgba(255,245,225,0.24) 50%, rgba(${LIGHT},0.1) 75%, rgba(${LIGHT},0))`, mixBlendMode: "screen", opacity: 0 }} />
      </div>
      {winner && <div ref={crown} style={{ ...glow(0.5), left: winner.x, top: winner.y }} />}
    </div>
  );
}

function Sheen({ W, H, sx, sy, anchors, seat, landing, outcome }: LookEventsProps) {
  const band = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const mask = useMemo(() => twillTile(true), []);
  const box = feltBox(sx, sy);
  const width = box.width as number;

  const glide = (to: number, duration: number) => {
    const from = at.current;
    at.current = to;
    play(band.current, [{ transform: `translateX(${from}px) rotate(-24deg)` }, { transform: `translateX(${to}px) rotate(-24deg)` }], { duration, easing: "cubic-bezier(.3,.1,.2,1)" });
  };
  const toward = (d: FlyDirection | null) => {
    if (!d) return 0;
    const x = anchors[d].x - (box.left as number) - width / 2;
    return Math.max(-width * 0.35, Math.min(width * 0.35, x * 0.6));
  };

  useEffect(() => {
    glide(toward(seat), 1300);
    // `toward` reads the anchors of this render; the sheen moves on a new seat only.
  }, [seat]); // eslint-disable-line react-hooks/exhaustive-deps

  useBombBeat(landing, false, () => {
    "worklet";
    const rest = at.current;
    play(band.current, [{ transform: `translateX(${rest}px) rotate(-24deg)`, opacity: 1 }, { transform: `translateX(${width * 0.6}px) rotate(-24deg)`, offset: 0.4 }, { transform: `translateX(${rest}px) rotate(-24deg)`, opacity: 1 }], { duration: 1200, easing: "cubic-bezier(.2,.8,.3,1)" });
  });

  useEffect(() => {
    if (!outcome) return;
    const rest = at.current;
    play(band.current, [{ transform: `translateX(${-width * 0.7}px) rotate(-24deg)` }, { transform: `translateX(${width * 0.7}px) rotate(-24deg)`, offset: 0.75 }, { transform: `translateX(${rest}px) rotate(-24deg)` }], { duration: 2200, easing: "cubic-bezier(.45,0,.25,1)" });
  }, [outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  const maskStyle = { WebkitMaskImage: mask, maskImage: mask, WebkitMaskSize: `${TWILL_PX}px ${TWILL_PX}px`, maskSize: `${TWILL_PX}px ${TWILL_PX}px` } as CSSProperties;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, pointerEvents: "none" }} data-testid="look-events">
      <div style={{ ...box, ...maskStyle, mixBlendMode: "screen" }}>
        <div ref={band} style={{ position: "absolute", left: "25%", top: "-60%", width: "50%", height: "220%", background: `linear-gradient(90deg, rgba(${LIGHT},0), rgba(${LIGHT},0.35) 35%, rgba(255,246,228,0.85) 50%, rgba(${LIGHT},0.35) 65%, rgba(${LIGHT},0))`, transform: "rotate(-24deg)" }} />
      </div>
      <div style={{ ...box, mixBlendMode: "screen" }}>
        <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse 55% 45% at 50% 42%, rgba(${LIGHT},0.05), rgba(${LIGHT},0) 70%)` }} />
      </div>
    </div>
  );
}
