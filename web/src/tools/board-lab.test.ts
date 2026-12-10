/**
 * Board lab (plans/19): what the shapes give out, without bots, in a few seconds.
 *  - per archetype: boards that fell back to a full rectangle, free cells, holes, pieces, asymmetry, outposts;
 *  - per player: how much a level's board looks like one of the 20 before it (the overlap of their holes), and how often a form a player would name comes back within 20 levels.
 * Runs only with GF_LAB=1.
 */
import { describe, it } from 'vitest';
import { hashSeed } from '@/core/rng';
import { ARCHETYPES, archetypeOf, DECK_FROM, makeShape, PHONE_ROWS, type Shape } from '@/gen/shapes';

/** The board candidate 0 of a level gets: the shape path of the generator, without goals. */
const boardOf = (seed: number, n: number, craft: number): Shape =>
  makeShape(archetypeOf(seed, n), craft, { pearls: false, outposts: 0, crates: false, rows: PHONE_ROWS }, { rng: hashSeed(hashSeed(seed, n, 0), 11) });

const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Holes inside the board: hole regions that do not reach its border. */
function innerHoles(s: Shape): number {
  const seen = new Array<boolean>(s.mask.length).fill(false);
  let count = 0;
  for (let start = 0; start < s.mask.length; start++) {
    if (s.mask[start] === 1 || seen[start]) continue;
    let border = false;
    const stack = [start];
    seen[start] = true;
    while (stack.length) {
      const i = stack.pop()!;
      const [r, c] = [Math.floor(i / s.cols), i % s.cols];
      if (r === 0 || c === 0 || r === s.rows - 1 || c === s.cols - 1) border = true;
      for (const [y, x] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        const j = y * s.cols + x;
        if (y < 0 || y >= s.rows || x < 0 || x >= s.cols || s.mask[j] === 1 || seen[j]) continue;
        seen[j] = true;
        stack.push(j);
      }
    }
    if (!border) count++;
  }
  return count;
}

/** Share of cells whose mirror image differs: 0 for a mirror-symmetric board. */
function asymmetry(s: Shape): number {
  let differ = 0;
  s.mask.forEach((m, i) => {
    const [r, c] = [Math.floor(i / s.cols), i % s.cols];
    const turn = s.mask[(s.rows - 1 - r) * s.cols + s.cols - 1 - c];
    if (m !== s.mask[r * s.cols + s.cols - 1 - c] && m !== turn) differ++;
  });
  return differ / s.mask.length;
}

/**
 * How alike two boards look: the overlap (in both / in either) of their holes, the two centered on each other,
 * best over mirror, flip and turn. Outside a board's own frame counts as a hole of it. Two full boards of a size are alike.
 */
function likeness(a: Shape, b: Shape): number {
  let best = 0;
  for (const [fr, fc] of [[false, false], [false, true], [true, false], [true, true]]) {
    /** 1 = cell, 0 = hole, -1 = outside both frames */
    const at = (s: Shape, r: number, c: number, flipR: boolean, flipC: boolean): number => {
      const y = r - Math.floor((12 - s.rows) / 2);
      const x = c - Math.floor((8 - s.cols) / 2);
      if (y < 0 || y >= s.rows || x < 0 || x >= s.cols) return -1;
      return s.mask[(flipR ? s.rows - 1 - y : y) * s.cols + (flipC ? s.cols - 1 - x : x)];
    };
    let both = 0;
    let either = 0;
    for (let r = 0; r < 12; r++) {
      for (let c = 0; c < 8; c++) {
        const p = at(a, r, c, false, false);
        const q = at(b, r, c, fr, fc);
        if (p === -1 && q === -1) continue;
        const holeA = p !== 1;
        const holeB = q !== 1;
        if (holeA && holeB) both++;
        if (holeA || holeB) either++;
      }
    }
    best = Math.max(best, either === 0 ? 1 : both / either);
  }
  return best;
}

describe.runIf(process.env.GF_LAB)('board lab', () => {
  it('measures every archetype', () => {
    for (const a of ARCHETYPES) {
      const boards = Array.from({ length: 300 }, (_, k) => makeShape(a, [0, 0.5, 1][k % 3], { pearls: false, outposts: k % 2, crates: false, rows: PHONE_ROWS }, { rng: hashSeed(k, 4242) }));
      const fallback = boards.filter((s) => s.mask.every(Boolean)).length;
      const cells = boards.map((s) => s.mask.filter(Boolean).length);
      const holes = boards.map((s) => s.mask.filter((m) => m === 0).length / s.mask.length);
      const withOutposts = boards.filter((s, k) => k % 2 === 1 && s.outposts.length > 0).length;
      const unique = new Set(boards.map((s) => `${s.cols}:${s.mask.join('')}`)).size;
      console.log(`🧪 ${a.name.padEnd(10)} full ${round(fallback / 300)} cells ${round(mean(cells), 1)} holes ${round(mean(holes))} inner ${round(mean(boards.map(innerHoles)), 1)} asym ${round(mean(boards.map(asymmetry)))} outposts ${round(withOutposts / 150)} unique ${unique}/300`);
    }
  });

  it('measures how often a player meets a board like a recent one', () => {
    const levels = 300;
    const near: number[] = [];
    let alike = 0;
    let namedAgain = 0;
    let named = 0;
    const counts = new Map<string, number>();
    const cells: number[] = [];
    for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
      const boards: Shape[] = [];
      for (let n = DECK_FROM; n < DECK_FROM + levels; n++) {
        const s = boardOf(seed, n, 0.6);
        cells.push(s.mask.filter(Boolean).length);
        const base = s.archetype.replace(/[~+]/g, '');
        counts.set(base, (counts.get(base) ?? 0) + 1);
        const recent = boards.slice(-20);
        const best = Math.max(0, ...recent.map((b) => likeness(s, b)));
        near.push(best);
        if (best > 0.6) alike++;
        if (!['cave', 'silhouette', 'craters', 'blocks', 'lattice'].includes(base)) {
          named++;
          if (recent.some((b) => b.archetype.replace(/[~+]/g, '') === base)) namedAgain++;
        }
        boards.push(s);
      }
    }
    const total = near.length;
    console.log(`🔁 likeness to the closest of the last 20: mean ${round(mean(near))}; over 0.6 in ${round(alike / total)} of levels`);
    console.log(`📛 named forms back within 20 levels: ${round(namedAgain / Math.max(1, named))} of ${named}`);
    console.log(`📐 free cells mean ${round(mean(cells), 1)}`);
    console.log(`🎲 shares: ${[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${round(v / total)}`).join(', ')}`);
  });
});
