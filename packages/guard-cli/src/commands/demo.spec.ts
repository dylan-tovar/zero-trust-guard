import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { parse } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { runDemo, type DemoDeps, type DemoOptions } from './demo.js';

const PASSWORD = 'Correct-Horse-Battery-9';
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

interface Call {
  command: string;
  args: string[];
  input?: string;
}

async function harness(over: { failing?: (call: Call) => boolean; reuse?: string } = {}) {
  const dir = over.reuse ?? (await mkdtemp(join(tmpdir(), 'ztg-demo-')));
  if (!over.reuse) dirs.push(dir);
  const out: string[] = [];
  const calls: Call[] = [];
  const opened: string[] = [];
  const deps: DemoDeps = {
    log: (line) => out.push(line),
    error: (line) => out.push(line),
    exec: async (command, args, input) => {
      const call = { command, args: [...args], input };
      calls.push(call);
      return over.failing?.(call) ? 1 : 0;
    },
    randomPassword: () => PASSWORD,
    openUrl: async (url) => void opened.push(url),
  };
  const options = (extra: Partial<DemoOptions> = {}): DemoOptions => ({
    action: 'up',
    wipe: false,
    open: true,
    dir,
    registry: 'ghcr.io/dylan-tovar',
    tag: '9.9.9',
    ...extra,
  });
  return { dir, deps, out, calls, opened, options, text: () => stripVTControlCharacters(out.join('\n')) };
}

const compose = (calls: Call[]) => calls.filter((c) => c.args.includes('-p'));
const isUp = (c: Call) => c.args.includes('up');
const isOperator = (c: Call) => c.args.some((a) => a.endsWith('create-operator.ts'));

describe('demo up', () => {
  it('writes a compose file that pulls the versioned images and builds nothing', async () => {
    const h = await harness();
    expect(await runDemo(h.options(), h.deps)).toBe(0);
    const file = parse(await readFile(join(h.dir, 'docker-compose.yml'), 'utf8')) as {
      services: Record<string, { image: string; build?: unknown }>;
    };
    expect(file.services['demo-api']!.image).toBe('ghcr.io/dylan-tovar/ztg-demo-api:9.9.9');
    expect(file.services['risk-engine']!.image).toBe('ghcr.io/dylan-tovar/ztg-risk-engine:9.9.9');
    expect(file.services['console']!.image).toBe('ghcr.io/dylan-tovar/ztg-console:9.9.9');
    for (const service of Object.values(file.services)) expect(service.build).toBeUndefined();
    expect((await stat(join(h.dir, 'init.sql'))).isFile()).toBe(true);
  });

  it('publishes only the API and the console, on 127.0.0.1', async () => {
    const h = await harness();
    await runDemo(h.options(), h.deps);
    const file = parse(await readFile(join(h.dir, 'docker-compose.yml'), 'utf8')) as {
      services: Record<string, { ports?: string[] }>;
    };
    const published = Object.entries(file.services).flatMap(([name, s]) => (s.ports ?? []).map((p) => `${name} ${p}`));
    expect(published.sort()).toEqual(['console 127.0.0.1:3001:3001', 'demo-api 127.0.0.1:3000:3000']);
  });

  it('starts the stack, waits for health, then creates the operator with the password on stdin only', async () => {
    const h = await harness();
    await runDemo(h.options(), h.deps);
    const [up, operator] = [compose(h.calls).find(isUp)!, compose(h.calls).find(isOperator)!];
    expect(up.args).toEqual(expect.arrayContaining(['-f', join(h.dir, 'docker-compose.yml'), 'up', '-d', '--wait']));
    expect(h.calls.indexOf(up)).toBeLessThan(h.calls.indexOf(operator));
    expect(operator.args).toEqual(expect.arrayContaining(['exec', '-T', 'console', 'node', 'scripts/create-operator.ts', 'ana']));
    expect(operator.input).toBe(`${PASSWORD}\n`);
    expect(JSON.stringify(h.calls.map((c) => c.args))).not.toContain(PASSWORD);
  });

  it('prints the URLs, the user and the password, and opens the lab', async () => {
    const h = await harness();
    await runDemo(h.options(), h.deps);
    const text = h.text();
    expect(text).toContain('http://localhost:3000/lab');
    expect(text).toContain('http://localhost:3001');
    expect(text).toContain('ana');
    expect(text).toContain(PASSWORD);
    expect(h.opened).toEqual(['http://localhost:3000/lab']);
  });

  it('does not open a browser with open: false', async () => {
    const h = await harness();
    await runDemo(h.options({ open: false }), h.deps);
    expect(h.opened).toEqual([]);
  });

  it('on a rerun, resets the existing operator instead of failing', async () => {
    const h = await harness({ failing: (c) => isOperator(c) && !c.args.includes('--reset') });
    expect(await runDemo(h.options(), h.deps)).toBe(0);
    const operators = h.calls.filter(isOperator);
    expect(operators).toHaveLength(2);
    expect(operators[1]!.args).toContain('--reset');
    expect(operators[1]!.input).toBe(`${PASSWORD}\n`);
    expect(h.text()).toContain(PASSWORD);
  });

  it('fails with exit 1 and no password when the operator can be neither created nor reset', async () => {
    const h = await harness({ failing: isOperator });
    expect(await runDemo(h.options(), h.deps)).toBe(1);
    expect(h.text()).not.toContain(PASSWORD);
  });
});

describe('demo up: failures are explained', () => {
  it('Docker Compose missing: exit 1, nothing written, nothing started', async () => {
    const h = await harness({ failing: (c) => c.args.join(' ') === 'compose version' });
    expect(await runDemo(h.options(), h.deps)).toBe(1);
    expect(h.text()).toMatch(/Docker Compose/);
    expect(h.calls.some(isUp)).toBe(false);
    await expect(stat(join(h.dir, 'docker-compose.yml'))).rejects.toThrow();
  });

  it('Docker not running: exit 1 with a hint, nothing started', async () => {
    const h = await harness({ failing: (c) => c.args.join(' ') === 'info' });
    expect(await runDemo(h.options(), h.deps)).toBe(1);
    expect(h.text()).toMatch(/not running/i);
    expect(h.calls.some(isUp)).toBe(false);
  });

  it('a stack that does not become healthy: exit 1, says how to read the logs, no operator', async () => {
    const h = await harness({ failing: isUp });
    expect(await runDemo(h.options(), h.deps)).toBe(1);
    expect(h.text()).toMatch(/logs/);
    expect(h.calls.some(isOperator)).toBe(false);
  });
});

describe('demo down', () => {
  it('stops the stack and keeps the data', async () => {
    const h = await harness();
    await runDemo(h.options(), h.deps);
    h.calls.length = 0;
    expect(await runDemo(h.options({ action: 'down' }), h.deps)).toBe(0);
    const down = compose(h.calls).find((c) => c.args.includes('down'))!;
    expect(down.args).not.toContain('-v');
  });

  it('with wipe, also erases the data', async () => {
    const h = await harness();
    await runDemo(h.options(), h.deps);
    h.calls.length = 0;
    await runDemo(h.options({ action: 'down', wipe: true }), h.deps);
    expect(compose(h.calls).find((c) => c.args.includes('down'))!.args).toContain('-v');
  });

  it('with nothing started, says so and runs no docker command', async () => {
    const h = await harness();
    expect(await runDemo(h.options({ action: 'down' }), h.deps)).toBe(0);
    expect(h.text()).toMatch(/nothing to stop/i);
    expect(h.calls).toEqual([]);
  });
});
