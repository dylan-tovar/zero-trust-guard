import { setTimeout as sleep } from 'node:timers/promises';
import { DemoSession, type Reply } from '../adapters/demo-session.js';
import type { EngineApi, Incident } from '../adapters/engine-api.js';
import { ATTACKER_EMAIL, type DemoData } from '../adapters/seed-users.js';
import { TargetNotAllowedError, type Fetch } from '../config/targets.js';
import { createRandom, type Random } from '../domain/random.js';

export interface BurstSpec {
  readonly kind: 'burst';
  readonly id: string;
  readonly runs: number;
  /** Sent in order; a block ends the run early. */
  readonly phases: readonly { requests: number; durationMs: number; pauseAfterMs: number }[];
}

export interface EnumerationSpec {
  readonly kind: 'enumeration';
  readonly id: string;
  readonly runs: number;
  readonly requests: number;
  readonly intervalMs: number;
  readonly order: 'sequential' | 'random';
  /** Every n-th request asks for an order the attacker owns; 0 never does. */
  readonly validEvery: number;
  /** The orders to ask for; by default ids 1 to `requests`. */
  readonly targets?: readonly number[];
}

export type AbuseSpec = BurstSpec | EnumerationSpec;

export interface AbuseRun {
  readonly detected: boolean;
  readonly blocked: boolean;
  /** From the first anomalous request to the first refusal for being blocked. */
  readonly timeToBlockMs: number | null;
  readonly requests: number;
  /** Requests answered with the refusal the abuse provokes, that is, the ones that got through the guard. */
  readonly anomalous: number;
  /** Requests that got no answer, for example a reset connection. */
  readonly failed: number;
  readonly rules: readonly string[];
  /** Milliseconds after the first anomalous request: the SDK's event, the rule evaluation, the stored incident. */
  readonly stagesMs: { event: number | null; evaluation: number | null; incident: number | null };
}

interface Step {
  readonly path: string;
  readonly delayMs: number;
}

function plan(spec: AbuseSpec, data: DemoData, random: Random): Step[] {
  if (spec.kind === 'burst') {
    return spec.phases.flatMap((phase) =>
      Array.from({ length: phase.requests }, (_, i) => ({
        path: '/products',
        delayMs: phase.durationMs / phase.requests + (i === phase.requests - 1 ? phase.pauseAfterMs : 0),
      })),
    );
  }
  const sequential = spec.targets ? [...spec.targets] : Array.from({ length: spec.requests }, (_, i) => i + 1);
  const targets = spec.order === 'random' ? random.shuffle(sequential) : sequential;
  const own = data.ordersByEmail.get(ATTACKER_EMAIL)!;
  return targets.map((id, i) => ({
    path: `/orders/${spec.validEvery > 0 && (i + 1) % spec.validEvery === 0 ? own[random.int(0, own.length - 1)]! : id}`,
    delayMs: spec.intervalMs,
  }));
}

/** A refusal the engine can count: 429 in a burst, another user's order in an enumeration. */
const isAnomalous = (spec: AbuseSpec, reply: Reply): boolean => (spec.kind === 'burst' ? reply.status === 429 : reply.status === 404);

export async function runAbuse(
  spec: AbuseSpec,
  /** `email` is the account the abuse logs in with; the attacker's by default. */
  context: { seed: number; run: number; origin: string; data: DemoData; engine: EngineApi; fetch: Fetch; email?: string },
): Promise<AbuseRun> {
  const random = createRandom(context.seed, `${spec.id}:${context.run}`);
  const session = await DemoSession.login(context.origin, context.email ?? ATTACKER_EMAIL, context.fetch);
  const replies: Reply[] = [];
  const inFlight: Promise<void>[] = [];
  let blocked = false;
  let failed = 0;
  let refusedTarget: Error | undefined;

  // Requests leave on schedule without waiting for the previous answer, as an abusive client would.
  let next = Date.now();
  for (const step of plan(spec, context.data, random)) {
    if (blocked) break;
    inFlight.push(
      // Handled here: a rejection left for later would end the process while the schedule is still running.
      session.get(step.path).then(
        (reply) => {
          replies.push(reply);
          if (reply.reason === 'blocked') blocked = true;
        },
        (error: Error) => {
          if (error instanceof TargetNotAllowedError) refusedTarget = error;
          else failed++;
        },
      ),
    );
    next += step.delayMs;
    await sleep(Math.max(0, next - Date.now()));
  }
  await Promise.all(inFlight);
  if (refusedTarget) throw refusedTarget;

  let incidents: Incident[] = [];
  for (let waited = 0; waited < 4_000 && incidents.length === 0; waited += 250) {
    await sleep(250);
    incidents = await context.engine.incidents(session.sid);
  }
  if (incidents.length > 0) {
    await sleep(1_500);
    incidents = await context.engine.incidents(session.sid);
  }

  const started = Math.min(...replies.filter((r) => isAnomalous(spec, r)).map((r) => r.sentAt));
  const refused = Math.min(...replies.filter((r) => r.reason === 'blocked').map((r) => r.receivedAt));
  const since = (times: number[]): number | null => {
    const first = Math.min(...times);
    return Number.isFinite(first) && Number.isFinite(started) ? first - started : null;
  };
  const hits = incidents.flatMap((i) => i.rules);

  return {
    detected: incidents.length > 0,
    blocked: Number.isFinite(refused),
    timeToBlockMs: Number.isFinite(refused) && Number.isFinite(started) ? refused - started : null,
    requests: replies.length,
    anomalous: replies.filter((r) => isAnomalous(spec, r)).length,
    failed,
    rules: [...new Set(hits.map((h) => h.rule))].sort(),
    stagesMs: {
      event: since(hits.flatMap((h) => (h.detail?.eventTs ? [Date.parse(h.detail.eventTs)] : []))),
      evaluation: since(hits.map((h) => Date.parse(h.at))),
      incident: since(incidents.map((i) => Date.parse(i.createdAt))),
    },
  };
}
