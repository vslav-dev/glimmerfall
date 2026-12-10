import { hashSeed, pick, randInt, random, type RngHolder } from '@/core/rng';

/**
 * Board shapes (plans/16, 19): a level's archetype picks its size, its symmetry and the cut that carves its holes.
 * Players notice a board's overall form, not a notch here or there, so the archetypes differ in the large.
 * Two kinds of them: templates, forms with a name (a diamond, a heart, towers), and generators, whose every
 * board is its own (caves grown from noise, leaning silhouettes, craters, blocks, lattices).
 * Over any form a board may get scars, which break its symmetry in places, and outposts: cells no line of three
 * runs through, held out for the level's goals, that only specials reach.
 */

export const Symmetry = {
  None: 'none',
  /** left to right */
  Mirror: 'mirror',
  /** a half turn around the center */
  Turn: 'turn',
  /** left to right and top to bottom */
  Quad: 'quad',
} as const;
export type Symmetry = (typeof Symmetry)[keyof typeof Symmetry];

export interface Shape {
  /** the archetype's name, `~` when scars broke its symmetry, `+` with outposts */
  archetype: string;
  rows: number;
  cols: number;
  /** per cell, row-major: 1 = cell exists */
  mask: number[];
  symmetry: Symmetry;
  /** cells of the mask no line of three runs through: only specials clear them */
  outposts: number[];
}

/** The cells a layout treats as one: a cell and its images under the board's symmetry. */
export function orbitOf(i: number, rows: number, cols: number, symmetry: Symmetry): number[] {
  const r = Math.floor(i / cols);
  const c = i % cols;
  const mirror = r * cols + cols - 1 - c;
  const turn = (rows - 1 - r) * cols + cols - 1 - c;
  const flip = (rows - 1 - r) * cols + c;
  switch (symmetry) {
    case Symmetry.None:
      return [i];
    case Symmetry.Mirror:
      return [...new Set([i, mirror])];
    case Symmetry.Turn:
      return [...new Set([i, turn])];
    case Symmetry.Quad:
      return [...new Set([i, mirror, flip, turn])];
  }
}

/** Columns a board has at most (plans/25): a phone's cell is never under a seventh of its width. */
export const MAX_COLS = 7;
/** Rows a board may have: the screen's frame (plans/25) lies between these. */
export const MIN_ROWS = 8;
export const MAX_ROWS = 12;
/** The frame of the phones that play (telemetry, 360 CSS px wide): what the tools and tests draft for. */
export const PHONE_ROWS = 10;

/**
 * [cols, rows]. 6–7 columns (plans/25): the view draws 6 as wide as 7, so a cell's size on a screen stays put.
 * Big boards grow in height instead, up to 12 rows; the screen's frame crops the rows to what it holds.
 * At most 99 cells (telemetry packs a cell in 7 bits).
 */
type Size = readonly [number, number];
const STANDARD: Size[] = [[7, 8], [7, 9], [7, 9], [7, 10], [7, 10], [7, 11]];
const BIG: Size[] = [[7, 11], [7, 12], [7, 12]];
const TALL: Size[] = [[6, 9], [6, 10], [6, 11], [6, 12], [7, 11]];
const WIDE: Size[] = [[7, 6], [7, 7]];
const TINY: Size[] = [[6, 6], [6, 7], [7, 6]];
/** Sizes a generator draws from: every class but the tiny one, too small for holes of any size. */
const ANY_SIZE: Size[] = [...STANDARD, ...BIG, ...TALL, ...WIDE];

/** Whether the cell at (r, c) is a hole. */
type Hole = (r: number, c: number) => boolean;
/**
 * Draws one cut for a board; `depth` (0…1) is how deep it may go. Cuts look at the whole board:
 * the symmetry is laid over them afterwards. A cut that grows its board from noise draws the noise
 * symmetric itself, since laying a symmetry over noise only makes more holes.
 */
type Cut = (rows: number, cols: number, depth: number, h: RngHolder, symmetry: Symmetry) => Hole;

const edge = (x: number, size: number): number => Math.min(x, size - 1 - x);
const mid = (size: number): number => (size - 1) / 2;
/** -1 … 1 across the board */
const unit = (x: number, size: number): number => (x - mid(size)) / Math.max(1, mid(size));

