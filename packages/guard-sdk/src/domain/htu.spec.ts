import { describe, expect, it } from 'vitest';
import { buildHtu } from './htu';

describe('buildHtu', () => {
  it.each([
    ['/orders/1', 'https://api.test/orders/1'],
    ['/orders/1?x=1&y=2', 'https://api.test/orders/1'],
    ['/orders/1#frag', 'https://api.test/orders/1'],
    ['/orders/1?x=1#frag', 'https://api.test/orders/1'],
    ['/', 'https://api.test/'],
    ['orders', 'https://api.test/orders'],
  ])('%s -> %s', (path, expected) => {
    expect(buildHtu('https://api.test', path)).toBe(expected);
  });
});
