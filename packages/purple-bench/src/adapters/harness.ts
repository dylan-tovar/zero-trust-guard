import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { demoOrigin, engineOrigin, type RunConfig } from '../config/run-config.js';
import { assertAllowedTarget } from '../config/targets.js';

const run = promisify(execFile);
export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const DEMO_DIR = join(REPO_ROOT, 'apps/demo-api');
const ENGINE_DIR = join(REPO_ROOT, 'apps/risk-engine');

export interface Stack {
  readonly engineKey: string;
  readonly consoleKey: string;
  stop(): Promise<void>;
}

export interface StartOptions {
  /** Extra variables for the demo API (rate limit, SDK switch). */
  readonly demoEnv?: Record<string, string>;
  readonly withEngine?: boolean;
}

const answers = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.once('connect', () => resolve(true)).once('error', () => resolve(false));
    socket.once('close', () => resolve(false)).once('connect', () => socket.destroy());
  });

export async function assertPortFree(port: number): Promise<void> {
  // macOS lets a wildcard listen succeed beside a listener on one loopback address only, so connect too.
  if ((await answers('127.0.0.1', port)) || (await answers('::1', port))) {
    throw new Error(`port ${port} is in use: stop what runs there before benchmarking`);
  }
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    // A server already there would receive the bench's traffic under settings nobody recorded.
    probe.once('error', () => reject(new Error(`port ${port} is in use: stop what runs there before benchmarking`)));
    probe.listen(port, () => probe.close(() => resolve()));
  });
}

async function waitHealthy(origin: string, child: ChildProcess, log: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && child.exitCode === null) {
    const ok = await fetch(`${origin}/health`, { redirect: 'manual' }).then((r) => r.ok, () => false);
    if (ok) return;
    await sleep(100);
  }
  throw new Error(`service at ${origin} did not start:\n${readFileSync(log, 'utf8').slice(-2_000)}`);
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
  await exited;
  clearTimeout(timer);
}

/**
 * Owns everything a run needs on top of the PostgreSQL and Redis of `pnpm up`:
 * a temporary database it creates and drops, and the two services, restarted
 * with a fresh Redis prefix so no block or counter leaks between runs.
 */
export class Harness {
  private readonly database = `ztg_bench_${Date.now()}_${randomBytes(3).toString('hex')}`;
  private readonly workDir = mkdtempSync(join(tmpdir(), 'purple-bench-'));
  private starts = 0;

  constructor(private readonly config: RunConfig) {
    for (const origin of [demoOrigin(config), engineOrigin(config)]) assertAllowedTarget(origin, config.allowedOrigins);
  }

  get databaseUrl(): string {
    const url = new URL(this.config.databaseUrl);
    url.pathname = `/${this.database}`;
    return url.toString();
  }

  async prepare(): Promise<void> {
    await this.admin(`CREATE DATABASE ${this.database}`);
    const env = this.baseEnv('prepare:');
    await run('node', ['dist/database/migrate.js'], { cwd: DEMO_DIR, env: { ...env, ENGINE_KEY: '' } });
    await run('node', ['dist/seed/seed.js'], {
      cwd: DEMO_DIR,
      env: { ...env, ENGINE_KEY: '', SEED_LEGIT_USERS: String(this.config.legit.users) },
    });
    await run('node', ['dist/database/migrate.js'], { cwd: ENGINE_DIR, env: { ...env, ENGINE_KEY: 'prepare-only-key' } });
  }

  async dispose(): Promise<void> {
    await this.admin(`DROP DATABASE IF EXISTS ${this.database} WITH (FORCE)`);
    rmSync(this.workDir, { recursive: true, force: true });
  }

  async start(options: StartOptions = {}): Promise<Stack> {
    const n = ++this.starts;
    const engineKey = randomBytes(24).toString('hex');
    const consoleKey = randomBytes(24).toString('hex');
    const withEngine = options.withEngine ?? true;
    const env = this.baseEnv(`${this.database}:${n}:`);
    const children: ChildProcess[] = [];
    const stop = async (): Promise<void> => {
      // The demo first, so its event queue has somewhere to flush.
      for (const child of [...children].reverse()) await stopProcess(child);
    };

    const launch = async (name: string, cwd: string, port: number, extra: Record<string, string>): Promise<void> => {
      await assertPortFree(port);
      const log = join(this.workDir, `${name}-${n}.log`);
      const out = createWriteStream(log);
      await new Promise((resolve) => out.once('open', resolve));
      const child = spawn('node', ['dist/main.js'], { cwd, env: { ...env, PORT: String(port), ...extra }, stdio: ['ignore', out, out] });
      children.push(child);
      await waitHealthy(`http://localhost:${port}`, child, log);
    };

    try {
      if (withEngine) {
        await launch('engine', ENGINE_DIR, this.config.enginePort, {
          ENGINE_KEY: engineKey,
          CONSOLE_KEY: consoleKey,
          AUDIT_ANCHOR_FILE: join(this.workDir, 'audit-anchor.ndjson'),
        });
      }
      await launch('demo', DEMO_DIR, this.config.demoPort, {
        PUBLIC_ORIGIN: demoOrigin(this.config),
        ZERO_TRUST_MODE: 'full',
        ZERO_TRUST_ON_ENGINE_DOWN: withEngine ? 'fail-closed-sensitive' : 'fail-open',
        ENGINE_URL: withEngine ? engineOrigin(this.config) : '',
        ENGINE_KEY: withEngine ? engineKey : '',
        ...options.demoEnv,
      });
    } catch (error) {
      await stop();
      throw error;
    }
    return { engineKey, consoleKey, stop };
  }

  /** Everything is set explicitly: a developer's `.env` must not change what is measured. */
  private baseEnv(redisPrefix: string): Record<string, string> {
    return {
      PATH: process.env.PATH ?? '',
      NODE_ENV: 'development',
      LOG_LEVEL: 'warn',
      DATABASE_URL: this.databaseUrl,
      REDIS_URL: this.config.redisUrl,
      REDIS_KEY_PREFIX: redisPrefix,
      RATE_LIMIT_PER_MINUTE: '100',
      ACCESS_TOKEN_ISSUER: 'zero-trust-guard-demo',
      ACCESS_TOKEN_AUDIENCE: 'demo-api',
      ACCESS_TOKEN_TTL_SECONDS: '300',
      REFRESH_TOKEN_TTL_SECONDS: '604800',
      ACCESS_TOKEN_PRIVATE_JWK: '',
      WEBHOOK_URL: '',
    };
  }

  private async admin(sql: string): Promise<void> {
    const client = new pg.Client({ connectionString: this.config.databaseUrl });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  }
}
