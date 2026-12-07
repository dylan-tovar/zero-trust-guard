import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { SDK_VERSION } from './version';

describe('SDK_VERSION', () => {
  it('is the version in package.json', () => {
    expect(SDK_VERSION).toBe(pkg.version);
  });
});
