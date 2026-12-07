import 'reflect-metadata'; // class-transformer reads decorator metadata, also when this runs outside Nest
import { plainToInstance } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, Min, validateSync } from 'class-validator';

/** Every setting the demo reads from the environment. Validated once, at boot. */
export class Env {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: 'development' | 'test' | 'production' = 'development';

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty()
  REDIS_URL: string = 'redis://localhost:6379';

  @IsIn(['error', 'warn', 'info', 'debug'])
  LOG_LEVEL: 'error' | 'warn' | 'info' | 'debug' = 'info';

  /** Origin clients sign into `htu`. Behind a proxy this is the public one. No path, no trailing slash. */
  @Matches(/^https?:\/\/[^/?#\s]+$/, { message: 'PUBLIC_ORIGIN must be an origin such as https://api.example.com' })
  PUBLIC_ORIGIN: string = 'http://localhost:3000';

  @IsString()
  @IsNotEmpty()
  ACCESS_TOKEN_ISSUER: string = 'zero-trust-guard-demo';

  @IsString()
  @IsNotEmpty()
  ACCESS_TOKEN_AUDIENCE: string = 'demo-api';

  @IsInt()
  @Min(30)
  @Max(3600)
  ACCESS_TOKEN_TTL_SECONDS: number = 300;

  @IsInt()
  @Min(60)
  REFRESH_TOKEN_TTL_SECONDS: number = 604_800;

  /**
   * Private ES256 key (a JWK as JSON) that signs access tokens. Generate one
   * with `pnpm keys:generate`. Outside production a throwaway key is created
   * when this is empty; in production the app refuses to start without it.
   */
  @IsOptional()
  @IsString()
  ACCESS_TOKEN_PRIVATE_JWK?: string;

  /** Prepended to every Redis key the SDK writes, so one Redis can serve several apps (or test runs). */
  @IsString()
  REDIS_KEY_PREFIX: string = '';

  @IsIn(['observe', 'rate-limit', 'full'])
  ZERO_TRUST_MODE: 'observe' | 'rate-limit' | 'full' = 'full';

  /**
   * Where the SDK sends its events (`<url>/v1/events`) and the key that authenticates them. Both empty means no
   * engine: the SDK only logs, and `ZERO_TRUST_ON_ENGINE_DOWN` should stay `fail-open`.
   */
  @IsOptional()
  @IsString()
  ENGINE_URL?: string;

  @IsOptional()
  @IsString()
  ENGINE_KEY?: string;

  /**
   * What the SDK does when Redis or the risk engine cannot be checked. Without an engine there is no
   * heartbeat, and `fail-closed-sensitive` would answer 503 on every route with a minimum score.
   * Run it with the engine (`docker compose --profile full`) to see it in action.
   */
  @IsIn(['fail-closed-sensitive', 'fail-open'])
  ZERO_TRUST_ON_ENGINE_DOWN: 'fail-closed-sensitive' | 'fail-open' = 'fail-open';

  /** Requests per session per minute before the SDK answers 429. */
  @IsInt()
  @Min(1)
  RATE_LIMIT_PER_MINUTE: number = 100;

  /**
   * Boots the demo without the guard, only so purple-bench can measure the latency the SDK adds. The module list is
   * built before `.env` files are read, so it takes effect from the process environment only. Never in production.
   */
  @IsIn(['true', 'false'])
  ZERO_TRUST_DISABLED: 'true' | 'false' = 'false';

  /** Folder with the SQL migrations. Defaults to `./migrations` from the working directory. */
  @IsOptional()
  @IsString()
  MIGRATIONS_DIR?: string;
}

/** Fails fast with every problem listed, so a bad setup never reaches the first request. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { enableImplicitConversion: true });
  const problems = validateSync(env).map((e) => `${e.property} (${Object.values(e.constraints ?? {}).join(', ')})`);
  if (env.NODE_ENV === 'production' && env.ZERO_TRUST_DISABLED === 'true') {
    problems.push('ZERO_TRUST_DISABLED (the guard cannot be switched off in production)');
  }
  if (problems.length > 0) throw new Error(`Invalid environment: ${problems.join('; ')}`);
  return env;
}
