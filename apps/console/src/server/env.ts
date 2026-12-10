/** Every setting the console reads from the environment, checked once so a bad setup fails at boot. */
export interface ConsoleEnv {
  readonly NODE_ENV: 'development' | 'test' | 'production';
  readonly DATABASE_URL: string;
  /** Where the risk engine's internal API answers, e.g. `http://risk-engine:4000`. */
  readonly ENGINE_URL: string;
  /** The console's own key for `/internal/*`. It never reaches the browser. */
  readonly CONSOLE_KEY: string;
  /** A session with no activity for this long ends. */
  readonly SESSION_IDLE_MINUTES: number;
  /** A session ends this long after it began, active or not. */
  readonly SESSION_MAX_HOURS: number;
  readonly MIGRATIONS_DIR: string | undefined;
  /** The demo's attack lab. Only set where the demo API runs: without it the console shows no link to the lab. */
  readonly LAB_URL: string | undefined;
}

type Raw = Record<string, string | undefined>;

/** Reads the environment and throws one error listing every problem. An empty variable counts as unset. */
export function validateEnv(raw: Raw): ConsoleEnv {
  const problems: string[] = [];
  const text = (name: string): string | undefined => (raw[name] === undefined || raw[name] === '' ? undefined : raw[name]);
  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const value = text(name);
    if (value === undefined) return fallback;
    const n = Number(value);
    if (!/^\d+$/.test(value) || n < min || n > max) {
      problems.push(`${name} (must be an integer from ${min} to ${max})`);
      return fallback;
    }
    return n;
  };

  const nodeEnv = text('NODE_ENV') ?? 'development';
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') problems.push('NODE_ENV (must be development, test or production)');

  const databaseUrl = text('DATABASE_URL');
  if (!databaseUrl) problems.push('DATABASE_URL (required)');

  const engineUrl = text('ENGINE_URL');
  if (!engineUrl) problems.push('ENGINE_URL (required)');
  else {
    try {
      const url = new URL(engineUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') problems.push('ENGINE_URL (must be an http or https URL)');
    } catch {
      problems.push('ENGINE_URL (must be a valid URL)');
    }
  }

  const key = text('CONSOLE_KEY');
  if (!key || key.length < 8) problems.push('CONSOLE_KEY (required, at least 8 characters)');
  else if (nodeEnv === 'production' && key.length < 32) problems.push('CONSOLE_KEY (must have at least 32 characters in production)');

  const labUrl = text('LAB_URL');
  if (labUrl && !/^https?:\/\/[^\s]+$/.test(labUrl)) problems.push('LAB_URL (must be an http or https URL)');

  const env: ConsoleEnv = {
    NODE_ENV: nodeEnv as ConsoleEnv['NODE_ENV'],
    DATABASE_URL: databaseUrl ?? '',
    ENGINE_URL: (engineUrl ?? '').replace(/\/+$/, ''),
    CONSOLE_KEY: key ?? '',
    SESSION_IDLE_MINUTES: integer('SESSION_IDLE_MINUTES', 30, 1, 24 * 60),
    SESSION_MAX_HOURS: integer('SESSION_MAX_HOURS', 8, 1, 24 * 30),
    MIGRATIONS_DIR: text('MIGRATIONS_DIR'),
    LAB_URL: labUrl,
  };
  if (problems.length > 0) throw new Error(`Invalid environment: ${problems.join('; ')}`);
  return env;
}

let cached: ConsoleEnv | undefined;

/** The validated environment of this process. */
export function env(): ConsoleEnv {
  cached ??= validateEnv(process.env);
  return cached;
}
