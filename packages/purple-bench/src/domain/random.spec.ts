import { describe, expect, it } from 'vitest';
import { createRandom } from './random.js';

const draw = (seed: number, label: string) => {
  const random = createRandom(seed, label);
  return [random.int(1, 100), random.int(1, 100), random.int(1, 100), ...random.shuffle([1, 2, 3, 4, 5])];
};

describe('createRandom', () => {
  it('repeats the sequence for the same seed and label', () => {
    expect(draw(7, 'legit')).toEqual(draw(7, 'legit'));
  });

  it('changes with the seed and with the label', () => {
    expect(draw(7, 'legit')).not.toEqual(draw(8, 'legit'));
    expect(draw(7, 'legit')).not.toEqual(draw(7, 'burst'));
  });

  it('stays inside the range, both ends included', () => {
    const random = createRandom(1, 'range');
    const values = new Set(Array.from({ length: 200 }, () => random.int(3, 5)));
    expect([...values].sort()).toEqual([3, 4, 5]);
  });
});
