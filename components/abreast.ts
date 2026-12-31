/** What a row that may wrap is left short of its room: a phone adds its widths up in single precision, and by the last digit over it sends the last one to a line of its own. */
export const HAIR = 0.01;

/** How wide each of `count` stands side by side in `room`, `gap` apart. */
export const widthAbreast = (room: number, count: number, gap: number) => (room - (count - 1) * gap) / count - HAIR;
