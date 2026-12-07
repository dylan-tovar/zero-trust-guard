import { parseEventLine, type GuardEvent } from '../domain/event.js';

export interface BatchError {
  /** 1-based position among the non-blank lines. */
  readonly line: number;
  readonly error: string;
}

export interface ParsedBatch {
  readonly events: GuardEvent[];
  readonly invalid: BatchError[];
}

/** Splits an NDJSON body and validates each line on its own: one bad line never costs the others. */
export function parseBatch(body: string): ParsedBatch {
  const events: GuardEvent[] = [];
  const invalid: BatchError[] = [];
  let line = 0;
  for (const text of body.split('\n')) {
    const trimmed = text.endsWith('\r') ? text.slice(0, -1) : text;
    if (trimmed.trim() === '') continue;
    line += 1;
    const parsed = parseEventLine(trimmed);
    if (parsed.ok) events.push(parsed.event);
    else invalid.push({ line, error: parsed.error });
  }
  return { events, invalid };
}
