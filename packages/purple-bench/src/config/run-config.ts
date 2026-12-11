export interface RunConfig {
  readonly seed: number;
  readonly demoPort: number;
  readonly enginePort: number;
  /** Server the bench creates its own temporary database in. */
  readonly databaseUrl: string;
  readonly redisUrl: string;
  /** Origins traffic may be sent to. Anything else aborts the run. */
  readonly allowedOrigins: readonly string[];
  /**
   * Users run `groupSize` at a time, each group on fresh services: they all share one address, and more than
   * that at once would measure the per-IP limit instead of the rules. `mixed` adds clumsy behaviour.
   */
  readonly legit: { users: number; groupSize: number; mixed: boolean; durationMs: number; thinkMs: [number, number] };
  readonly rejectionRounds: number;
}

export const demoOrigin = (config: RunConfig): string => `http://localhost:${config.demoPort}`;
export const engineOrigin = (config: RunConfig): string => `http://localhost:${config.enginePort}`;

/** The short run for CI: same scenarios, fewer repetitions, one group of well-behaved users. Reserved scenarios are never part of it. */
export function smokeConfig(config: RunConfig): RunConfig {
  return { ...config, legit: { ...config.legit, users: 30, mixed: false, durationMs: 20_000 }, rejectionRounds: 3 };
}
export const SMOKE_RUNS = 2;

/** Defaults match `pnpm up`. Only the connection strings and the seed come from the environment or flags. */
export function runConfig(env: NodeJS.ProcessEnv, seed = 20_261_207): RunConfig {
  const demoPort = 3100;
  const enginePort = 4100;
  return {
    seed,
    demoPort,
    enginePort,
    databaseUrl: env.BENCH_DATABASE_URL ?? 'postgresql://ztg:ztg-dev-only@localhost:5432/ztg',
    redisUrl: env.BENCH_REDIS_URL ?? 'redis://localhost:6379',
    allowedOrigins: [`http://localhost:${demoPort}`, `http://localhost:${enginePort}`],
    legit: { users: 300, groupSize: 30, mixed: true, durationMs: 60_000, thinkMs: [2_500, 5_000] },
    rejectionRounds: 10,
  };
}