const full: Cut = () => () => false;

/** Diagonal notches at some of the corners. */
const corners: Cut = (rows, cols, depth, h) => {
  const k = 1 + Math.round(depth * 2) + (rows * cols > 80 ? 1 : 0);
  const which = [0, 1, 2, 3].map(() => random(h) < 0.6);
  if (!which.some(Boolean)) which[randInt(h, 4)] = true;
  return (r, c) => which[(r < rows / 2 ? 0 : 2) + (c < cols / 2 ? 0 : 1)] && edge(r, rows) + edge(c, cols) < k;
};

/** Square bites out of the corners: a plus. */
const cross: Cut = (rows, cols, depth) => {
  const k = 1 + Math.round(depth * (Math.min(rows, cols) / 2 - 2.5));
  return (r, c) => edge(r, rows) < k && edge(c, cols) < k;
};

const diamond: Cut = (rows, cols, depth, h) => {
  const reach = 1.6 - 0.5 * depth + 0.1 * random(h);
  return (r, c) => Math.abs(unit(r, rows)) + Math.abs(unit(c, cols)) > reach;
};

const oval: Cut = (rows, cols, depth, h) => {
  const reach = 1.5 - 0.4 * depth + 0.1 * random(h);
  return (r, c) => unit(r, rows) ** 2 + unit(c, cols) ** 2 > reach ** 2;
};

/** A hole in the middle, sometimes off it. */
const donut: Cut = (rows, cols, depth, h) => {
  const cy = mid(rows) + (random(h) < 0.4 ? randInt(h, 3) - 1 : 0);
  const cx = mid(cols) + (random(h) < 0.4 ? randInt(h, 3) - 1 : 0);
  const ry = 0.8 + depth * 1.1 + 0.4 * random(h);
  const rx = 0.8 + depth * 1.1 + 0.4 * random(h);
  return (r, c) => ((r - cy) / ry) ** 2 + ((c - cx) / rx) ** 2 <= 1;
};

/** Narrow in the middle: rows pinched from both walls, or columns pinched from the top and the bottom. */
const hourglass: Cut = (rows, cols, depth, h) => {
  const waist = 1 - 0.55 * depth;
  const across = random(h) < 0.7;
  return (r, c) =>
    across
      ? Math.abs(unit(c, cols)) > waist + (1 - waist) * Math.abs(unit(r, rows)) + 0.12
      : Math.abs(unit(r, rows)) > waist + (1 - waist) * Math.abs(unit(c, cols)) + 0.12;
};

/** A gap from top to bottom, sometimes with a bridge across: two boards side by side. */
const split: Cut = (rows, cols, _depth, h) => {
  const at = 2 + randInt(h, Math.max(1, cols - 4));
  const bridge = random(h) < 0.5 ? 2 + randInt(h, Math.max(1, rows - 5)) : -9;
  return (r, c) => c === at && Math.abs(r - bridge) > 0;
};

/** A gap across the board: pieces fall through it from the upper board into the lower one. */
const band: Cut = (rows, cols, _depth, h) => {
  const at = 3 + randInt(h, Math.max(1, rows - 6));
  const margin = randInt(h, 2);
  return (r, c) => r === at && edge(c, cols) >= margin;
};

/** Gaps every few rows: floors stacked over each other. */
const floors: Cut = (rows, _cols, _depth, h) => {
  const every = pick(h, [4, 4, 5]);
  return (r) => r % every === every - 1 && r < rows - 2;
};

/** Gaps every few columns: towers side by side. */
const towers: Cut = (_rows, cols, _depth, h) => {
  const every = pick(h, [4, 4, 5]);
  return (_r, c) => c % every === every - 1 && c < cols - 2;
};

/** Every other or third column cut short at the bottom or the top. */
const teeth: Cut = (rows, cols, depth, h) => {
  const every = pick(h, [2, 3]);
  const phase = randInt(h, every);
  const deep = 1 + Math.round(depth);
  const bottom = random(h) < 0.5;
  // Counted from the nearer wall: a mirror over the teeth keeps them, where on an even width it filled the gaps between.
  return (r, c) => edge(c, cols) % every === phase && (bottom ? rows - 1 - r : r) < deep;
};

