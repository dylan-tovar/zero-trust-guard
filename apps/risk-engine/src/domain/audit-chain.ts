import { createHash } from 'node:crypto';

/** What the first record points back to. */
export const GENESIS_PREV_HASH = '0'.repeat(64);

export interface AuditRecord {
  /** 1, 2, 3...: assigned by the single writer, without gaps. */
  readonly seq: number;
  /** ISO time with milliseconds. */
  readonly ts: string;
  readonly actor: string;
  readonly action: string;
  readonly content: unknown;
  readonly prevHash: string;
  readonly hash: string;
}

/** A hash copied outside PostgreSQL: the chain up to `seq` must still produce `hash`. */
export interface AnchorEntry {
  readonly seq: number;
  readonly hash: string;
  /** ISO time the copy was made. */
  readonly at: string;
}

/**
 * JSON with sorted keys and no whitespace, so the same value always produces
 * the same bytes whoever writes it and wherever it is stored.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('cannot canonicalize a non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => canonicalize(v === undefined ? null : v)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(',')}}`;
  }
  throw new Error(`cannot canonicalize a ${typeof value}`);
}

/** The part of a record that the hash covers (everything but the hashes themselves). */
export type AuditBody = Pick<AuditRecord, 'seq' | 'ts' | 'actor' | 'action' | 'content'>;

/** hash = SHA-256(prev_hash + canonical content of the record) */
export function computeHash(prevHash: string, body: AuditBody): string {
  const canonical = canonicalize({ seq: body.seq, ts: body.ts, actor: body.actor, action: body.action, content: body.content });
  return createHash('sha256').update(prevHash + canonical).digest('hex');
}

/** Turns any value into what PostgreSQL's `jsonb` will give back, so what is hashed is what is read later. */
export function normalizeContent(content: unknown): unknown {
  return JSON.parse(canonicalize(JSON.parse(JSON.stringify(content ?? null))));
}

export type ChainFailureKind =
  | 'gap'
  | 'bad_genesis'
  | 'broken_link'
  | 'bad_hash'
  | 'anchor_mismatch'
  | 'anchor_ahead';

export interface ChainFailure {
  readonly kind: ChainFailureKind;
  readonly seq: number;
  readonly message: string;
}

export interface ChainReport {
  readonly ok: boolean;
  readonly records: number;
  readonly anchors: number;
  readonly failures: readonly ChainFailure[];
}

/**
 * Walks a chain once, recomputing every hash, and checks it against the anchors.
 * Feed records in order with `push`, then call `finish`. It keeps a few counters,
 * not the records, so a long chain costs no memory.
 */
export class ChainVerifier {
  private expectedSeq = 1;
  private prevHash = GENESIS_PREV_HASH;
  private lastSeq = 0;
  private records = 0;
  private readonly failures: ChainFailure[] = [];
  private readonly anchorBySeq = new Map<number, AnchorEntry[]>();

  constructor(
    private readonly anchors: readonly AnchorEntry[],
    private readonly maxFailures = 10,
  ) {
    for (const a of anchors) this.anchorBySeq.set(a.seq, [...(this.anchorBySeq.get(a.seq) ?? []), a]);
  }

  private fail(kind: ChainFailureKind, seq: number, message: string): void {
    if (this.failures.length < this.maxFailures) this.failures.push({ kind, seq, message });
  }

  push(r: AuditRecord): void {
    this.records += 1;
    if (r.seq !== this.expectedSeq) {
      this.fail('gap', r.seq, `expected record ${this.expectedSeq}, found ${r.seq}`);
      this.expectedSeq = r.seq;
    }
    if (r.seq === 1 && r.prevHash !== GENESIS_PREV_HASH) this.fail('bad_genesis', r.seq, 'the first record does not start the chain');
    else if (r.seq !== 1 && r.prevHash !== this.prevHash) this.fail('broken_link', r.seq, 'prev_hash does not match the previous record');
    if (computeHash(r.prevHash, r) !== r.hash) this.fail('bad_hash', r.seq, 'the stored hash does not match the record');
    for (const a of this.anchorBySeq.get(r.seq) ?? []) {
      if (a.hash !== r.hash) this.fail('anchor_mismatch', r.seq, `the copy kept outside the database (taken ${a.at}) has another hash`);
    }
    this.prevHash = r.hash;
    this.lastSeq = r.seq;
    this.expectedSeq = r.seq + 1;
  }

  finish(): ChainReport {
    for (const a of this.anchors) {
      if (a.seq > this.lastSeq) this.fail('anchor_ahead', a.seq, `the copy outside the database knows record ${a.seq}, but the chain ends at ${this.lastSeq}`);
    }
    return { ok: this.failures.length === 0, records: this.records, anchors: this.anchors.length, failures: this.failures };
  }
}
