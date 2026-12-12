import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { SignalName } from '../../domain/policy.js';
import type { RuleSignals } from '../../domain/rules.js';
import { Keys } from '../../redis/keys.js';
import { KEYS, REDIS } from '../../redis/redis.module.js';

/** A session cannot grow a set of resources without limit by walking a million paths. */
const MAX_DISTINCT = 1000;

/** Window state in Redis, so the engine keeps no state of its own and a restart forgets nothing. */
@Injectable()
export class RedisRuleSignals implements RuleSignals {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(KEYS) private readonly keys: Keys,
  ) {}

  async count(rule: SignalName, sid: string, windowSeconds: number): Promise<number> {
    const key = this.keys.counter(rule, sid);
    // INCR and EXPIRE together, so a crash between them cannot leave a counter that never expires.
    const results = await this.redis.multi().incr(key).expire(key, windowSeconds, 'NX').exec();
    return Number(results?.[0]?.[1]);
  }

  async distinct(rule: SignalName, sid: string, member: string, windowSeconds: number): Promise<number> {
    const key = this.keys.distinct(rule, sid);
    const now = Date.now();
    const results = await this.redis
      .multi()
      .zadd(key, now, member)
      .zremrangebyscore(key, '-inf', now - windowSeconds * 1000)
      .zremrangebyrank(key, 0, -(MAX_DISTINCT + 1))
      .zcard(key)
      .expire(key, windowSeconds)
      .exec();
    return Number(results?.[3]?.[1]);
  }

  async streak(sid: string, isError: boolean, windowSeconds: number): Promise<number> {
    const key = this.keys.streak(sid);
    if (!isError) {
      await this.redis.del(key);
      return 0;
    }
    const results = await this.redis.multi().incr(key).expire(key, windowSeconds).exec();
    return Number(results?.[0]?.[1]);
  }

  async networkChanged(sid: string, ip: string | undefined, userAgent: string | undefined, ttlSeconds: number): Promise<boolean> {
    const key = this.keys.network(sid);
    const [oldIp, oldUa] = await this.redis.hmget(key, 'ip', 'ua');
    const next: Record<string, string> = {};
    if (ip !== undefined) next.ip = ip;
    if (userAgent !== undefined) next.ua = userAgent;
    if (Object.keys(next).length > 0) await this.redis.multi().hset(key, next).expire(key, ttlSeconds).exec();
    // The first sighting is a baseline. A field the event does not carry is not a change.
    return (ip !== undefined && oldIp !== null && oldIp !== ip) || (userAgent !== undefined && oldUa !== null && oldUa !== userAgent);
  }

  async release(rule: SignalName, sid: string): Promise<void> {
    await this.redis.del(this.keys.fired(rule, sid));
  }

  async claim(rule: SignalName, sid: string, windowSeconds: number): Promise<boolean> {
    return (await this.redis.set(this.keys.fired(rule, sid), '1', 'EX', windowSeconds, 'NX')) === 'OK';
  }
}
