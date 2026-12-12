import type { RuleSignals } from '../../src/domain/rules.js';
import type { SignalName } from '../../src/domain/policy.js';

/** In-memory signals with a clock the test controls, so windows can be crossed without waiting. */
export class FakeSignals implements RuleSignals {
  now = 0; // seconds
  private counters = new Map<string, { n: number; expires: number }>();
  private sets = new Map<string, Map<string, number>>();
  private streaks = new Map<string, { n: number; expires: number }>();
  private network = new Map<string, { ip?: string; ua?: string }>();
  private claims = new Map<string, number>();

  advance(seconds: number): void {
    this.now += seconds;
  }

  async count(rule: SignalName, sid: string, windowSeconds: number): Promise<number> {
    const k = `${rule}:${sid}`;
    const c = this.counters.get(k);
    const next = c && c.expires > this.now ? { n: c.n + 1, expires: c.expires } : { n: 1, expires: this.now + windowSeconds };
    this.counters.set(k, next);
    return next.n;
  }

  async distinct(rule: SignalName, sid: string, member: string, windowSeconds: number): Promise<number> {
    const k = `${rule}:${sid}`;
    const set = this.sets.get(k) ?? new Map<string, number>();
    for (const [m, at] of set) if (at <= this.now - windowSeconds) set.delete(m);
    set.set(member, this.now);
    this.sets.set(k, set);
    return set.size;
  }

  async streak(sid: string, isError: boolean, windowSeconds: number): Promise<number> {
    const s = this.streaks.get(sid);
    if (!isError) {
      this.streaks.delete(sid);
      return 0;
    }
    const next = s && s.expires > this.now ? s.n + 1 : 1;
    this.streaks.set(sid, { n: next, expires: this.now + windowSeconds });
    return next;
  }

  async networkChanged(sid: string, ip: string | undefined, ua: string | undefined): Promise<boolean> {
    const before = this.network.get(sid) ?? {};
    this.network.set(sid, { ip: ip ?? before.ip, ua: ua ?? before.ua });
    return (ip !== undefined && before.ip !== undefined && before.ip !== ip) || (ua !== undefined && before.ua !== undefined && before.ua !== ua);
  }

  async release(rule: SignalName, sid: string): Promise<void> {
    this.claims.delete(`${rule}:${sid}`);
  }

  async claim(rule: SignalName, sid: string, windowSeconds: number): Promise<boolean> {
    const k = `${rule}:${sid}`;
    if ((this.claims.get(k) ?? 0) > this.now) return false;
    this.claims.set(k, this.now + windowSeconds);
    return true;
  }
}
