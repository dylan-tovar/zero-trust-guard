import { Controller, Get, Header, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { IncidentRepository, type Incident, type IncidentAction } from '../adapters/postgres/incident.repository.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { optionalDate, optionalInt, optionalOneOf, optionalText } from './query.js';

const ACTIONS: readonly IncidentAction[] = ['penalize', 'block_session', 'block_ip', 'restrict_user'];
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface IncidentPage {
  readonly items: Incident[];
  /** Pass as `before` to read the next page; absent on the last one. */
  readonly nextBefore?: number;
}

@Controller('internal/incidents')
@UseGuards(ConsoleKeyGuard)
export class IncidentsController {
  constructor(private readonly incidents: IncidentRepository) {}

  /** Newest first. Filters: sid, ip, action, from, to. Pagination: `limit` and `before`. */
  @Get()
  @Header('cache-control', 'no-store')
  async list(@Query() query: Record<string, unknown>): Promise<IncidentPage> {
    const limit = optionalInt(query, 'limit', 1, MAX_LIMIT) ?? DEFAULT_LIMIT;
    const sid = optionalText(query, 'sid');
    const ip = optionalText(query, 'ip');
    const action = optionalOneOf(query, 'action', ACTIONS);
    const from = optionalDate(query, 'from');
    const to = optionalDate(query, 'to');
    const before = optionalInt(query, 'before', 1, Number.MAX_SAFE_INTEGER);
    // One extra row tells whether another page exists, without a second query.
    const rows = await this.incidents.list({
      ...(sid !== undefined && { sid }),
      ...(ip !== undefined && { ip }),
      ...(action !== undefined && { action }),
      ...(from !== undefined && { from }),
      ...(to !== undefined && { to }),
      ...(before !== undefined && { before }),
      limit: limit + 1,
    });
    const items = rows.slice(0, limit);
    return rows.length > limit ? { items, nextBefore: items[items.length - 1]!.id } : { items };
  }

  @Get(':id')
  @Header('cache-control', 'no-store')
  async one(@Param('id') raw: string): Promise<Incident> {
    const id = /^\d{1,15}$/.test(raw) ? Number(raw) : undefined;
    const incident = id === undefined ? undefined : await this.incidents.find(id);
    if (!incident) throw new NotFoundException();
    return incident;
  }
}
