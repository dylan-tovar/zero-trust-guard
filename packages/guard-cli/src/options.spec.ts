import { describe, expect, it } from 'vitest';
import { parseMode } from './options.js';

describe('parseMode', () => {
  it.each(['observe', 'rate-limit', 'full'])('accepts %s', (m) => expect(parseMode(m)).toBe(m));
  it.each(['enforce', 'FULL', ''])('rejects "%s"', (m) => expect(() => parseMode(m)).toThrow(/Invalid mode/));
});
