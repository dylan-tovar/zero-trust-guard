import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { RULE_NAMES, type Policy } from '../../domain/policy.js';
import { sessionShareId } from '../../domain/rules.js';
import { Keys } from '../../redis/keys.js';
import { KEYS, REDIS } from '../../redis/redis.module.js';

/**
 * Takes points from a session. One atomic step, so two engine instances (or
 * two events) can never lose an update, and a revoked session stays revoked.
 *
 * KEYS: 1 session hash, 2 score, 3 block sid, 4 recovery queue
 * ARGV: 1 points, 2 now (ms), 3 block below, 4 score ttl (s), 5 block ttl (s), 6 recovery interval (ms), 7 sid, 8 highest score the session may have
 */
const PENALIZE = `
if redis.call('HGET', KEYS[1], 'revoked') == '1' then
  return {'ignored', tonumber(redis.call('HGET', KEYS[1], 'score') or '0')}
end
local score = math.min(tonumber(redis.call('HGET', KEYS[1], 'score') or '100'), tonumber(ARGV[8])) - tonumber(ARGV[1])
if score < 0 then score = 0 end
redis.call('HSET', KEYS[1], 'score', score, 'last', ARGV[2])
if score < tonumber(ARGV[3]) then
  redis.call('HSET', KEYS[1], 'revoked', '1')
  redis.call('SET', KEYS[2], score, 'EX', ARGV[5])
  redis.call('SET', KEYS[3], '1', 'EX', ARGV[5])
  redis.call('EXPIRE', KEYS[1], ARGV[5])
  redis.call('ZREM', KEYS[4], ARGV[7])
  return {'blocked', score}
end
redis.call('SET', KEYS[2], score, 'EX', ARGV[4])
redis.call('EXPIRE', KEYS[1], ARGV[4])
redis.call('ZADD', KEYS[4], tonumber(ARGV[2]) + tonumber(ARGV[6]), ARGV[7])
return {'penalized', score}
`;

/**
 * Gives points back to a session that has been quiet. Does nothing for a
 * revoked or unknown one.
 *
 * KEYS: 1 session hash, 2 score, 3 recovery queue
 * ARGV: 1 now (ms), 2 points, 3 interval (ms), 4 score ttl (s), 5 sid
 */
const RECOVER = `
local h = redis.call('HMGET', KEYS[1], 'score', 'last', 'revoked', 'rec')
if not h[1] or h[3] == '1' then
  redis.call('ZREM', KEYS[3], ARGV[5])
  return {'gone', 0}
end
local now = tonumber(ARGV[1])
local due = math.max(tonumber(h[2]) or 0, tonumber(h[4]) or 0) + tonumber(ARGV[3])
if now < due then
  redis.call('ZADD', KEYS[3], due, ARGV[5])
  return {'wait', tonumber(h[1])}
end
local score = math.min(100, tonumber(h[1]) + tonumber(ARGV[2]))
if score >= 100 then
  redis.call('DEL', KEYS[1], KEYS[2])
  redis.call('ZREM', KEYS[3], ARGV[5])
  return {'recovered', 100}
end
redis.call('HSET', KEYS[1], 'score', score, 'rec', now)
redis.call('SET', KEYS[2], score, 'EX', ARGV[4])
redis.call('EXPIRE', KEYS[1], ARGV[4])
redis.call('ZADD', KEYS[3], now + tonumber(ARGV[3]), ARGV[5])
return {'recovering', score}
`;

export type PenalizeOutcome = 'penalized' | 'blocked' | 'ignored';
export type RecoverOutcome = 'gone' | 'wait' | 'recovered' | 'recovering';

type Penalize = (...args: (string | number)[]) => Promise<[PenalizeOutcome, number]>;
type Recover = (...args: (string | number)[]) => Promise<[RecoverOutcome, number]>;

/** Who is behind a session. The prefixes keep a user id from colliding with a session id. */
const accountOf = (sid: string, sub: string | undefined): string => (sub ? `sub:${sub}` : `sid:${sid}`);

