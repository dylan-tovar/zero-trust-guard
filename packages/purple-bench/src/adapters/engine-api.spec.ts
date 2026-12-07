import { describe, expect, it } from 'vitest';
import { settledStats } from './engine-api.js';

const reader = (...snapshots: Record<string, number>[]) => {
  let i = 0;
  return async () => snapshots[Math.min(i++, snapshots.length - 1)]!;
};

describe('settledStats', () => {
  it('waits until events stop arriving and every one was handled', async () => {
    const read = reader(
      { received: 0, processed: 0 },
      { received: 80, processed: 0 },
      { received: 80, processed: 79, duplicates: 1 },
    );
    await expect(settledStats(read, { pauseMs: 1, attempts: 10 })).resolves.toMatchObject({ received: 80, processed: 79 });
  });

  it('gives up with the last snapshot when the engine never catches up', async () => {
    await expect(settledStats(reader({ received: 5, processed: 1 }), { pauseMs: 1, attempts: 3 })).resolves.toEqual({ received: 5, processed: 1 });
  });
});