/** Rows shifted step by step: a parallelogram, leaning one way or the other. */
const slant: Cut = (rows, cols, depth, h) => {
  const shift = 1 + Math.round(depth * 2);
  const left = random(h) < 0.5;
  return (r, c) => {
    const off = Math.round((shift * (left ? r : rows - 1 - r)) / (rows - 1));
    return c < off || c > cols - 1 - shift + off;
  };
};

/** A corner sliced off along a diagonal, sometimes the opposite one too. */
const stairs: Cut = (rows, cols, depth, h) => {
  const cut = 0.25 + 0.35 * depth;
  const both = random(h) < 0.5;
  const flip = random(h) < 0.5;
  return (r, c) => {
    const x = flip ? cols - 1 - c : c;
    const along = r / (rows - 1) + x / (cols - 1);
    return along < cut || (both && along > 2 - cut);
  };
};

/** Single holes on a lattice. */
const cheese: Cut = (_rows, _cols, depth, h) => {
  const every = depth > 0.6 ? 3 : pick(h, [3, 4]);
  const [pr, pc] = [randInt(h, every), randInt(h, every)];
  const stagger = random(h) < 0.5;
  return (r, c) => r % every === pr && (c + (stagger && Math.floor(r / every) % 2 === 1 ? 2 : 0)) % every === pc;
};

/** An opening under the board: it stands on legs. */
const arch: Cut = (rows, cols, depth, h) => {
  const tall = 2 + Math.round(depth);
  const half = 1 + Math.round(depth * 0.6 * random(h));
  const at = mid(cols) + (random(h) < 0.3 ? randInt(h, 3) - 1 : 0);
  // The walls stay legs: an opening off the middle, mirrored, would otherwise span a narrow board.
  return (r, c) => rows - 1 - r < tall && Math.abs(c - at) <= half && edge(c, cols) > 0;
};

/** Two lobes on top, a point below. */
const heart: Cut = (rows, cols) => (r, c) => {
  const x = Math.abs(unit(c, cols));
  const y = unit(r, rows);
  return (y > 0.05 && x > 1.05 - y) || (r === 0 && (x < 0.3 || x > 0.75)) || (r === 1 && x > 0.9);
};

/** A few random rectangles knocked out. */
const bites: Cut = (rows, cols, depth, h) => {
  const holes = Array.from({ length: 2 + Math.round(depth * 2) }, () => {
    const w = 1 + randInt(h, 3);
    const t = 1 + randInt(h, 2);
    return [randInt(h, rows - t + 1), randInt(h, cols - w + 1), t, w];
  });
  return (r, c) => holes.some(([y, x, t, w]) => r >= y && r < y + t && c >= x && c < x + w);
};

// ---------- generators: every board its own ----------

/**
 * Grown from noise: a random value per cell (one per orbit, so the noise is symmetric), blurred over 3×3 blocks
 * a few times, and the lowest values become holes, as many as the cut wants. One blur leaves many small holes
 * scattered about, more blurs merge them into a few big rounded ones. The rim is pushed up (straight walls)
 * or down (ragged walls) a little.
 */
const cave: Cut = (rows, cols, depth, h, symmetry) => {
  let field = new Array<number>(rows * cols).fill(-1);
  for (let i = 0; i < field.length; i++) {
    if (field[i] !== -1) continue;
    const v = random(h);
    for (const j of orbitOf(i, rows, cols, symmetry)) field[j] = v;
  }
  const blurs = 1 + randInt(h, 3);
  for (let pass = 0; pass < blurs; pass++) {
    field = field.map((_, i) => {
      const [r, c] = [Math.floor(i / cols), i % cols];
      let sum = 0;
      let count = 0;
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
        for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) {
          sum += field[y * cols + x];
          count++;
        }
      }
      return sum / count;
    });
  }
  const rim = (2 * random(h) - 1) * 0.08;
  field = field.map((v, i) => v + rim / (1 + Math.min(edge(Math.floor(i / cols), rows), edge(i % cols, cols))));
  const share = 0.08 + 0.27 * depth * (0.4 + 0.6 * random(h));
  const cutoff = [...field].sort((a, b) => a - b)[Math.floor(share * field.length)];
  return (r, c) => field[r * cols + c] < cutoff;
};

