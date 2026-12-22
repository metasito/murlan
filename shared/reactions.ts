/** Every reaction there is, in the picker's order: the picker draws these and the server refuses any other. */
export const REACTIONS = ["😂", "🔥", "😤", "👏", "😱", "🤡", "💣", "👑"] as const;

export type Reaction = (typeof REACTIONS)[number];
