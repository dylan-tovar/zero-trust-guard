import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { Policy } from '../domain/policy.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { PoliciesService } from './policies.service.js';
import { optionalInt } from './query.js';
import { parseWriteIntent } from './write-intent.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

@Controller('internal/policies')
@UseGuards(ConsoleKeyGuard)
export class PoliciesController {
  constructor(private readonly policies: PoliciesService) {}

  /** Versions, newest first: the first one is the active policy. Pagination: `limit` and `before` (a version). */
  @Get()
  @Header('cache-control', 'no-store')
  async list(@Query() query: Record<string, unknown>): Promise<{ items: Policy[]; nextBefore?: number }> {
    const limit = optionalInt(query, 'limit', 1, MAX_LIMIT) ?? DEFAULT_LIMIT;
    const before = optionalInt(query, 'before', 1, Number.MAX_SAFE_INTEGER);
    const rows = await this.policies.list({ ...(before !== undefined && { before }), limit: limit + 1 });
    const items = rows.slice(0, limit);
    return rows.length > limit ? { items, nextBefore: items[items.length - 1]!.version } : { items };
  }

  /** Publishes a new version. Body: `operator`, `reason`, `baseVersion` (the active one), `rules`, `thresholds`, `allowlist`. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async publish(@Body() body: unknown): Promise<Policy> {
    const intent = parseWriteIntent(body);
    const fields = body as Record<string, unknown>;
    const base = fields.baseVersion;
    if (typeof base !== 'number' || !Number.isInteger(base) || base < 1) throw new BadRequestException('baseVersion must be the active version');
    return this.policies.publish({ rules: fields.rules, thresholds: fields.thresholds, allowlist: fields.allowlist }, base, intent);
  }
}

@Controller('internal/allowlist')
@UseGuards(ConsoleKeyGuard)
export class AllowlistController {
  constructor(private readonly policies: PoliciesService) {}

  @Get()
  @Header('cache-control', 'no-store')
  allowlist(): Promise<{ version: number; ips: readonly string[] }> {
    return this.policies.allowlist();
  }

  /** Trusts an address. Body: `ip`, `operator`, `reason`. Publishes a new policy version. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  add(@Body() body: unknown): Promise<{ version: number; ips: readonly string[] }> {
    const intent = parseWriteIntent(body);
    const ip = (body as Record<string, unknown>).ip;
    if (typeof ip !== 'string') throw new BadRequestException('ip is required');
    return this.policies.addIp(ip, intent);
  }

  @Delete(':ip')
  remove(@Param('ip') ip: string, @Body() body: unknown): Promise<{ version: number; ips: readonly string[] }> {
    return this.policies.removeIp(ip, parseWriteIntent(body));
  }
}