/**
 * Each row's left and right walls walk at random, with a lean the whole board follows: leaning towers,
 * vases, wedges, ragged outlines. Walls that run into the board's edge pinch the board against it.
 */
const silhouette: Cut = (rows, cols, depth, h) => {
  const lean = (2 * random(h) - 1) * (0.15 + 0.35 * depth);
  const wobble = 0.3 + 0.6 * depth;
  let left = 1.5 * random(h);
  let right = cols - 1 - 1.5 * random(h);
  const walls = Array.from({ length: rows }, () => {
    left = Math.min(cols - 3, Math.max(0, left + lean + (2 * random(h) - 1) * wobble));
    right = Math.min(cols - 1, Math.max(left + 2, right + lean + (2 * random(h) - 1) * wobble));
    return [Math.round(left), Math.round(right)];
  });
  return (r, c) => c < walls[r][0] || c > walls[r][1];
};

/** Round holes of any size anywhere, edges included; now and then one giant crater takes a third of the board. */
const craters: Cut = (rows, cols, depth, h) => {
  const giant = random(h) < 0.3;
  const count = giant ? 1 + randInt(h, 2) : 1 + randInt(h, 2 + Math.round(depth * 2));
  const holes = Array.from({ length: count }, (_, k) => {
    const big = giant && k === 0;
    const ry = big ? rows * (0.2 + 0.12 * random(h)) : 0.6 + random(h) * (0.6 + 1.4 * depth);
    const rx = big ? cols * (0.2 + 0.12 * random(h)) : 0.6 + random(h) * (0.6 + 1.4 * depth);
    return [random(h) * rows - 0.5, random(h) * cols - 0.5, ry, rx];
  });
  return (r, c) => holes.some(([cy, cx, ry, rx]) => ((r - cy) / ry) ** 2 + ((c - cx) / rx) ** 2 <= 1);
};

/**
 * Rectangles bitten out of the walls, the corners or the middle of an edge: L, T, U, C, Z and S boards, steps.
 * Unlike the corner notches of a template, they come in any size and anywhere along the walls.
 */
const blocks: Cut = (rows, cols, depth, h) => {
  const bites = Array.from({ length: 1 + randInt(h, 2 + Math.round(depth)) }, () => {
    const w = 1 + randInt(h, Math.ceil(cols / 2));
    const t = 2 + randInt(h, Math.ceil(rows / 2) - 1);
    const side = randInt(h, 3);
    const x = side === 0 ? 0 : side === 1 ? cols - w : randInt(h, cols - w + 1);
    // A bite in the middle of the top or the bottom edge, or anywhere down a side wall.
    const y = side === 2 ? (random(h) < 0.5 ? 0 : rows - t) : randInt(h, rows - t + 1);
    return [y, x, t, w];
  });
  return (r, c) => bites.some(([y, x, t, w]) => r >= y && r < y + t && c >= x && c < x + w);
};

/** Beams of whole rows and whole columns, one or two cells thick, every few cells: a grid with holes between. */
const lattice: Cut = (_rows, _cols, _depth, h) => {
  const beam = (): ((x: number) => boolean) => {
    const [every, thick] = pick(h, [[3, 1], [3, 2], [4, 2], [2, 1]] as const);
    const phase = randInt(h, every);
    return (x) => (x + phase) % every < thick;
  };
  const row = beam();
  const col = beam();
  return (r, c) => !row(r) && !col(c);
};

export interface Archetype {
  name: string;
  /** how often it comes, against the others' weights */
  weight: number;
  /** levels before it may come again */
  rest: number;
  sizes: Size[];
  symmetries: Symmetry[];
  cut: Cut;
}

/** Cuts a wild or a stitched board draws from. */
const ANY_CUT: Cut[] = [corners, cross, diamond, oval, donut, hourglass, split, band, teeth, slant, stairs, cheese, arch, bites, cave, craters];

const oneOf =
  (...cuts: Cut[]): Cut =>
  (rows, cols, depth, h, symmetry) =>
    pick(h, cuts)(rows, cols, depth, h, symmetry);

