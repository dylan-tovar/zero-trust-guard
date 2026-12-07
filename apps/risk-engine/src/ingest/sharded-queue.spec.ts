import { ShardedQueue } from './sharded-queue.js';

interface Item {
  key: string;
  n: number;
}
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('ShardedQueue', () => {
  it('runs items with the same key one at a time and in order', async () => {
    const order: number[] = [];
    let active = 0;
    let maxActive = 0;
    const q = new ShardedQueue<Item>({
      shards: 4,
      capacity: 100,
      keyOf: (i) => i.key,
      handle: async (i) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await tick();
        order.push(i.n);
        active -= 1;
      },
      onError: () => undefined,
    });
    expect(q.offer([1, 2, 3, 4, 5].map((n) => ({ key: 's_1', n })))).toBe(true);
    await q.close(1000);
    expect(order).toEqual([1, 2, 3, 4, 5]);
    expect(maxActive).toBe(1);
  });

  it('lets different keys run in parallel', async () => {
    let active = 0;
    let maxActive = 0;
    const q = new ShardedQueue<Item>({
      shards: 8,
      capacity: 100,
      keyOf: (i) => i.key,
      handle: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await tick();
        active -= 1;
      },
      onError: () => undefined,
    });
    q.offer(Array.from({ length: 16 }, (_, n) => ({ key: `s_${n}`, n })));
    await q.close(1000);
    expect(maxActive).toBeGreaterThan(1);
  });

  it('takes a whole batch or nothing when there is no room', async () => {
    const handled: number[] = [];
    const q = new ShardedQueue<Item>({
      shards: 1,
      capacity: 3,
      keyOf: (i) => i.key,
      handle: async (i) => {
        await tick();
        handled.push(i.n);
      },
      onError: () => undefined,
    });
    expect(q.offer([{ key: 'a', n: 1 }, { key: 'a', n: 2 }])).toBe(true);
    expect(q.offer([{ key: 'a', n: 3 }, { key: 'a', n: 4 }])).toBe(false);
    expect(q.size).toBe(2);
    await q.close(1000);
    expect(handled).toEqual([1, 2]);
  });

  it('reports a failing item and keeps going', async () => {
    const failed: number[] = [];
    const done: number[] = [];
    const q = new ShardedQueue<Item>({
      shards: 1,
      capacity: 10,
      keyOf: (i) => i.key,
      handle: async (i) => {
        if (i.n === 2) throw new Error('boom');
        done.push(i.n);
      },
      onError: (i) => failed.push(i.n),
    });
    q.offer([1, 2, 3].map((n) => ({ key: 'a', n })));
    await q.close(1000);
    expect([done, failed]).toEqual([[1, 3], [2]]);
  });

  it('stops accepting once closed and says how much it left behind on timeout', async () => {
    const q = new ShardedQueue<Item>({
      shards: 1,
      capacity: 10,
      keyOf: (i) => i.key,
      handle: () => new Promise(() => undefined), // never finishes
      onError: () => undefined,
    });
    q.offer([1, 2, 3].map((n) => ({ key: 'a', n })));
    expect(await q.close(20)).toBe(3);
    expect(q.offer([{ key: 'a', n: 4 }])).toBe(false);
  });
});
