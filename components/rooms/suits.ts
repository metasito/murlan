/** The globe's suits, each by itself: what lies in a place nobody has taken yet. */
const SUITS = [
  () => require("../../assets/images/room/suit_spade.webp") as number,
  () => require("../../assets/images/room/suit_heart.webp") as number,
  () => require("../../assets/images/room/suit_club.webp") as number,
  () => require("../../assets/images/room/suit_diamond.webp") as number,
];

export const suitOf = (seat: number): number => SUITS[seat % SUITS.length]();
export const suitPictures = (): number[] => SUITS.map((picture) => picture());
