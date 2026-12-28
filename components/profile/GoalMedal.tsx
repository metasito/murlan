import React, { useId } from "react";
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from "react-native-svg";
import { SIGN_BOX, signOf } from "@/components/profile/goalSigns";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Enamel, PodiumMetal } from "@/lib/theme";

const BOX = 64;
const MID = BOX / 2;
/** Its edge in lobes, which no place's disc has: how many, how far in they meet, and how round each is. */
const LOBES = { n: 10, meet: 26.4, round: 9.3 };
/** The face within its bezel, the ring cut round the sign, and the sign itself, in shares of the box. */
const FACE = 0.85;
const RING = 19.6;
const SIGN = 27;
/** How deep the medal's side shows, and a cut's lit lower edge. */
const DEEP = 2.4;
const CUT = 0.9;
const CHOSEN = 3.2;

const at = (i: number) => {
  const a = (i / LOBES.n) * 2 * Math.PI - Math.PI / 2;
  return `${(MID + LOBES.meet * Math.cos(a)).toFixed(2)} ${(MID + LOBES.meet * Math.sin(a)).toFixed(2)}`;
};
const OUTLINE = `M${at(0)}${Array.from({ length: LOBES.n }, (_, i) => `A${LOBES.round} ${LOBES.round} 0 0 1 ${at(i + 1)}`).join("")}Z`;
const INNER = `matrix(${FACE} 0 0 ${FACE} ${MID * (1 - FACE)} ${MID * (1 - FACE)})`;
const signAt = (dy: number) => `matrix(${SIGN / SIGN_BOX} 0 0 ${SIGN / SIGN_BOX} ${MID - SIGN / 2} ${MID - SIGN / 2 + dy})`;

/** A goal's medal, its own sign cut into it: struck in gold once won, and until then the hollow it will lie in. */
export function GoalMedal({ id, won, size, chosen = false }: { id: string; won: boolean; size: number; chosen?: boolean }) {
  const own = useId().replace(/\W/g, "");
  const { light, mid, deep, edge, ink } = PodiumMetal.gold;
  const cut = won ? ink : Colors.textMuted;
  const ground = won ? mid : Enamel.track.foot;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${BOX} ${BOX}`} preserveAspectRatio="xMidYMid meet" {...a11yHidden()}>
      <Defs>
        <LinearGradient id={`${own}rim`} x1="0.15" y1="0" x2="0.85" y2="1">
          <Stop offset="0" stopColor={won ? light : Enamel.track.lit} />
          <Stop offset="1" stopColor={won ? edge : Enamel.track.foot} />
        </LinearGradient>
        <LinearGradient id={`${own}face`} x1="0.15" y1="0" x2="0.85" y2="1">
          <Stop offset="0" stopColor={mid} />
          <Stop offset="0.3" stopColor={light} />
          <Stop offset="0.62" stopColor={mid} />
          <Stop offset="1" stopColor={deep} />
        </LinearGradient>
      </Defs>
      <Path d={OUTLINE} fill={won ? edge : Enamel.track.under} transform={`translate(0 ${won ? DEEP / 2 : CUT})`} />
      <Path d={OUTLINE} fill={`url(#${own}rim)`} transform={won ? `translate(0 ${-DEEP / 2})` : undefined} />
      <G transform={won ? `translate(0 ${-DEEP / 2})` : undefined}>
        {won && <Path d={OUTLINE} fill={`url(#${own}face)`} transform={INNER} />}
        {won && <Circle cx={MID} cy={MID} r={RING} fill="none" stroke={edge} strokeWidth={0.9} opacity={0.5} />}
        {won && <G transform={signAt(CUT)} fill={light}>{signOf(id, light, mid)}</G>}
        <G transform={signAt(0)} fill={cut}>{signOf(id, cut, ground)}</G>
        {chosen && <Path d={OUTLINE} fill="none" stroke={Enamel.ivory.lit} strokeWidth={CHOSEN} />}
      </G>
    </Svg>
  );
}