/** Two cuts over each other: nothing about it is planned. */
const wild: Cut = (rows, cols, depth, h, symmetry) => {
  const a = pick(h, ANY_CUT)(rows, cols, depth, h, symmetry);
  const b = pick(h, ANY_CUT)(rows, cols, depth * 0.7, h, symmetry);
  return (r, c) => a(r, c) || b(r, c);
};

/** The left half of one board beside the right half of another. */
const stitch: Cut = (rows, cols, depth, h, symmetry) => {
  const a = pick(h, ANY_CUT)(rows, cols, depth, h, symmetry);
  const b = pick(h, ANY_CUT)(rows, cols, depth, h, symmetry);
  return (r, c) => (c < cols / 2 ? a(r, c) : b(r, c));
};

const { None, Mirror, Turn, Quad } = Symmetry;
/** A template a player would recognize stays away this long; a generator's boards differ every time. */
const TEMPLATE_REST = 12;
const GENERATOR_REST = 2;
const template = (name: string, sizes: Size[], symmetries: Symmetry[], cut: Cut, weight = 1): Archetype => ({ name, weight, rest: TEMPLATE_REST, sizes, symmetries, cut });
const generator = (name: string, weight: number, symmetries: Symmetry[], cut: Cut): Archetype => ({ name, weight, rest: GENERATOR_REST, sizes: ANY_SIZE, symmetries, cut });

/**
 * Templates take about two levels in five, generators the rest (plans/19). The plain everyday board is a template
 * like the others, weighted up: a calm level now and then is part of the variety.
 */
export const ARCHETYPES: Archetype[] = [
  template('classic', STANDARD, [Mirror], oneOf(full, corners, corners), 3),
  template('open', BIG, [Mirror], oneOf(full, full, corners)),
  template('tiny', TINY, [Mirror, None], oneOf(full, full, corners)),
  template('tower', TALL, [Mirror, Turn], oneOf(full, corners, teeth, floors)),
  template('wide', WIDE, [Mirror], oneOf(full, teeth, arch)),
  template('diamond', [...STANDARD, ...BIG], [Quad], diamond),
  template('oval', [...STANDARD, ...BIG], [Quad], oval),
  template('donut', [...STANDARD, ...BIG], [Quad, Turn, Mirror], donut),
  template('cross', [...STANDARD, ...BIG], [Quad], cross),
  template('hourglass', [...STANDARD, ...BIG, ...TALL], [Quad], hourglass),
  template('twins', [...STANDARD, ...BIG, ...WIDE], [Mirror, None], split),
  template('floors', [...STANDARD, ...BIG, ...TALL], [Mirror, Turn], oneOf(floors, band)),
  template('towers', [...STANDARD, ...BIG, ...WIDE], [Mirror, None], towers),
  template('skew', [...STANDARD, ...BIG], [Turn, None], slant),
  template('stairs', [...STANDARD, ...BIG], [Turn, None, Mirror], stairs),
  template('cheese', [...STANDARD, ...BIG], [Quad, Turn, None], cheese),
  template('arch', [...STANDARD, ...BIG, ...WIDE], [Mirror], arch),
  template('heart', [[7, 9], [7, 10], [7, 11]], [Mirror], heart),
  template('wild', ANY_SIZE, [None], wild, 2),
  template('stitch', [...STANDARD, ...BIG], [None], stitch),
  generator('cave', 8, [None, None, Mirror, Turn, Quad], cave),
  generator('silhouette', 6, [None, None, None, Mirror, Turn], silhouette),
  generator('craters', 6, [None, None, Mirror, Turn, Quad], craters),
  generator('blocks', 5, [None, None, Mirror, Turn], blocks),
  generator('lattice', 3, [None, Mirror, Quad], lattice),
];

/** The plain board of the shared levels and of a new mechanic's lesson. */
export const PLAIN = 'plain';
/** Levels before this one share the plain board. */
export const DECK_FROM = 6;

/**
 * The archetype of a level: drawn by weight from the player's seed, skipping any archetype still resting from
 * its last level. Walks the player's levels from the first drawn one, so it holds no state: a few microseconds a level.
 */
