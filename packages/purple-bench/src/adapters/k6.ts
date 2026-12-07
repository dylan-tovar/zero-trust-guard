import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { demoOrigin, type RunConfig } from '../config/run-config.js';
import { assertAllowedTarget } from '../config/targets.js';
import type { LatencyResult } from '../report/report.js';
import type { Harness } from './harness.js';

const run = promisify(execFile);
/** 95 % of the 100 requests per second the script offers over 30 s. */
const MIN_SAMPLES = 2_850;
const SCRIPT = fileURLToPath(new URL('../../k6/latency.js', import.meta.url));

export const k6Version = (): Promise<string | null> =>
  run('k6', ['version']).then(({ stdout }) => /v[\d.]+/.exec(stdout)?.[0] ?? stdout.trim(), () => null);

/** p95 of the same route with the SDK and without it, same machine, same load. */
export async function measureLatency(config: RunConfig, harness: Harness): Promise<LatencyResult> {
  const origin = demoOrigin(config);
  assertAllowedTarget(origin, config.allowedOrigins);
  const dir = mkdtempSync(join(tmpdir(), 'purple-bench-k6-'));
  const measure = async (disabled: boolean): Promise<{ p95: number; count: number }> => {
    // The limit is lifted so the load measures the pipeline, not 429 answers. The SDK still runs every check.
    const stack = await harness.start({ demoEnv: { RATE_LIMIT_PER_MINUTE: '10000000', ZERO_TRUST_DISABLED: String(disabled) } });
    try {
      const out = join(dir, `${disabled}.json`);
      // No usage report leaves the machine, and no K6_* variable of the shell changes the load.
      await run('k6', ['run', '--quiet', '--no-usage-report', '-e', `ORIGIN=${origin}`, '-e', `OUT=${out}`, SCRIPT], {
        maxBuffer: 32 * 1024 * 1024,
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
      });
      const summary = JSON.parse(readFileSync(out, 'utf8')) as { metrics: { route_ms?: { values: { 'p(95)': number; count: number } } } };
      const values = summary.metrics.route_ms?.values;
      // A p95 over a fraction of the planned load is not the same measurement.
      if (!values || values.count < MIN_SAMPLES) throw new Error(`k6 got ${values?.count ?? 0} samples, expected at least ${MIN_SAMPLES}`);
      return { p95: Math.round(values['p(95)'] * 100) / 100, count: values.count };
    } finally {
      await stack.stop();
    }
  };
  try {
    const without = await measure(true);
    const withSdk = await measure(false);
    return { withSdkP95Ms: withSdk.p95, withoutSdkP95Ms: without.p95, requestsPerMode: Math.min(withSdk.count, without.count) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
