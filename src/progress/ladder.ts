/**
 * Tier thresholds (plans/22). The base is Fibonacci rounded to even numbers: each step about ×1.6, so every tier takes
 * longer than the one before, and the ladder never ends. Milestones climb it step by step, achievements every other step.
 */

/** the first steps, then DECADE ×10, ×100… without end */
const HEAD = [1, 2, 3, 5, 8, 13, 20, 35, 55, 90];
const DECADE = [150, 250, 400, 650, 1000];
/** days in the game: calendar landmarks, then every year */
const CALENDAR = [3, 7, 14, 30, 60, 100, 180, 365, 500, 730, 1000];
const YEAR = 365;

export const LadderKind = {
  /** the rounded Fibonacci, every step */
  Steps: 'steps',
  /** every other step: 1, 3, 8, 20, 55, 150… */
  Sparse: 'sparse',
  Calendar: 'calendar',
  /** true Fibonacci from 3, for a record run: 3, 5, 8, 13, 21… */
  Fibonacci: 'fibonacci',
  /** 2, 3, 4…: each next one is several times as rare by itself */
  Count: 'count',
} as const;
export type LadderKind = (typeof LadderKind)[keyof typeof LadderKind];

export interface Ladder {
  kind: LadderKind;
  /** the steps' values are multiplied by it */
  scale: number;
}

function base(k: number): number {
  if (k < HEAD.length) return HEAD[k];
  const j = k - HEAD.length;
  return DECADE[j % DECADE.length] * 10 ** Math.floor(j / DECADE.length);
}

function fibonacci(k: number): number {
  let [a, b] = [3, 5];
  for (let i = 0; i < k; i++) [a, b] = [b, a + b];
  return a;
}

/** The value of tier `k` (0-based) on the ladder. */
export function tierValue(ladder: Ladder, k: number): number {
  switch (ladder.kind) {
    case LadderKind.Steps:
      return base(k) * ladder.scale;
    case LadderKind.Sparse:
      return base(2 * k) * ladder.scale;
    case LadderKind.Calendar:
      return k < CALENDAR.length ? CALENDAR[k] : YEAR * (k - CALENDAR.length + 3);
    case LadderKind.Fibonacci:
      return fibonacci(k);
    case LadderKind.Count:
      return k + 2;
  }
}

/** Tiers reached at `value`. */
export function tiersAt(ladder: Ladder, value: number): number {
  let k = 0;
  while (tierValue(ladder, k) <= value) k++;
  return k;
}