export function archetypeOf(seed: number, n: number): Archetype {
  const last = new Map<Archetype, number>();
  let current = ARCHETYPES[0];
  for (let m = DECK_FROM; m <= n; m++) {
    const h: RngHolder = { rng: hashSeed(seed, m, 0x5ad) };
    const ready = ARCHETYPES.filter((a) => m - (last.get(a) ?? -Infinity) > a.rest);
    current = weighted(h, ready);
    last.set(current, m);
  }
  return current;
}

function weighted(h: RngHolder, archetypes: Archetype[]): Archetype {
  let roll = random(h) * archetypes.reduce((sum, a) => sum + a.weight, 0);
  for (const a of archetypes) {
    roll -= a.weight;
    if (roll < 0) return a;
  }
  return archetypes[archetypes.length - 1];
}

/** Most of a board that may be holes. */
const MAX_HOLES = 0.45;
const MIN_CELLS = 30;
/** Cells a piece of the board cut off from the rest needs at least, to play on its own. */
const MIN_PART = 8;
/** A board cropped narrower than this is a strip on the screen, not a form. */
const MIN_COLS = 5;
const TRIES = 20;
/** Share of symmetric boards that get scars: a few bites and bumps on one side only. */
const SCARRED = 0.3;

export interface ShapeOptions {
  /** the board's pearl exits are trimmed until each has a line of three across it */
  pearls: boolean;
  /** outposts wanted for the level's goals: 0 for none */
  outposts: number;
  /** the outposts will hold crates: none over a cell of the board, whose refill a crate there would stop */
  crates: boolean;
  /** rows the screen holds (plans/25): a taller size is cropped to them */
  rows: number;
}

/**
 * A board of the archetype. `craft` (0 random taps … 1 planning) sets how deep its cuts go: random tappers
 * get the same forms, opened up. A shape that fails every check falls back to the full board of its size.
 */
export function makeShape(archetype: Archetype, craft: number, opts: ShapeOptions, h: RngHolder): Shape {
  const [cols, tall] = pick(h, archetype.sizes);
  const rows = Math.min(tall, opts.rows);
  let symmetry = pick(h, archetype.symmetries);
  let depth = (0.55 + 0.45 * craft) * (0.75 + 0.25 * random(h));
  const scarred = symmetry !== Symmetry.None && random(h) < SCARRED;
  if (scarred) symmetry = Symmetry.None;
  for (let attempt = 0; attempt < TRIES; attempt++, depth *= 0.9) {
    // A scarred board is cut symmetric first; its symmetry goes with the scars.
    const symmetric = scarred ? pick(h, archetype.symmetries.filter((s) => s !== Symmetry.None)) : symmetry;
    const hole = archetype.cut(rows, cols, depth, h, symmetric);
    const raw = Array.from({ length: rows * cols }, (_, i) => (hole(Math.floor(i / cols), i % cols) ? 0 : 1));
    // The symmetry laid over the cut: a hole anywhere in an orbit opens the whole orbit, so no cut is lost.
    let mask: number[] = raw.map((_, i) => (orbitOf(i, rows, cols, symmetric).every((j) => raw[j] === 1) ? 1 : 0));
    if (scarred) mask = scar(mask, rows, cols, h);
    mask = prune(mask, rows, cols, symmetry, opts.pearls);
    if (!isPlayable(mask, rows, cols, [])) continue;
    const outposts = opts.outposts > 0 ? addOutposts(mask, rows, cols, symmetry, opts.outposts, opts.crates, h) : [];
    const name = archetype.name + (scarred ? '~' : '') + (outposts.length > 0 ? '+' : '');
    const shape = crop({ archetype: name, rows, cols, mask, symmetry, outposts });
    if (shape.cols >= MIN_COLS) return shape;
  }
  return { archetype: archetype.name, rows, cols, mask: new Array<number>(rows * cols).fill(1), symmetry, outposts: [] };
}

