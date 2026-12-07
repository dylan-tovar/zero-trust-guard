import { setTimeout as sleep } from 'node:timers/promises';
import { DemoSession, LoginError, type Reply } from '../adapters/demo-session.js';
import type { EngineApi } from '../adapters/engine-api.js';
import type { DemoData } from '../adapters/seed-users.js';
import type { RunConfig } from '../config/run-config.js';
import type { Fetch } from '../config/targets.js';
import { createRandom } from '../domain/random.js';

export interface LegitResult {
  readonly users: number;
  /** Users with any refused request or a blocked session. */
  readonly affected: number;
  readonly requests: number;
  /** Refusals by status and reason. */
  readonly refusals: Record<string, number>;
}

/** Normal use: log in, browse products and own orders at a human pace, refresh once. */
export async function runLegit(config: RunConfig, origin: string, data: DemoData, engine: EngineApi, fetchImpl: Fetch): Promise<LegitResult> {
  const { users, durationMs, thinkMs } = config.legit;
  const emails = data.users.slice(0, users);
  const refusals: Record<string, number> = {};
  let requests = 0;
  const affected = new Set<string>();
  const sessions = new Map<string, string>();

  const note = (email: string, status: number, reason?: string): void => {
    requests++;
    if (status < 400) return;
    affected.add(email);
    const key = `${status} ${reason ?? ''}`.trim();
    refusals[key] = (refusals[key] ?? 0) + 1;
  };

  await Promise.all(
    emails.map(async (email) => {
      const random = createRandom(config.seed, `legit:${email}`);
      const orders = data.ordersByEmail.get(email)!;
      await sleep(random.int(0, 3_000));
      let session: DemoSession;
      try {
        session = await DemoSession.login(origin, email, fetchImpl);
      } catch (error) {
        if (!(error instanceof LoginError)) throw error;
        note(email, error.status, 'login');
        return;
      }
      requests++;
      sessions.set(email, session.sid);
      const until = Date.now() + durationMs;
      const refreshAfter = random.int(5, 10);
      for (let step = 1; Date.now() < until; step++) {
        await sleep(random.int(...thinkMs));
        const reply: Reply =
          step === refreshAfter
            ? await session.refresh()
            : await session.get(random.int(0, 1) === 0 ? '/products' : `/orders/${orders[random.int(0, orders.length - 1)]!}`);
        note(email, reply.status, reply.reason);
      }
    }),
  );

  // Events leave the SDK in batches; give the last one time to be scored.
  await sleep(2_000);
  for (const [email, sid] of sessions) {
    const incidents = await engine.incidents(sid);
    if (incidents.some((i) => i.action !== 'penalize')) affected.add(email);
  }
  return { users: emails.length, affected: affected.size, requests, refusals };
}
