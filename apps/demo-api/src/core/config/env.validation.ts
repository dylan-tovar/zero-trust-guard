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

  /** Folder with the SQL migrations. Defaults to `./migrations` from the working directory. */
  @IsOptional()
  @IsString()
  MIGRATIONS_DIR?: string;
}

/** Fails fast with every problem listed, so a bad setup never reaches the first request. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { enableImplicitConversion: true });
  const errors = validateSync(env);
  if (errors.length > 0) {
    const details = errors
      .map((e) => `${e.property} (${Object.values(e.constraints ?? {}).join(', ')})`)
      .join('; ');
    throw new Error(`Invalid environment: ${details}`);
  }
  return env;
}
