import { describe, expect, it } from 'vitest';
import { tooltipBox } from './chart-tooltip.ts';

const VIEW = 720;

describe('tooltipBox', () => {
  it('sits centred above the mark, sized to its text', () => {
    const box = tooltipBox({ centerX: 360, top: 100, bottom: 130, text: 'Fri 03:00 · 14 incidents', viewWidth: VIEW });
    expect(box.x + box.width / 2).toBeCloseTo(360, 5);
    expect(box.y + box.height).toBeLessThan(100);
    expect(box.width).toBeGreaterThan(24 * 5);
  });

  it('stays inside the drawing at both edges', () => {
    const left = tooltipBox({ centerX: 4, top: 100, bottom: 130, text: 'Mon 00:00 · 1 incident', viewWidth: VIEW });
    const right = tooltipBox({ centerX: 716, top: 100, bottom: 130, text: 'Mon 00:00 · 1 incident', viewWidth: VIEW });
    expect(left.x).toBeGreaterThanOrEqual(0);
    expect(right.x + right.width).toBeLessThanOrEqual(VIEW);
  });

  it('drops below the mark when there is no room above it', () => {
    const box = tooltipBox({ centerX: 360, top: 10, bottom: 34, text: 'Sun 12:00 · 2 incidents', viewWidth: VIEW });
    expect(box.y).toBeGreaterThanOrEqual(34);
  });

  it('grows with longer text', () => {
    const short = tooltipBox({ centerX: 360, top: 100, bottom: 130, text: '9', viewWidth: VIEW });
    const long = tooltipBox({ centerX: 360, top: 100, bottom: 130, text: 'Wednesday 23:00 · 120 incidents', viewWidth: VIEW });
    expect(long.width).toBeGreaterThan(short.width);
  });
});
