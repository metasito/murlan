const endsAt = new Map<string, number>();

/**
 * When each player's turn window ends, as the table's own countdown runs it, by the name an AFK
 * notice carries: the server publishes the auto-pass's state, which moves the window on to the next
 * seat, before the notice.
 */
export const turnLag = {
  window(name: string, ends: number | null): void {
    if (ends === null) endsAt.delete(name);
    else endsAt.set(name, ends);
  },
  autoPassed(name: string, at: number): number | null {
    const ends = endsAt.get(name);
    return ends === undefined ? null : ends - at;
  },
};
