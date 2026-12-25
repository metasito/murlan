// How a track is shared out among its options.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

/** The longest word decides how much more than an equal share an option gets: this much of the difference. */
const BY_WORDS = 0.62;

export const longestWord = (text: string) => Math.max(...text.split(" ").map((word) => word.length));

const runningShares = (widths: readonly number[]): number[] => {
  const all = widths.reduce((sum, w) => sum + w, 0);
  let at = 0;
  return [0, ...widths.map((w) => (at += w / all))];
};

/** The same where every label stands on one line, each with `ends` of its own free: as wide as its letters ask, and how large one of them can be. */
export function lineCutsOf(options: readonly { label: string }[], width: number, ends: number): { cuts: number[]; letter: number } {
  const letters = options.reduce((sum, { label }) => sum + label.length, 0);
  const letter = (width - options.length * ends) / letters;
  return { cuts: runningShares(options.map(({ label }) => ends + label.length * letter)), letter };
}

/** Where each option starts and ends along the track, in shares of it. */
export function cutsOf(options: readonly { label: string; detail?: string }[]): number[] {
  const wants = options.map(({ label, detail }) => Math.max(longestWord(label) * 1.3, (detail?.length ?? 0) * 0.72));
  const all = wants.reduce((sum, want) => sum + want, 0);
  return runningShares(wants.map((want) => (1 - BY_WORDS) / options.length + (BY_WORDS * want) / all));
}
