import { CONSOLE_KEY, type TestEngine } from './test-engine.js';

/** A call to the internal API with the console's key, unless `key` says otherwise. */
export async function internal(
  t: TestEngine,
  method: string,
  path: string,
  options: { body?: unknown; key?: string | null } = {},
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (options.key !== null) headers.authorization = `Bearer ${options.key ?? CONSOLE_KEY}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${t.baseUrl}/internal${path}`, {
    method,
    headers,
    ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}
