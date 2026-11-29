import { describe, expect, it } from 'vitest';
import { type Ladder, LadderKind, tiersAt, tierValue } from '@/progress/ladder';

const first = (ladder: Ladder, n: number): number[] => Array.from({ length: n }, (_, k) => tierValue(ladder, k));

describe('ladders', () => {
  it.each([
    ['steps', { kind: LadderKind.Steps, scale: 1 }, [1, 2, 3, 5, 8, 13, 20, 35, 55, 90, 150, 250, 400, 650, 1000, 1500, 2500, 4000, 6500, 10000]],
    ['steps ×10', { kind: LadderKind.Steps, scale: 10 }, [10, 20, 30, 50, 80, 130, 200, 350, 550, 900, 1500]],
    ['sparse', { kind: LadderKind.Sparse, scale: 1 }, [1, 3, 8, 20, 55, 150, 400, 1000, 2500, 6500]],
    ['calendar', { kind: LadderKind.Calendar, scale: 1 }, [3, 7, 14, 30, 60, 100, 180, 365, 500, 730, 1000, 1095, 1460]],
    ['fibonacci', { kind: LadderKind.Fibonacci, scale: 1 }, [3, 5, 8, 13, 21, 34, 55]],
    ['count', { kind: LadderKind.Count, scale: 1 }, [2, 3, 4, 5]],
  ] as [string, Ladder, number[]][])('%s', (_, ladder, values) => {
    expect(first(ladder, values.length)).toEqual(values);
  });

  it('every step takes longer than the one before', () => {
    const values = first({ kind: LadderKind.Steps, scale: 1 }, 40);
    for (let k = 2; k < values.length; k++) expect(values[k] - values[k - 1]).toBeGreaterThanOrEqual(values[k - 1] - values[k - 2]);
  });

  it.each([
    [0, 0],
    [9, 0],
    [10, 1],
    [29, 2],
    [30, 3],
    [1_000_000, 25],
  ])('%i on the ×10 steps is %i tiers', (value, tiers) => {
    expect(tiersAt({ kind: LadderKind.Steps, scale: 10 }, value)).toBe(tiers);
  });
});
