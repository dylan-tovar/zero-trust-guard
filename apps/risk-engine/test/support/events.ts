import { ENGINE_KEY, type TestEngine } from './test-engine.js';

let counter = 0;

export interface EventInput {
  sid?: string;
  sub?: string;
  ip?: string;
  userAgent?: string;
  method?: string;
  path?: string;
  status?: number;
  reason?: string;
  eventId?: string;
}

/** One NDJSON line shaped like the SDK's events. */
export const eventLine = (e: EventInput = {}): string =>
  JSON.stringify({
    eventId: e.eventId ?? `e_${(counter += 1)}_${Math.random().toString(36).slice(2, 8)}`,
    ts: new Date().toISOString(),
    sid: e.sid,
    sub: e.sub,
    ip: e.ip ?? '203.0.113.7',
    userAgent: e.userAgent ?? 'purple-bench/1',
    method: e.method ?? 'GET',
    route: '/orders/:id',
    path: e.path ?? '/orders/1',
    status: e.status ?? 200,
    reason: e.reason,
    latencyMs: 5,
    mode: 'full',
    sdkVersion: '0.2.0',
  });

export async function send(t: TestEngine, ...events: EventInput[]): Promise<Response> {
  return fetch(`${t.baseUrl}/v1/events`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ENGINE_KEY}`, 'content-type': 'application/x-ndjson' },
    body: events.map(eventLine).join('\n'),
  });
}

/** Waits until the engine has finished every event it accepted. */
export async function settled(t: TestEngine, expectedProcessed: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(`${t.baseUrl}/v1/stats`, { headers: { authorization: `Bearer ${ENGINE_KEY}` } });
    const stats = (await res.json()) as Record<string, number>;
    if (stats.processed + stats.duplicates + stats.failed >= expectedProcessed) return;
    if (Date.now() > deadline) throw new Error(`engine did not settle: ${JSON.stringify(stats)}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
