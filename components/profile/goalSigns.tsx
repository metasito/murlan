import type { ReactNode } from "react";
import { Circle, G, Path, Rect } from "react-native-svg";
import { suitMarksPath } from "@/components/cardFaceModel";

/** The side of the square every sign is drawn in. */
export const SIGN_BOX = 24;
const LINE = { width: 2.2, cap: "round", join: "round" } as const;

const HAT = "M5.6 16.6C5.2 12.6 4.6 10.2 2.6 9 6 7.2 8.6 8.6 9.6 11 9.9 8 10.8 5.6 12 4.2 13.2 5.6 14.1 8 14.4 11 15.4 8.6 18 7.2 21.4 9 19.4 10.2 18.8 12.6 18.4 16.6Z";
const Hat = () => (
  <>
    <Path d={HAT} />
    <Rect x={5} y={17.8} width={14} height={2.8} rx={1.2} />
    <Circle cx={2.7} cy={9.2} r={1.6} />
    <Circle cx={12} cy={3.6} r={1.6} />
    <Circle cx={21.3} cy={9.2} r={1.6} />
  </>
);

/** Struck through: the stroke, and beside it the ground it leaves clear. */
const Struck = ({ ink, ground }: { ink: string; ground: string }) => (
  <>
    <Path d="M3.4 21.6L20.6 2.6" stroke={ground} strokeWidth={5.6} strokeLinecap={LINE.cap} />
    <Path d="M3.4 21.6L20.6 2.6" stroke={ink} strokeWidth={LINE.width} strokeLinecap={LINE.cap} />
  </>
);

/** What each medal has cut into it, by the goal it is for (lib/achievements.ts): `ink` is the cut, `ground` the medal's own face. */
const SIGNS: Record<string, (ink: string, ground: string) => ReactNode> = {
  // A flag planted.
  first_win: (ink) => (
    <>
      <Path d="M6 3v18.4" stroke={ink} strokeWidth={LINE.width} strokeLinecap={LINE.cap} />
      <Path d="M7.4 4c3.6-1.7 6 1.7 12.2.2l-2.6 4.7 2.6 4.6c-6.2 1.5-8.6-1.9-12.2-.2z" />
    </>
  ),
  // The second of the three steps, taken.
  runner_up: (ink) => (
    <>
      <Circle cx={5.2} cy={6.6} r={2.5} />
      <Path d="M2 11.4h6.4V21H2z" />
      <Path d="M9.7 7.2h4.6v12.7H9.7zM16.7 15h4.2v4.9h-4.2z" fill="none" stroke={ink} strokeWidth={1.8} strokeLinejoin={LINE.join} />
    </>
  ),
  bombardier: (ink) => (
    <>
      <Circle cx={10} cy={14.6} r={7.4} />
      <Path d="M13.2 6.4l4.4 4.4 1.6-1.6-4.4-4.4z" />
      <Path d="M17.4 6.8c1-2 2.4-2.6 4-2.2" fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap={LINE.cap} />
    </>
  ),
  purist: (ink, ground) => (
    <>
      <Hat />
      <Struck ink={ink} ground={ground} />
    </>
  ),
  // A card up a sleeve.
  wild_card: (ink) => (
    <>
      <Rect x={5} y={2.4} width={14} height={19.2} rx={2.6} fill="none" stroke={ink} strokeWidth={2} />
      <Path d={suitMarksPath("spades", [{ x: 12, y: 12, size: 9.4, flipped: false }])} />
    </>
  ),
  // As light as that.
  minimalist: (ink, ground) => (
    <>
      <Path d="M20.6 2.8C11.2 3 5.4 8.4 5.6 16.8 14.4 17.4 20.6 11.8 20.6 2.8Z" />
      <Path d="M3 21.4L14.6 8.8" stroke={ground} strokeWidth={3.4} strokeLinecap={LINE.cap} />
      <Path d="M3 21.4L14.6 8.8" stroke={ink} strokeWidth={1.6} strokeLinecap={LINE.cap} />
    </>
  ),
  duelist: (ink, ground) => {
    const sword = (
      <>
        <Path d="M3.4 3.4l3.4.6 10 10-2.8 2.8-10-10z" />
        <Path d="M12.4 18.4l6-6M16.6 16.6l3.6 3.6" stroke={ink} strokeWidth={2.4} strokeLinecap={LINE.cap} />
      </>
    );
    return (
      <>
        <G transform="matrix(-1 0 0 1 24 0)">{sword}</G>
        <Path d="M4.6 4.6l11 11" stroke={ground} strokeWidth={6.4} />
        {sword}
      </>
    );
  },
  // Every chair at the table taken.
  full_table: (ink) => (
    <>
      <Circle cx={12} cy={12} r={5} fill="none" stroke={ink} strokeWidth={2.4} />
      {[[12, 2.9], [21.1, 12], [12, 21.1], [2.9, 12]].map(([x, y]) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={2.5} />)}
    </>
  ),
  match_champion: (ink) => (
    <>
      <Path d="M6.6 2.8h10.8v6.6a5.4 5.4 0 0 1-10.8 0zM10.7 14h2.6v4h-2.6zM7.4 18h9.2v3.2H7.4z" />
      <Path d="M6.4 5H3.2c0 3.6 1.2 5.4 3.8 5.8M17.6 5h3.2c0 3.6-1.2 5.4-3.8 5.8" fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap={LINE.cap} strokeLinejoin={LINE.join} />
    </>
  ),
  iron_will: (_, ground) => (
    <>
      <Path d="M12 1.8l8.6 3v6.4c0 5.4-3.6 9.2-8.6 11.2-5-2-8.6-5.8-8.6-11.2V4.8z" />
      <Path d="M8 11.8l3 3 5.2-5.8" fill="none" stroke={ground} strokeWidth={2.4} strokeLinecap={LINE.cap} strokeLinejoin={LINE.join} />
    </>
  ),
};

const SPADE = suitMarksPath("spades", [{ x: 12, y: 12, size: 17, flipped: false }]);

/** The server may know a goal this build does not yet: its medal has the game's own suit, and is never blank. */
export const signOf = (id: string, ink: string, ground: string): ReactNode => (Object.hasOwn(SIGNS, id) ? SIGNS[id](ink, ground) : <Path d={SPADE} />);
