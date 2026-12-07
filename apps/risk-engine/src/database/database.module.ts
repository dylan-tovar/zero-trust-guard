import { Global, Module } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { Pool } from 'pg';
import type { Env } from '../core/config/env.validation.js';
import { DatabaseService, PG_POOL } from './database.service.js';

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [ConfigService, WINSTON_MODULE_NEST_PROVIDER],
      useFactory: (config: ConfigService<Env, true>, logger: LoggerService) => {
        const pool = new Pool({ connectionString: config.get('DATABASE_URL', { infer: true }) });
        // An idle client that dies must not crash the process.
        pool.on('error', (error) => logger.error({ message: 'idle postgres client error', error: error.message }));
        return pool;
      },
    },
    DatabaseService,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}
