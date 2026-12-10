import { describe, expect, it } from 'vitest';
import { hashSeed } from '@/core/rng';
import { ARCHETYPES, archetypeOf, DECK_FROM, isPlayable, makeShape, MAX_COLS, MAX_ROWS, MIN_ROWS, orbitOf, PHONE_ROWS, type Shape } from '@/gen/shapes';

/** Whether a piece at cell i of the shape could be in a line of three. */
function onLine(s: Shape, i: number): boolean {
  const [r, c] = [Math.floor(i / s.cols), i % s.cols];
  const at = (y: number, x: number): boolean => y >= 0 && y < s.rows && x >= 0 && x < s.cols && s.mask[y * s.cols + x] === 1;
  const across = (at(r, c - 1) && (at(r, c - 2) || at(r, c + 1))) || (at(r, c + 1) && at(r, c + 2));
  const down = (at(r - 1, c) && (at(r - 2, c) || at(r + 1, c))) || (at(r + 1, c) && at(r + 2, c));
  return across || down;
}

describe('shapes', () => {
  it('draws archetypes by weight, never one twice in a row, and keeps a named form away for a while', () => {
    for (const seed of [1, 2, 3, 12345]) {
      const names = Array.from({ length: 400 }, (_, m) => archetypeOf(seed, DECK_FROM + m));
      for (let m = 1; m < names.length; m++) {
        const back = names.slice(Math.max(0, m - names[m].rest), m);
        expect(back, `seed ${seed}, level ${DECK_FROM + m}`).not.toContain(names[m]);
      }
      // Generators carry most of the weight: they take more than half of the levels, templates still a good third.
      const generated = names.filter((a) => a.rest < 12).length / names.length;
      expect(generated).toBeGreaterThan(0.45);
      expect(generated).toBeLessThan(0.7);
      expect(new Set(names.map((a) => a.name)).size).toBe(ARCHETYPES.length);
    }
    expect(archetypeOf(7, 321)).toBe(archetypeOf(7, 321));
  });

  it('cuts playable boards that fit the screen and the telemetry, symmetric where they say so', () => {
    for (const a of ARCHETYPES) {
      for (let k = 0; k < 30; k++) {
        const pearls = k % 2 === 0;
        const rows = [MIN_ROWS, PHONE_ROWS, MAX_ROWS][k % 3];
        const s = makeShape(a, k % 3 === 0 ? 0 : 1, { pearls, outposts: 0, crates: false, rows }, { rng: hashSeed(k, 5) });
        const label = `${a.name} #${k}`;
        expect(s.cols, label).toBeLessThanOrEqual(MAX_COLS);
        expect(s.rows, label).toBeLessThanOrEqual(rows);
        expect(s.rows * s.cols, label).toBeLessThanOrEqual(99);
        // No edge row or column is all holes: the board takes no room on the screen it does not use.
        const rowUsed = (r: number): boolean => s.mask.slice(r * s.cols, (r + 1) * s.cols).some(Boolean);
        const colUsed = (c: number): boolean => s.mask.some((m, i) => m === 1 && i % s.cols === c);
        expect([rowUsed(0), rowUsed(s.rows - 1), colUsed(0), colUsed(s.cols - 1)], label).toEqual([true, true, true, true]);
        expect(isPlayable(s.mask, s.rows, s.cols, s.outposts), label).toBe(true);
        expect(s.outposts, label).toEqual([]);
        s.mask.forEach((m, i) => {
          for (const j of orbitOf(i, s.rows, s.cols, s.symmetry)) expect(s.mask[j], label).toBe(m);
        });
        if (!pearls) continue;
        // Every pearl exit, the lowest cell of a column, has a line of three across it.
        const at = (r: number, c: number): boolean => c >= 0 && c < s.cols && s.mask[r * s.cols + c] === 1;
        for (let c = 0; c < s.cols; c++) {
          let r = s.rows - 1;
          while (r >= 0 && !at(r, c)) r--;
          if (r < 0) continue;
          const across = (at(r, c - 1) && (at(r, c - 2) || at(r, c + 1))) || (at(r, c + 1) && at(r, c + 2));
          expect(across, `${label}, column ${c}`).toBe(true);
        }
      }
    }
  });

  it('holds outposts out of every line of three, apart from the board, on a row or a column a special sweeps, crates never over the board', () => {
    let boards = 0;
    for (const a of ARCHETYPES) {
      for (let k = 0; k < 20; k++) {
        const s = makeShape(a, 0.7, { pearls: false, outposts: 1 + (k % 3), crates: k % 2 === 0, rows: MAX_ROWS }, { rng: hashSeed(k, 31) });
        if (s.outposts.length === 0) continue;
        boards++;
        const label = `${s.archetype} #${k}`;
        expect(s.archetype.endsWith('+'), label).toBe(true);
        for (const i of s.outposts) {
          const [r, c] = [Math.floor(i / s.cols), i % s.cols];
          expect(s.mask[i], label).toBe(1);
          expect(onLine(s, i), label).toBe(false);
          const neighbors = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].filter(([y, x]) => y >= 0 && y < s.rows && x >= 0 && x < s.cols);
          for (const [y, x] of neighbors) {
            const j = y * s.cols + x;
            expect(s.mask[j] === 0 || s.outposts.includes(j), label).toBe(true);
          }
          const board = (j: number): boolean => s.mask[j] === 1 && !s.outposts.includes(j);
          const inRow = Array.from({ length: s.cols }, (_, x) => r * s.cols + x).filter(board).length;
          const inCol = Array.from({ length: s.rows }, (_, y) => y * s.cols + c).filter(board).length;
          expect(Math.max(inRow, inCol), label).toBeGreaterThanOrEqual(3);
          // A crate on an outpost over the board would stop the refill below it.
          if (k % 2 === 0) expect(s.mask.some((_, j) => board(j) && j > i && j % s.cols === c), label).toBe(false);
        }
        expect(isPlayable(s.mask, s.rows, s.cols, s.outposts), label).toBe(true);
      }
    }
    // Many forms leave room for outposts, fewer for crates, which keep off the board's columns.
    expect(boards).toBeGreaterThan(ARCHETYPES.length * 20 * 0.35);
  });

  it('cuts the boards most archetypes are named for', () => {
    const whole = ARCHETYPES.filter((a) => !['classic', 'open', 'tiny', 'tower', 'wide'].includes(a.name)).flatMap((a) =>
      Array.from({ length: 10 }, (_, k) => makeShape(a, 0.5, { pearls: false, outposts: 0, crates: false, rows: PHONE_ROWS }, { rng: hashSeed(k, 9) })).filter((s) => s.mask.every(Boolean)),
    );
    expect(whole.length).toBeLessThanOrEqual(5);
  });
});
