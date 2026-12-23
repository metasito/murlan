/** Every reaction there is, in the picker's order: the picker draws these and the server refuses any other. */
export const REACTIONS = ["😂", "🔥", "😤", "👏", "😱", "🤡", "💣", "👑"] as const;

export type Reaction = (typeof REACTIONS)[number];

/** Every phrase there is, on the same terms. It travels as its key and each reader's client words it (`reactionLayer.phrase.*`). */
export const PHRASES = ["hello", "goodLuck", "wellPlayed", "thanks", "letsPlay", "oneMoment", "goodGame", "oneMore"] as const;

export type Phrase = (typeof PHRASES)[number];

/** False for a phrase only a newer server knows. */
export const isPhrase = (key: string): key is Phrase => (PHRASES as readonly string[]).includes(key);