/** Bites out of the board's edge and bumps onto it, one side only: the form stays, its symmetry breaks in places. */
function scar(mask: number[], rows: number, cols: number, h: RngHolder): number[] {
  const result = [...mask];
  const at = (r: number, c: number): number => (r >= 0 && r < rows && c >= 0 && c < cols ? result[r * cols + c] : 0);
  for (let k = 1 + randInt(h, 3); k > 0; k--) {
    // A cell on the edge of the board: a cell with a hole or the board's border beside it.
    const rims = result.flatMap((m, i) => {
      const [r, c] = [Math.floor(i / cols), i % cols];
      return m === 1 && [at(r - 1, c), at(r + 1, c), at(r, c - 1), at(r, c + 1)].includes(0) ? [i] : [];
    });
    if (rims.length === 0) break;
    const center = pick(h, rims);
    const [cy, cx] = [Math.floor(center / cols), center % cols];
    const radius = 0.8 + random(h) * 1.2;
    const value = random(h) < 0.5 ? 0 : 1;
    for (let i = 0; i < result.length; i++) {
      if (Math.hypot(Math.floor(i / cols) - cy, (i % cols) - cx) <= radius) result[i] = value;
    }
  }
  return result;
}

/**
 * Outposts: holes turned into cells that no line of three runs through and that touch no cell of the board,
 * so neither a match nor a match beside them reaches them. A line special does, along a row or a column the board
 * fills at least three cells of. Picked whole orbits at a time, `wanted` cells or a few more.
 * For crates, never above a cell of the board: a crate there would stop the refill of the cells below it.
 * Spots that specials pass often come first: full rows and columns, board cells on the diagonals (a bomb's reach).
 */
function addOutposts(mask: number[], rows: number, cols: number, symmetry: Symmetry, wanted: number, crates: boolean, h: RngHolder): number[] {
  const at = (y: number, x: number): number => (y >= 0 && y < rows && x >= 0 && x < cols ? mask[y * cols + x] : 0);
  const inRow = (r: number): number => mask.slice(r * cols, (r + 1) * cols).filter(Boolean).length;
  const inCol = (c: number): number => mask.filter((m, i) => m === 1 && i % cols === c).length;
  const fits = (i: number): boolean => {
    const [r, c] = [Math.floor(i / cols), i % cols];
    const touches = at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1) > 0;
    const above = crates && mask.some((m, j) => m === 1 && j > i && j % cols === c);
    return mask[i] === 0 && !touches && !above && (inRow(r) >= 3 || inCol(c) >= 3);
  };
  const reach = (i: number): number => {
    const [r, c] = [Math.floor(i / cols), i % cols];
    const diagonal = at(r - 1, c - 1) + at(r - 1, c + 1) + at(r + 1, c - 1) + at(r + 1, c + 1);
    return (inRow(r) + inCol(c)) / 2 + 2 * diagonal + 3 * random(h);
  };
  const board = [...mask];
  const outposts: number[] = [];
  const spots = mask.flatMap((_, i) => (fits(i) ? [[i, reach(i)]] : [])).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  for (const i of spots) {
    if (outposts.length >= wanted) break;
    const orbit = orbitOf(i, rows, cols, symmetry);
    if (orbit.some((j) => outposts.includes(j) || !fits(j))) continue;
    for (const j of orbit) board[j] = 1;
    // Outposts side by side must not make a line of three of their own.
    if ([...outposts, ...orbit].some((j) => onLine(board, rows, cols, j))) {
      for (const j of orbit) board[j] = 0;
      continue;
    }
    outposts.push(...orbit);
  }
  for (const i of outposts) mask[i] = 1;
  return outposts.sort((a, b) => a - b);
}

/**
 * The board cut down to its cells: whole empty rows and columns at its edges would only take room on the screen.
 * The mask holds whole orbits, so an empty edge comes with its images and the symmetry holds on the smaller board.
 */
function crop(s: Shape): Shape {
  const { rows, cols, mask } = s;
  const rowUsed = (r: number): boolean => mask.slice(r * cols, (r + 1) * cols).some(Boolean);
  const colUsed = (c: number): boolean => mask.some((m, i) => m === 1 && i % cols === c);
  let [top, bottom, left, right] = [0, rows - 1, 0, cols - 1];
  while (!rowUsed(top)) top++;
  while (!rowUsed(bottom)) bottom--;
  while (!colUsed(left)) left++;
  while (!colUsed(right)) right--;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const cropped = Array.from({ length: width * height }, (_, i) => mask[(top + Math.floor(i / width)) * cols + left + (i % width)]);
  const moved = (i: number): number => (Math.floor(i / cols) - top) * width + (i % cols) - left;
  return { ...s, rows: height, cols: width, mask: cropped, outposts: s.outposts.map(moved) };
}

