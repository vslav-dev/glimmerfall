import { describe, expect, it } from 'vitest';
import { tension } from '@/gen/plan';

describe('tension', () => {
  it.each([
    { level: 1, want: 0, why: 'first levels' },
    { level: 4, want: 0, why: 'a mechanic intro' },
    { level: 6, want: 0, why: 'relief' },
    { level: 5, want: 1, why: 'hard, eased early' },
    { level: 317, want: 1, why: 'hard, drifted late' },
  ])('level $level is $want ($why)', ({ level, want }) => {
    expect(tension(level)).toBe(want);
  });

  it('rises through the normal levels of a cycle', () => {
    const steps = [25, 26, 27, 28, 29].map(tension);
    for (let k = 1; k < steps.length; k++) expect(steps[k]).toBeGreaterThan(steps[k - 1]);
    expect(steps[0]).toBeGreaterThan(0);
  });

  it('is the same for the same step at any stage', () => {
    expect(tension(27)).toBe(tension(327));
  });
});
