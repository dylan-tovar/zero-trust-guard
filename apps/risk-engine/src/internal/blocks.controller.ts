import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { Block, BlockKind } from '../adapters/postgres/block.repository.js';
import { optionalInt, optionalOneOf } from './query.js';
import { BlocksService, MAX_TTL_SECONDS, MIN_TTL_SECONDS, parseTarget } from './blocks.service.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { parseWriteIntent } from './write-intent.js';

const KINDS: readonly BlockKind[] = ['session', 'ip', 'user'];
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

@Controller('internal/blocks')
@UseGuards(ConsoleKeyGuard)
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  /** Blocks in force, newest first. Filters: kind. Pagination: `limit` and `before`. */
  @Get()
  @Header('cache-control', 'no-store')
  async list(@Query() query: Record<string, unknown>): Promise<{ items: Block[]; nextBefore?: number }> {
    const limit = optionalInt(query, 'limit', 1, MAX_LIMIT) ?? DEFAULT_LIMIT;
    const kind = optionalOneOf(query, 'kind', KINDS);
    const before = optionalInt(query, 'before', 1, Number.MAX_SAFE_INTEGER);
    const rows = await this.blocks.list({ ...(kind !== undefined && { kind }), ...(before !== undefined && { before }), limit: limit + 1 });
    const items = rows.slice(0, limit);
    return rows.length > limit ? { items, nextBefore: items[items.length - 1]!.id } : { items };
  }

  /** A manual block. Body: `kind`, `value`, `operator`, `reason` and, optionally, `ttlSeconds`. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async block(@Body() body: unknown): Promise<Block> {
    const intent = parseWriteIntent(body);
    const fields = body as Record<string, unknown>;
    const target = parseTarget(typeof fields.kind === 'string' ? fields.kind : '', typeof fields.value === 'string' ? fields.value : '');
    const ttl = fields.ttlSeconds;
    if (ttl !== undefined && (typeof ttl !== 'number' || !Number.isInteger(ttl) || ttl < MIN_TTL_SECONDS || ttl > MAX_TTL_SECONDS)) {
      throw new BadRequestException(`ttlSeconds must be an integer from ${MIN_TTL_SECONDS} to ${MAX_TTL_SECONDS}`);
    }
    return this.blocks.block(target, intent, ttl as number | undefined);
  }

  /** Lifts a block. Body: `operator` and `reason`. */
  @Delete(':kind/:value')
  async release(@Param('kind') kind: string, @Param('value') value: string, @Body() body: unknown): Promise<{ released: true }> {
    return this.blocks.release(parseTarget(kind, value), parseWriteIntent(body));
  }
}
