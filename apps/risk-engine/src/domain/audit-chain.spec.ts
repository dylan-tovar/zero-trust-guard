import { ChainVerifier, GENESIS_PREV_HASH, canonicalize, computeHash, normalizeContent, type AnchorEntry, type AuditRecord } from './audit-chain.js';

function build(contents: unknown[]): AuditRecord[] {
  const records: AuditRecord[] = [];
  let prev = GENESIS_PREV_HASH;
  contents.forEach((content, i) => {
    const body = { seq: i + 1, ts: `2026-12-05T15:00:0${i}.000Z`, actor: 'engine', action: i === 0 ? 'genesis' : 'block_session', content };
    const hash = computeHash(prev, body);
    records.push({ ...body, prevHash: prev, hash });
    prev = hash;
  });
  return records;
}
const verify = (records: AuditRecord[], anchors: AnchorEntry[] = []) => {
  const v = new ChainVerifier(anchors);
  records.forEach((r) => v.push(r));
  return v.finish();
};
const anchorOf = (r: AuditRecord): AnchorEntry => ({ seq: r.seq, hash: r.hash, at: '2026-12-05T16:00:00.000Z' });

describe('canonicalize', () => {
  it('sorts keys at every depth and drops undefined', () => {
    expect(canonicalize({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: undefined } })).toBe('{"a":{"d":[3,{"x":2,"y":1}]},"b":1}');
  });
  it('gives the same bytes whatever the insertion order', () => {
    expect(canonicalize({ x: 1, y: 2 })).toBe(canonicalize({ y: 2, x: 1 }));
  });
  it('refuses values it cannot represent', () => {
    expect(() => canonicalize(Number.NaN)).toThrow();
    expect(() => canonicalize(1n)).toThrow();
  });
  it('normalizes a value to what jsonb would return', () => {
    expect(normalizeContent({ b: new Date('2026-12-05T15:00:00Z'), a: undefined, c: [1, undefined] })).toEqual({ b: '2026-12-05T15:00:00.000Z', c: [1, null] });
  });
});

describe('computeHash', () => {
  const body = { seq: 2, ts: '2026-12-05T15:00:01.000Z', actor: 'engine', action: 'block_session', content: { sid: 's_81' } };
  it('is SHA-256 over prev_hash and the canonical record, in hex', () => {
    expect(computeHash('a'.repeat(64), body)).toMatch(/^[0-9a-f]{64}$/);
    expect(computeHash('a'.repeat(64), body)).toBe(computeHash('a'.repeat(64), { ...body, content: { sid: 's_81' } }));
  });
  it('changes when anything it covers changes', () => {
    const base = computeHash('a'.repeat(64), body);
    expect(computeHash('b'.repeat(64), body)).not.toBe(base);
    for (const change of [{ seq: 3 }, { ts: '2026-12-05T15:00:02.000Z' }, { actor: 'console' }, { action: 'x' }, { content: { sid: 's_82' } }]) {
      expect(computeHash('a'.repeat(64), { ...body, ...change })).not.toBe(base);
    }
  });
});

describe('ChainVerifier', () => {
  const chain = () => build([{ message: 'start' }, { sid: 's_1', score: 10 }, { sid: 's_2', score: 5 }, { sid: 's_3', score: 0 }]);

  it('accepts an intact chain, with or without anchors', () => {
    const c = chain();
    expect(verify(c)).toMatchObject({ ok: true, records: 4, failures: [] });
    expect(verify(c, [anchorOf(c[1]!), anchorOf(c[3]!)])).toMatchObject({ ok: true, anchors: 2 });
  });

  it('accepts an empty chain', () => {
    expect(verify([])).toMatchObject({ ok: true, records: 0 });
  });

  it('detects an altered record, and names it', () => {
    const c = chain();
    c[1] = { ...c[1]!, content: { sid: 's_1', score: 90 } };
    expect(verify(c).failures).toEqual([expect.objectContaining({ kind: 'bad_hash', seq: 2 })]);
  });

  it('detects a deleted record', () => {
    const c = chain();
    c.splice(1, 1);
    const kinds = verify(c).failures.map((f) => f.kind);
    expect(kinds).toContain('gap');
    expect(kinds).toContain('broken_link');
  });

  it('detects reordered records', () => {
    const c = chain();
    [c[1], c[2]] = [c[2]!, c[1]!];
    expect(verify(c).ok).toBe(false);
  });

  it('detects a first record that does not start the chain', () => {
    const c = chain();
    c[0] = { ...c[0]!, prevHash: 'f'.repeat(64) };
    expect(verify(c).failures.map((f) => f.kind)).toContain('bad_genesis');
  });

  it('alteration breaks every later record, not only the altered one', () => {
    const c = chain();
    const altered = { ...c[0]!, content: { message: 'forged' } };
    // Recomputing only the altered record's own hash leaves the next link pointing at the old one.
    const fixed = { ...altered, hash: computeHash(altered.prevHash, altered) };
    const report = verify([fixed, ...c.slice(1)]);
    expect(report.failures.map((f) => [f.kind, f.seq])).toEqual([['broken_link', 2]]);
  });

  describe('with a copy kept outside the database', () => {
    it('detects a chain recomputed from the tampered record onward, which the chain alone cannot', () => {
      const original = chain();
      const anchors = [anchorOf(original[3]!)];
      // Whoever controls the database rewrites record 2 and recomputes every hash after it.
      const forged = build([original[0]!.content, { sid: 's_1', score: 90 }, original[2]!.content, original[3]!.content]);
      expect(verify(forged).ok).toBe(true); // internally consistent
      expect(verify(forged, anchors).failures).toEqual([expect.objectContaining({ kind: 'anchor_mismatch', seq: 4 })]);
    });

    it('detects records cut from the end', () => {
      const c = chain();
      const report = verify(c.slice(0, 2), [anchorOf(c[3]!)]);
      expect(report.failures).toEqual([expect.objectContaining({ kind: 'anchor_ahead', seq: 4 })]);
    });

    it('detects a chain emptied completely', () => {
      expect(verify([], [anchorOf(chain()[0]!)]).failures.map((f) => f.kind)).toEqual(['anchor_ahead']);
    });
  });

  it('stops listing after the limit, but still fails', () => {
    const v = new ChainVerifier([], 2);
    chain().forEach((r) => v.push({ ...r, hash: 'e'.repeat(64) }));
    const report = v.finish();
    expect([report.ok, report.failures.length]).toEqual([false, 2]);
  });
});
