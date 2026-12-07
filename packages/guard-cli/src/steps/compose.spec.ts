import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { makeProject } from '../test-support/fixture.js';
import { COMPOSE_FILE, planCompose } from './compose.js';

describe('planCompose', () => {
  it('creates docker-compose.zero-trust.yml with Redis only (v0.1)', async () => {
    const root = await makeProject({});
    const a = await planCompose({ root, mode: 'observe' });
    expect(a.status).toBe('create');
    expect(a.path).toBe(join(root, COMPOSE_FILE));
    const doc = parse(a.after!) as { services: Record<string, { image: string; healthcheck: unknown; ports: string[] }> };
    expect(Object.keys(doc.services)).toEqual(['zero-trust-redis']);
    expect(doc.services['zero-trust-redis']!.image).toMatch(/^redis:/);
    expect(doc.services['zero-trust-redis']!.healthcheck).toBeDefined();
    expect(doc.services['zero-trust-redis']!.ports[0]).toContain('ZERO_TRUST_REDIS_PORT');
  });

  it('is the same in every mode and carries no secrets', async () => {
    const root = await makeProject({});
    const outputs = await Promise.all((['observe', 'rate-limit', 'full'] as const).map((mode) => planCompose({ root, mode })));
    expect(new Set(outputs.map((o) => o.after)).size).toBe(1);
    expect(outputs[0]!.after).not.toMatch(/password|secret|ENGINE_KEY/i);
  });

  it('never overwrites an existing file', async () => {
    const root = await makeProject({});
    await writeFile(join(root, COMPOSE_FILE), 'services: {}\n');
    const a = await planCompose({ root, mode: 'observe' });
    expect(a.status).toBe('skip');
    expect(a.after).toBeUndefined();
    expect(a.note).toMatch(/exists/);
  });

  const hasDocker = spawnSync('docker', ['compose', 'version']).status === 0;
  it.skipIf(!hasDocker)('is accepted by `docker compose config`', async () => {
    const root = await makeProject({});
    const a = await planCompose({ root, mode: 'observe' });
    await writeFile(a.path, a.after!);
    const res = spawnSync('docker', ['compose', '-f', a.path, 'config', '-q']);
    expect(res.stderr.toString()).toBe('');
    expect(res.status).toBe(0);
  });
});
