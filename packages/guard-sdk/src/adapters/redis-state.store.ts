import { Redis, type RedisOptions } from 'ioredis';
import {
  StateUnavailableError,
  type StateCheckInput,
  type StateCheckResult,
  type StateStore,
} from '../ports/state-store';
import { GUARD_SCRIPT } from './guard-script';

type GuardReply = [status: string, score?: string, heartbeat?: number, cap?: string];

type GuardCommand = (
  blockIp: string,
  blockSid: string,
  jti: string,
  rate: string,
  score: string,
  heartbeat: string,
  restriction: string,
  window: number,
  limit: number,
  jtiTtl: number,
  useJti: 0 | 1,
  useSid: 0 | 1,
  useSub: 0 | 1,
) => Promise<GuardReply>;

/**
 * A client that fails fast: the guard sits on the request path, so a Redis
 * outage must become a quick `redis_unavailable`, not a hanging request.
 */
export function createRedisClient(url: string, overrides: RedisOptions = {}): Redis {
  const client = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    commandTimeout: 500,
    connectTimeout: 2000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
    ...overrides,
  });
  // Without a listener an 'error' event would crash the process.
  client.on('error', () => undefined);
  return client;
}

/**
 * Resolves `true` once the client is ready, or `false` after `timeoutMs`.
 * The fail-fast client has no offline queue, so without this the first
 * requests after boot would see a Redis that is merely still connecting.
 * It never rejects: a Redis that is down at boot must not stop the app, each
 * request will answer according to the failure policy.
 */
export function waitUntilReady(client: Redis, timeoutMs = 3000): Promise<boolean> {
  if (client.status === 'ready') return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(false), timeoutMs);
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      client.off('ready', onReady);
      resolve(ready);
    };
    const onReady = () => finish(true);
    client.once('ready', onReady);
  });
}

export class RedisStateStore implements StateStore {
  private readonly run: GuardCommand;

  constructor(
    private readonly redis: Redis,
    private readonly keyPrefix = '',
  ) {
    redis.defineCommand('zeroTrustGuard', { numberOfKeys: 7, lua: GUARD_SCRIPT });
    this.run = (redis as unknown as { zeroTrustGuard: GuardCommand }).zeroTrustGuard.bind(redis);
  }

  async checkAndRecord(input: StateCheckInput): Promise<StateCheckResult> {
    const p = this.keyPrefix;
    const ip = input.ip ?? 'unknown';
    const sid = input.sid;
    // Without a session the quota falls back to the IP.
    const rateKey = sid ? `${p}rate:sid:${sid}` : `${p}rate:ip:${ip}`;
    const jtiKey = input.jti ? `${p}jti:${input.jti.jkt}:${input.jti.id}` : `${p}jti:-`;

    let reply: GuardReply;
    try {
      reply = await this.run(
        `${p}block:ip:${ip}`,
        `${p}block:sid:${sid ?? '-'}`,
        jtiKey,
        rateKey,
        `${p}score:sid:${sid ?? '-'}`,
        `${p}engine:heartbeat`,
        `${p}restrict:sub:${input.sub ?? '-'}`,
        input.rate.windowSeconds,
        input.rate.limit,
        input.jtiTtlSeconds,
        input.jti ? 1 : 0,
        sid ? 1 : 0,
        input.sub ? 1 : 0,
      );
    } catch (error) {
      throw new StateUnavailableError(error);
    }

    const [status, score, heartbeat, cap] = reply;
    if (status !== 'ok') return { status } as StateCheckResult;
    const restrictedScore = toNumber(cap);
    return {
      status: 'ok',
      score: toNumber(score),
      engineAlive: heartbeat === 1,
      ...(restrictedScore !== null && { restrictedScore }),
    };
  }
}

function toNumber(value: string | undefined): number | null {
  const parsed = value === undefined || value === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