/** The plain board: the first levels and a mechanic's lesson, seven columns, its rows within the screen's frame. */
export function plainShape(n: number, maxRows: number, h: RngHolder): Shape {
  const cols = MAX_COLS;
  const rows = Math.min(maxRows, (n <= 3 ? 7 : 8) + pick(h, [0, 1, 1]));
  return { archetype: PLAIN, rows, cols, mask: new Array<number>(rows * cols).fill(1), symmetry: Symmetry.Mirror, outposts: [] };
}

/** Whether a piece at (r, c) can be in a line of three across: two cells of the board beside it in a row. */
function across(mask: number[], rows: number, cols: number, r: number, c: number): boolean {
  const at = (x: number): boolean => r >= 0 && r < rows && x >= 0 && x < cols && mask[r * cols + x] === 1;
  return (at(c - 1) && (at(c - 2) || at(c + 1))) || (at(c + 1) && at(c + 2));
}

/** Whether a piece at (r, c) can be in a line of three down its column. */
function down(mask: number[], rows: number, cols: number, r: number, c: number): boolean {
  const at = (y: number): boolean => y >= 0 && y < rows && c >= 0 && c < cols && mask[y * cols + c] === 1;
  return (at(r - 1) && (at(r - 2) || at(r + 1))) || (at(r + 1) && at(r + 2));
}

function onLine(mask: number[], rows: number, cols: number, i: number): boolean {
  const [r, c] = [Math.floor(i / cols), i % cols];
  return across(mask, rows, cols, r, c) || down(mask, rows, cols, r, c);
}

/**
 * Takes out the cells no line of three runs through, until none is left: the tips and slivers a cut leaves
 * would hold a piece only a special could ever clear. A cell goes with its orbit, so the board keeps its symmetry.
 * `pearls`: a pearl leaves from the lowest cell of its column and is cleared from below only by a line across,
 * so an exit with no line across goes too.
 */
function prune(mask: number[], rows: number, cols: number, symmetry: Symmetry, pearls: boolean): number[] {
  const result = [...mask];
  const isExit = (i: number): boolean => !result.some((m, j) => m === 1 && j > i && j % cols === i % cols);
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < result.length; i++) {
      const [r, c] = [Math.floor(i / cols), i % cols];
      if (result[i] === 0 || across(result, rows, cols, r, c)) continue;
      if (!down(result, rows, cols, r, c) || (pearls && isExit(i))) {
        for (const j of orbitOf(i, rows, cols, symmetry)) result[j] = 0;
        changed = true;
      }
    }
  }
  return result;
}

/**
 * Enough cells, not too many holes, every cell but the outposts on some line of three, no piece of the board
 * too small to play on (outposts aside: they are meant to stand alone).
 */
export function isPlayable(mask: number[], rows: number, cols: number, outposts: number[]): boolean {
  const board = mask.map((m, i) => (outposts.includes(i) ? 0 : m));
  const count = board.filter(Boolean).length;
  if (count < MIN_CELLS || count < rows * cols * (1 - MAX_HOLES)) return false;
  for (let i = 0; i < board.length; i++) if (board[i] === 1 && !onLine(board, rows, cols, i)) return false;
  return outposts.every((i) => mask[i] === 1 && !onLine(mask, rows, cols, i)) && parts(board, rows, cols).every((size) => size >= MIN_PART);
}

/** Sizes of the pieces of the board, side by side neighbors joined. */
function parts(mask: number[], rows: number, cols: number): number[] {
  const seen = new Array<boolean>(mask.length).fill(false);
  const sizes: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1 || seen[start]) continue;
    seen[start] = true;
    const stack = [start];
    let size = 0;
    while (stack.length > 0) {
      const i = stack.pop()!;
      size++;
      const [r, c] = [Math.floor(i / cols), i % cols];
      for (const [y, x] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        const j = y * cols + x;
        if (y < 0 || y >= rows || x < 0 || x >= cols || mask[j] !== 1 || seen[j]) continue;
        seen[j] = true;
        stack.push(j);
      }
    }
    sizes.push(size);
  }
  return sizes;
}
