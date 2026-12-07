import { appendFile, mkdir, open, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AnchorEntry } from '../domain/audit-chain.js';

/** Where the chain's latest hash is copied, outside PostgreSQL. */
export interface AuditAnchor {
  publish(entry: AnchorEntry): Promise<void>;
  /** Every copy ever made, oldest first. */
  entries(): Promise<AnchorEntry[]>;
}
export const AUDIT_ANCHOR = Symbol('AUDIT_ANCHOR');

export class AnchorUnreadableError extends Error {}

/**
 * Appends one JSON line per copy to a file. Mount the file on its own volume,
 * ideally append-only or write-once storage: someone who controls the
 * database but not this file cannot rewrite history without being noticed.
 */
export class FileAuditAnchor implements AuditAnchor {
  constructor(private readonly path: string) {}

  async publish(entry: AnchorEntry): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    // Make sure the line reached the disk before the engine believes the copy exists.
    const handle = await open(this.path, 'r+');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  async entries(): Promise<AnchorEntry[]> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const lines = text.split('\n');
    // A crash while appending can leave a last line without its newline: it was never confirmed, so it is ignored.
    if (lines.at(-1) !== '') lines.pop();
    const entries: AnchorEntry[] = [];
    for (const [i, line] of lines.entries()) {
      if (line === '') continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        throw new AnchorUnreadableError(`anchor file line ${i + 1} is not valid JSON`);
      }
      const e = parsed as Partial<AnchorEntry>;
      if (!Number.isInteger(e.seq) || typeof e.hash !== 'string' || !/^[0-9a-f]{64}$/.test(e.hash) || typeof e.at !== 'string') {
        throw new AnchorUnreadableError(`anchor file line ${i + 1} is not an anchor entry`);
      }
      entries.push({ seq: e.seq as number, hash: e.hash, at: e.at });
    }
    return entries;
  }
}
