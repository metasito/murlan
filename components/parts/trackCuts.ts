// How a track is shared out among its options.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

/** The longest word decides how much more than an equal share an option gets: this much of the difference. */
const BY_WORDS = 0.62;

export const longestWord = (text: string) => Math.max(...text.split(" ").map((word) => word.length));

/** Where each option starts and ends along the track, in shares of it. */
export function cutsOf(options: readonly { label: string; detail?: string }[]): number[] {
  const wants = options.map(({ label, detail }) => Math.max(longestWord(label) * 1.3, (detail?.length ?? 0) * 0.72));
  const all = wants.reduce((sum, want) => sum + want, 0);
  let at = 0;
  return [0, ...wants.map((want) => (at += (1 - BY_WORDS) / options.length + (BY_WORDS * want) / all))];
}
