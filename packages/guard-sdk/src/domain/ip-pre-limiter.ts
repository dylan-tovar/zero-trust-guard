import { systemClock, type Clock } from '../ports/clock';

interface Entry {
  count: number;
  resetAt: number;
}

/**
 * Cheap in-memory fixed-window limiter per IP. It runs before any signature
 * check so a flood cannot burn CPU. Per process, so it is a first line of
 * defence, not the source of truth (Redis is).
 */
export class IpPreLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxEntries: number;

  constructor(
    private readonly config: { limit: number; windowSeconds: number; maxEntries?: number },
    private readonly clock: Clock = systemClock,
  ) {
    this.maxEntries = config.maxEntries ?? 10_000;
  }

  get size(): number {
    return this.entries.size;
  }

  allow(ip: string): boolean {
    const now = this.clock.now().getTime();
    const current = this.entries.get(ip);
    if (!current || current.resetAt <= now) {
      this.makeRoom(now);
      this.entries.set(ip, { count: 1, resetAt: now + this.config.windowSeconds * 1000 });
      return true;
    }
    current.count += 1;
    return current.count <= this.config.limit;
  }

  private makeRoom(now: number): void {
    if (this.entries.size < this.maxEntries) return;
    for (const [ip, e] of this.entries) if (e.resetAt <= now) this.entries.delete(ip);
    // Still full: evict the oldest insertions rather than grow without bound.
    for (const ip of this.entries.keys()) {
      if (this.entries.size < this.maxEntries) break;
      this.entries.delete(ip);
    }
  }
}
