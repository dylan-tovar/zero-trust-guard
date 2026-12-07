/**
 * A bounded in-memory queue split into shards. Items with the same key always
 * land in the same shard and run one at a time, in arrival order, so one
 * session's events are never scored out of order; different shards run in parallel.
 *
 * It is deliberately not durable: the SDK's emitter is best effort and counts
 * what it loses (TEL-01), so the engine sheds load instead of buffering without limit.
 */
export class ShardedQueue<T> {
  private readonly shards: T[][];
  private readonly running: Promise<void>[];
  private accepting = true;

  constructor(
    private readonly options: {
      readonly shards: number;
      /** Total capacity, divided evenly among the shards. */
      readonly capacity: number;
      readonly keyOf: (item: T) => string;
      readonly handle: (item: T) => Promise<void>;
      /** Called when `handle` throws; the item is not retried. */
      readonly onError: (item: T, error: unknown) => void;
    },
  ) {
    this.shards = Array.from({ length: options.shards }, () => []);
    this.running = Array.from({ length: options.shards }, () => Promise.resolve());
  }

  private get perShard(): number {
    return Math.max(1, Math.ceil(this.options.capacity / this.options.shards));
  }

  private shardOf(item: T): number {
    // FNV-1a: cheap, stable and well spread for short ids.
    let hash = 0x811c9dc5;
    for (const ch of this.options.keyOf(item)) hash = Math.imul(hash ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
    return hash % this.options.shards;
  }

  /** Takes every item or none, so a caller can answer "overloaded" without a half-accepted batch. */
  offer(items: readonly T[]): boolean {
    if (!this.accepting) return false;
    const placed = items.map((item) => this.shardOf(item));
    const extra = Array.from({ length: this.options.shards }, () => 0);
    for (const s of placed) extra[s]! += 1;
    for (let s = 0; s < this.options.shards; s += 1) {
      if (this.shards[s]!.length + extra[s]! > this.perShard) return false;
    }
    items.forEach((item, i) => this.shards[placed[i]!]!.push(item));
    for (let s = 0; s < this.options.shards; s += 1) if (extra[s]! > 0) this.kick(s);
    return true;
  }

  get size(): number {
    return this.shards.reduce((sum, shard) => sum + shard.length, 0);
  }

  private kick(s: number): void {
    this.running[s] = this.running[s]!.then(() => this.drain(s));
  }

  private async drain(s: number): Promise<void> {
    const shard = this.shards[s]!;
    while (shard.length > 0) {
      const item = shard[0]!;
      try {
        await this.options.handle(item);
      } catch (error) {
        try {
          this.options.onError(item, error);
        } catch {
          // A failing error handler must not stall the shard.
        }
      }
      shard.shift();
    }
  }

  /** Stops accepting and waits for what is queued, up to `timeoutMs`. Returns how many items were left behind. */
  async close(timeoutMs: number): Promise<number> {
    this.accepting = false;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([Promise.all(this.running), timeout]);
    clearTimeout(timer);
    return this.size;
  }
}
