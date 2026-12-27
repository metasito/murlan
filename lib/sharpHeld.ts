// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

interface Held<V> {
  value: V;
  bytes: number;
}

/**
 * The decoded pictures a browser is asked to keep, under a byte cap: past it
 * the least recently used go first, and one being drawn never goes — letting
 * that one go is the soft copy standing again on a table already open. The
 * cap is asked for each time, since the screen it is sized by can change.
 */
export class HeldPictures<K, V> {
  private readonly capBytes: () => number;
  private readonly held = new Map<K, Held<V>>();
  // Apart from the held entries: a picture can be drawn before it is ever
  // brought (the whole copy standing until the sharp one comes), and being
  // brought then must not make it evictable from under the table.
  private readonly drawn = new Map<K, number>();
  private heldBytes = 0;

  constructor(capBytes: () => number) {
    this.capBytes = capBytes;
  }

  get size(): number {
    return this.held.size;
  }

  get bytes(): number {
    return this.heldBytes;
  }

  has(key: K): boolean {
    return this.held.has(key);
  }

  /** Keeps a picture of `bytes` decoded. One already held is counted once and is most recently used again. */
  hold(key: K, value: V, bytes: number): void {
    const already = this.held.get(key);
    if (already) {
      this.touch(key);
      return;
    }
    this.held.set(key, { value, bytes });
    this.heldBytes += bytes;
    // Not itself: it has come because something is about to draw it, and the
    // drawing has not registered yet. A copy larger than the cap would
    // otherwise be let go by its own arrival and never be drawn sharp.
    this.trim(key);
  }

  /** A picture is wanted again, so it is the last of its kind to go. */
  touch(key: K): void {
    const held = this.held.get(key);
    if (!held) return;
    this.held.delete(key);
    this.held.set(key, held);
  }

  /**
   * A picture is being drawn, and stays however far past the cap the rest go.
   * The returned release is called once it no longer is; the cap is then
   * applied again, so leaving a table bounds what it leaves behind.
   */
  draw(key: K): () => void {
    this.drawn.set(key, (this.drawn.get(key) ?? 0) + 1);
    this.touch(key);
    let drawn = true;
    return () => {
      if (!drawn) return;
      drawn = false;
      const left = (this.drawn.get(key) ?? 1) - 1;
      if (left > 0) this.drawn.set(key, left);
      else this.drawn.delete(key);
      this.trim();
    };
  }

  /** Lets a picture go now — the whole copy once the sharp one stands in its place — unless something still draws it. */
  release(key: K): void {
    if (!this.drawn.has(key)) this.evict(key);
  }

  private evict(key: K): void {
    const held = this.held.get(key);
    if (!held) return;
    this.held.delete(key);
    this.heldBytes -= held.bytes;
  }

  private trim(keep?: K): void {
    const cap = this.capBytes();
    for (const key of this.held.keys()) {
      if (this.heldBytes <= cap) return;
      if (key !== keep && !this.drawn.has(key)) this.evict(key);
    }
  }
}
