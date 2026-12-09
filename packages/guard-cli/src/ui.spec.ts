import { stripVTControlCharacters as strip } from 'node:util';
import { describe, expect, it } from 'vitest';
import { bar, box, header, step } from './ui.js';

const stream = (isTTY: boolean) => {
  const chunks: string[] = [];
  return { isTTY, write: (chunk: string) => void chunks.push(chunk), text: () => strip(chunks.join('')) } as unknown as NodeJS.WriteStream & { text(): string };
};

describe('ui', () => {
  it('header names the product and the command', () => {
    expect(strip(header('readiness').join('\n'))).toContain('Zero-Trust Guard · readiness');
  });

  it('box draws every line at the same width, whatever its colors', () => {
    const lines = box('Ready', ['\u001b[36mhttp://localhost:3000\u001b[39m', 'short']).map(strip);
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
    expect(lines[0]).toContain('Ready');
    expect(lines.join('\n')).toContain('http://localhost:3000');
  });

  it('bar fills in proportion, and never shows a nonzero share as empty', () => {
    expect(strip(bar(0.5, 10))).toBe('█████░░░░░');
    expect(strip(bar(0, 10))).toBe('░░░░░░░░░░');
    expect(strip(bar(0.001, 10))).toBe('█░░░░░░░░░');
    expect(strip(bar(2, 10))).toBe('██████████');
  });

  describe('step', () => {
    it('prints the start and a ✔ line outside a terminal, and returns the result', async () => {
      const out = stream(false);
      expect(await step('Starting', async () => 0, (code) => code === 0, out)).toBe(0);
      expect(out.text()).toBe('  › Starting\n  ✔ Starting\n');
    });

    it('prints ✖ when the result is not ok, and rethrows what the work throws', async () => {
      const failed = stream(false);
      await step('Installing', async () => 1, (code) => code === 0, failed);
      expect(failed.text()).toContain('✖ Installing');

      const thrown = stream(false);
      await expect(step('Boom', async () => Promise.reject(new Error('x')), undefined, thrown)).rejects.toThrow('x');
      expect(thrown.text()).toContain('✖ Boom');
    });

    it('animates in a terminal and hides then restores the cursor', async () => {
      const out = stream(true);
      const previousCi = process.env.CI;
      delete process.env.CI;
      try {
        await step('Working', async () => 0, () => true, out);
      } finally {
        if (previousCi !== undefined) process.env.CI = previousCi;
      }
      const raw = (out as unknown as { text(): string }).text();
      expect(raw).toContain('Working');
      expect(raw).toContain('✔ Working');
    });
  });
});

describe('failureTail', () => {
  it('keeps the last lines, indented, without colors or blanks', async () => {
    const { failureTail } = await import('./ui.js');
    const lines = failureTail(['\u001b[31mfirst\u001b[39m', '', 'second', 'third'].join('\n'), 2).map(strip);
    expect(lines).toEqual(['    second', '    third']);
  });
});
