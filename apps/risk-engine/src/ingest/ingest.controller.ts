import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  PayloadTooLargeException,
  Post,
  Req,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../core/config/env.validation.js';
import { StatsService, type Counter } from '../engine/stats.service.js';
import { EngineKeyGuard } from './engine-key.guard.js';
import { IngestService, OverloadedError, type IngestResult } from './ingest.service.js';

/** Reads the request body as text, giving up as soon as it passes `maxBytes`. */
async function readBody(req: Request, maxBytes: number): Promise<string> {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) throw new PayloadTooLargeException();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) throw new PayloadTooLargeException();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

@Controller('v1')
@UseGuards(EngineKeyGuard)
export class IngestController {
  private readonly maxBytes: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly ingest: IngestService,
    private readonly stats: StatsService,
  ) {
    this.maxBytes = config.get('INGEST_MAX_BODY_BYTES', { infer: true });
  }

  /** One JSON event per line. Answers 202: the events are queued, not scored yet. */
  @Post('events')
  @HttpCode(HttpStatus.ACCEPTED)
  async events(@Req() req: Request): Promise<IngestResult> {
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/x-ndjson')) {
      throw new UnsupportedMediaTypeException('send application/x-ndjson');
    }
    try {
      return await this.ingest.ingest(await readBody(req, this.maxBytes));
    } catch (error) {
      if (error instanceof OverloadedError) {
        throw new HttpException({ error: 'overloaded', dropped: error.dropped }, HttpStatus.SERVICE_UNAVAILABLE, {
          // The SDK may retry, or count the batch as lost.
          cause: error,
        });
      }
      throw error;
    }
  }

  @Get('stats')
  @Header('cache-control', 'no-store')
  async counters(): Promise<Record<Counter, number>> {
    return this.stats.snapshot();
  }
}
