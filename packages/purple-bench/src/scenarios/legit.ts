import { setTimeout as sleep } from 'node:timers/promises';
import { DemoSession, LoginError } from '../adapters/demo-session.js';
import type { EngineApi } from '../adapters/engine-api.js';
import type { DemoData } from '../adapters/seed-users.js';
import type { RunConfig } from '../config/run-config.js';
import type { Fetch } from '../config/targets.js';
import { actionsFor, isExposure, isHarm, profileFor, type LegitResult, type PlannedRequest } from '../domain/legit-behavior.js';
import { createRandom } from '../domain/random.js';

/**
 * One group of legitimate users: log in, browse products and own orders at a human pace, refresh once,
 * and now and then do what real people do: double click, reload, follow a dead link, retry.
 */
export async function runLegit(
  config: RunConfig,
  group: { emails: readonly string[]; offset: number },
  origin: string,
  data: DemoData,
  engine: EngineApi,
  fetchImpl: Fetch,
): Promise<LegitResult> {
  const { durationMs, thinkMs, mixed } = config.legit;
  const { emails, offset } = group;
  const profileOf = new Map(emails.map((email, i) => [email, profileFor(offset + i, mixed)]));
  const refusals: Record<string, number> = {};
  let requests = 0;
  let exposed = 0;
  const affected = new Set<string>();
  const sessions = new Map<string, string>();

  const note = (email: string, status: number, reason?: string, expected?: number): void => {
    requests++;
    if (isExposure(status, expected)) exposed++;
    if (!isHarm(status, expected)) return;
    affected.add(email);
    const key = `${status} ${reason ?? ''}`.trim();
    refusals[key] = (refusals[key] ?? 0) + 1;
  };

  await Promise.all(
    emails.map(async (email) => {
      const random = createRandom(config.seed, `legit:${email}`);
      const orders = data.ordersByEmail.get(email)!;
      // Orders of the next user: the dead or shared link someone might open.
      const foreign = data.ordersByEmail.get(data.users[(data.users.indexOf(email) + 1) % data.users.length]!)!;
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
        if (step === refreshAfter) {
          const reply = await session.refresh();
          note(email, reply.status, reply.reason);
          continue;
        }
        const path = random.int(0, 1) === 0 ? '/products' : `/orders/${orders[random.int(0, orders.length - 1)]!}`;
        const actions = actionsFor(profileOf.get(email)!, step, path, { foreign, pick: random.int });
        const send = async (request: PlannedRequest): Promise<void> => {
          const reply = await session.get(request.path);
          note(email, reply.status, reply.reason, request.expected);
        };
        if (actions.together) await Promise.all(actions.requests.map(send));
        else for (const request of actions.requests) await send(request);
      }
    }),
  );

  // Events leave the SDK in batches; give the last one time to be scored.
  await sleep(2_000);
  for (const [email, sid] of sessions) {
    const incidents = await engine.incidents(sid);
    if (incidents.some((i) => i.action !== 'penalize')) affected.add(email);
  }
  const profiles: LegitResult['profiles'] = {};
  for (const [email, profile] of profileOf) {
    const total = profiles[profile] ?? { users: 0, affected: 0 };
    profiles[profile] = { users: total.users + 1, affected: total.affected + (affected.has(email) ? 1 : 0) };
  }
  return { users: emails.length, affected: affected.size, exposed, requests, refusals, profiles };
}