@Injectable()
export class ScoreStore {
  private readonly runPenalize: Penalize;
  private readonly runRecover: Recover;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(KEYS) private readonly keys: Keys,
  ) {
    redis.defineCommand('ztgPenalize', { numberOfKeys: 4, lua: PENALIZE });
    redis.defineCommand('ztgRecover', { numberOfKeys: 3, lua: RECOVER });
    const commands = redis as unknown as { ztgPenalize: Penalize; ztgRecover: Recover };
    this.runPenalize = commands.ztgPenalize.bind(redis);
    this.runRecover = commands.ztgRecover.bind(redis);
  }

  /**
   * Subtracts `points` and, if the score falls below the threshold, blocks and revokes in the same step.
   * `cap` is the highest score the session may start from: lower than 100 for a restricted account.
   */
  async penalize(sid: string, points: number, policy: Policy, nowMs: number, cap = 100): Promise<{ outcome: PenalizeOutcome; score: number }> {
    const t = policy.thresholds;
    const [outcome, score] = await this.runPenalize(
      this.keys.session(sid),
      this.keys.score(sid),
      this.keys.blockSid(sid),
      this.keys.recovery,
      points,
      nowMs,
      t.blockBelow,
      t.scoreTtlSeconds,
      t.revocationBlockSeconds,
      t.recoveryIntervalSeconds * 1000,
      sid,
      cap,
    );
    return { outcome, score: Number(score) };
  }

  /** Whether the session was already revoked: nothing more can change for it. */
  async isRevoked(sid: string): Promise<boolean> {
    return (await this.redis.hget(this.keys.session(sid), 'revoked')) === '1';
  }

  /** Keeps a live session's score from expiring while it is still active. Never shortens a revocation. */
  async touch(sid: string, ttlSeconds: number): Promise<void> {
    await this.redis.multi().expire(this.keys.session(sid), ttlSeconds, 'GT').expire(this.keys.score(sid), ttlSeconds, 'GT').exec();
  }

  /** Gives back points to every quiet session that is due. Returns how many it looked at. */
  async recoverDue(policy: Policy, nowMs: number, limit = 200): Promise<number> {
    const due = await this.redis.zrangebyscore(this.keys.recovery, '-inf', nowMs, 'LIMIT', 0, limit);
    const t = policy.thresholds;
    for (const sid of due) {
      await this.runRecover(
        this.keys.session(sid),
        this.keys.score(sid),
        this.keys.recovery,
        nowMs,
        t.recoveryPoints,
        t.recoveryIntervalSeconds * 1000,
        t.scoreTtlSeconds,
        sid,
      );
    }
    return due.length;
  }

  /** Notes who is using an IP, so blocked users can be weighed against everyone sharing it. */
  async noteAccountOnIp(ip: string, sid: string, sub: string | undefined, policy: Policy, nowMs: number): Promise<void> {
    const t = policy.thresholds;
    if (t.ipBlockMinShare === 0) return;
    const key = this.keys.ipSeenAccounts(ip);
    await this.redis
      .multi()
      .zadd(key, nowMs, accountOf(sid, sub))
      .zremrangebyscore(key, '-inf', nowMs - t.ipBlockWindowSeconds * 1000)
      .expire(key, t.ipBlockWindowSeconds)
      .exec();
  }

  /**
   * Remembers that a session from `ip` was blocked. Blocks the IP itself only when enough different users
   * behind it were blocked recently and they are a large share of everyone there: a few bad users must not
   * take down a whole office. Returns `true` when the IP was newly blocked.
   */
  async registerBlockedSession(ip: string, sid: string, policy: Policy, nowMs: number, sub?: string): Promise<boolean> {
    const t = policy.thresholds;
    const byShare = t.ipBlockMinShare > 0;
    const key = this.keys.ipBlockedSessions(ip);
    const results = await this.redis
      .multi()
      .zadd(key, nowMs, byShare ? accountOf(sid, sub) : sid)
      .zremrangebyscore(key, '-inf', nowMs - t.ipBlockWindowSeconds * 1000)
      .zcard(key)
      .expire(key, t.ipBlockWindowSeconds)
      .exec();
    const bad = Number(results?.[2]?.[1]);
    if (bad < t.ipBlockSessions) return false;
    const overLimit = t.ipBlockMaxAccounts > 0 && bad >= t.ipBlockMaxAccounts;
    if (byShare && !overLimit) {
      const seen = await this.redis.zcount(this.keys.ipSeenAccounts(ip), nowMs - t.ipBlockWindowSeconds * 1000, '+inf');
      if (bad * 100 < Math.max(seen, bad) * t.ipBlockMinShare) return false;
    }
    return (await this.redis.set(this.keys.blockIp(ip), '1', 'EX', t.ipBlockSeconds, 'NX')) === 'OK';
  }

  /** Blocks an address for `seconds`. Returns `true` when it was not blocked already. */
  async blockIpFor(ip: string, seconds: number): Promise<boolean> {
    return (await this.redis.set(this.keys.blockIp(ip), '1', 'EX', seconds, 'NX')) === 'OK';
  }

  /** The highest score the account's sessions may have; 100 when it is not restricted. */
  async scoreCap(sub: string): Promise<number> {
    const cap = await this.redis.get(this.keys.restrictSub(sub));
    return cap === null ? 100 : Number(cap);
  }

  /**
   * Remembers that a session of `sub` was blocked, and restricts the account once enough of them were
   * recently. Restricts rather than blocks: a stolen password must not lock its owner out.
   * Returns `true` when the account was newly restricted.
   */
  async registerBlockedUserSession(sub: string, sid: string, policy: Policy, nowMs: number): Promise<boolean> {
    const t = policy.thresholds;
    if (t.userBlockSessions === 0) return false;
    const key = this.keys.userBlockedSessions(sub);
    const results = await this.redis
      .multi()
      .zadd(key, nowMs, sid)
      .zremrangebyscore(key, '-inf', nowMs - t.userBlockWindowSeconds * 1000)
      .zcard(key)
      .expire(key, t.userBlockWindowSeconds)
      .exec();
    if (Number(results?.[2]?.[1]) < t.userBlockSessions) return false;
    return (await this.redis.set(this.keys.restrictSub(sub), t.userRestrictedScore, 'EX', t.userRestrictedSeconds, 'NX')) === 'OK';
  }

  /**
   * Lifts an account restriction and forgets the blocked sessions that led to it, so the next one does not
   * restrict the account again. Without a restriction nothing changes: what was counted stays counted.
   * Returns `true` when the account was still restricted.
   */
  async releaseUser(sub: string): Promise<boolean> {
    // One script, so the count is never kept after the restriction is gone, nor dropped without one.
    const script = "if redis.call('del', KEYS[1]) == 0 then return 0 end redis.call('del', KEYS[2]) return 1";
    return (await this.redis.eval(script, 2, this.keys.restrictSub(sub), this.keys.userBlockedSessions(sub))) === 1;
  }

  /**
   * An operator blocks a session. The `revoked` flag stops the engine from scoring it meanwhile, as for an
   * automatic block, and the block lasts `ttlSeconds`.
   */
  async blockSession(sid: string, ttlSeconds: number): Promise<void> {
    await this.redis
      .multi()
      .set(this.keys.blockSid(sid), '1', 'EX', ttlSeconds)
      .hset(this.keys.session(sid), 'revoked', '1')
      .expire(this.keys.session(sid), ttlSeconds)
      .zrem(this.keys.recovery, sid)
      .exec();
  }

  /**
   * An operator lifts a session's block: the session starts again from 100. Also forgets a block that was
   * applied but not yet recorded, or the next reconcile would revoke the session again.
   * Returns `true` when the SDK was still refusing the session.
   */
  async releaseSession(sid: string): Promise<boolean> {
    // The windows and cooldowns go too: a released session starts from a clean slate, or a first offense
    // inside a rule's cooldown would go unpunished.
    const windows = [this.keys.streak(sid), this.keys.network(sid)];
    for (const rule of RULE_NAMES) windows.push(this.keys.counter(rule, sid), this.keys.distinct(rule, sid), this.keys.fired(rule, sid));
    windows.push(this.keys.distinct('accountEnumeration', sessionShareId(sid)));
    const results = await this.redis
      .multi()
      .del(this.keys.blockSid(sid))
      .del(this.keys.score(sid), this.keys.session(sid), ...windows)
      .zrem(this.keys.recovery, sid)
      .hdel(this.keys.pendingBlocks, sid)
      .exec();
    return Number(results?.[0]?.[1]) === 1;
  }

  async blockIp(ip: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(this.keys.blockIp(ip), '1', 'EX', ttlSeconds);
  }

  /**
   * Lifts an address block and forgets the blocked sessions that led to it, so the next one does not
   * count against a fresh start. Returns `true` when the SDK was still refusing the address.
   */
  async releaseIp(ip: string): Promise<boolean> {
    const results = await this.redis.multi().del(this.keys.blockIp(ip)).del(this.keys.ipBlockedSessions(ip)).exec();
    return Number(results?.[0]?.[1]) === 1;
  }

  async isBlocked(kind: 'session' | 'ip', value: string): Promise<boolean> {
    return (await this.redis.exists(kind === 'session' ? this.keys.blockSid(value) : this.keys.blockIp(value))) === 1;
  }
}
