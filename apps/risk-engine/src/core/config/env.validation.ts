import 'reflect-metadata'; // class-transformer reads decorator metadata, also when this runs outside Nest
import { plainToInstance } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, Max, Min, MinLength, validateSync } from 'class-validator';

/** Every setting the engine reads from the environment. Validated once, at boot. */
export class Env {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: 'development' | 'test' | 'production' = 'development';

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 4000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty()
  REDIS_URL: string = 'redis://localhost:6379';

  /** Same prefix the SDK uses: the engine writes the keys the SDK reads. */
  @IsString()
  REDIS_KEY_PREFIX: string = '';

  @IsIn(['error', 'warn', 'info', 'debug'])
  LOG_LEVEL: 'error' | 'warn' | 'info' | 'debug' = 'info';

  /** Shared secret the SDK sends to authenticate event batches. Production needs at least 32 characters. */
  @IsString()
  @MinLength(8)
  ENGINE_KEY!: string;

  /** Key the console uses on `/internal/*`. Different from `ENGINE_KEY`; without it the internal API refuses everyone. */
  @IsOptional()
  @IsString()
  @MinLength(8)
  CONSOLE_KEY?: string;

  /** Where blocked-session alerts go. Empty disables webhooks. */
  @IsOptional()
  @IsUrl({ require_tld: false, protocols: ['http', 'https'] })
  WEBHOOK_URL?: string;

  /** Signs the webhook body (HMAC-SHA256). Required when `WEBHOOK_URL` is set. */
  @IsOptional()
  @IsString()
  WEBHOOK_SECRET?: string;

  /** Tries per alert, the first one included. */
  @IsInt()
  @Min(1)
  @Max(10)
  WEBHOOK_MAX_ATTEMPTS: number = 4;

  @IsInt()
  @Min(100)
  WEBHOOK_TIMEOUT_MS: number = 5000;

  /** Wait before the first retry; each next one waits four times longer. */
  @IsInt()
  @Min(1)
  WEBHOOK_RETRY_BASE_MS: number = 1000;

  /** Append-only file that receives the audit chain's latest hash, outside PostgreSQL. */
  @IsString()
  @IsNotEmpty()
  AUDIT_ANCHOR_FILE: string = './data/audit-anchor.ndjson';

  @IsInt()
  @Min(1)
  AUDIT_ANCHOR_INTERVAL_SECONDS: number = 30;

  @IsInt()
  @Min(1)
  HEARTBEAT_INTERVAL_SECONDS: number = 5;

  /** Must be longer than the interval, or the key expires between beats. */
  @IsInt()
  @Min(2)
  HEARTBEAT_TTL_SECONDS: number = 15;

  /** Largest event batch accepted, in bytes. */
  @IsInt()
  @Min(1024)
  INGEST_MAX_BODY_BYTES: number = 1_048_576;

  /** Events waiting for the scorer. Beyond this the engine sheds load and counts what it dropped. */
  @IsInt()
  @Min(1)
  INGEST_QUEUE_SIZE: number = 10_000;

  /** Folder with the SQL migrations. Defaults to `./migrations` from the working directory. */
  @IsOptional()
  @IsString()
  MIGRATIONS_DIR?: string;
}

/** Fails fast with every problem listed, so a bad setup never reaches the first event. */
export function validateEnv(raw: Record<string, unknown>): Env {
  // An empty variable (as `env.example` ships them) means "not set".
  const cleaned = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''));
  const env = plainToInstance(Env, cleaned, { enableImplicitConversion: true });
  const errors = validateSync(env);
  const problems = errors.map((e) => `${e.property} (${Object.values(e.constraints ?? {}).join(', ')})`);
  if (env.NODE_ENV === 'production' && (env.ENGINE_KEY?.length ?? 0) < 32) {
    problems.push('ENGINE_KEY (must have at least 32 characters in production)');
  }
  if (env.CONSOLE_KEY && env.NODE_ENV === 'production' && env.CONSOLE_KEY.length < 32) {
    problems.push('CONSOLE_KEY (must have at least 32 characters in production)');
  }
  if (env.CONSOLE_KEY && env.CONSOLE_KEY === env.ENGINE_KEY) {
    problems.push('CONSOLE_KEY (must differ from ENGINE_KEY: the SDK must not reach the internal API)');
  }
  if (env.WEBHOOK_URL && !env.WEBHOOK_SECRET) problems.push('WEBHOOK_SECRET (required when WEBHOOK_URL is set)');
  if (env.HEARTBEAT_TTL_SECONDS <= env.HEARTBEAT_INTERVAL_SECONDS) {
    problems.push('HEARTBEAT_TTL_SECONDS (must be greater than HEARTBEAT_INTERVAL_SECONDS)');
  }
  if (problems.length > 0) throw new Error(`Invalid environment: ${problems.join('; ')}`);
  return env;
}
