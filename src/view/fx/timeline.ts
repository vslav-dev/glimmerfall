import { type Blast, BlastKind, type GameEvent, type LayerChange, type Pos, type ScorePopup } from '@/core/types';

type ClearEvent = Extract<GameEvent, { type: 'clear' }>;

/** Playback timing of a clear step, ms. */
export const Timing = {
  /** between playback orders that nothing on the board links */
  orderStep: 70,
  /** a special reached by a wave goes off this long after */
  fuse: 40,
  /** wave speeds, ms per cell */
  line: 16,
  bomb: 45,
  prism: 22,
  splash: 30,
  /** a prism wave spans at most this long, whatever the board */
  prismMax: 240,
  /** a meteor's crater opens out at this speed */
  crater: 32,
  /** a booster falls from the sky this long before it strikes */
  starFall: 430,
  meteorFall: 660,
  /** a combo gathers its power this long before it goes off */
  comboCharge: 150,
  /** a layer next to a reached cell cracks this long after it */
  layerLag: 40,
} as const;

/** a line's wave speeds up as it runs, from 1 − WAVE_ACCEL of its mean speed to 1 + WAVE_ACCEL, in the same time */
const WAVE_ACCEL = 0.2;

/** How far a line's wave has run, as a share of its run, at share `u` of its time. */
export function waveEase(u: number): number {
  return u * (1 - WAVE_ACCEL + WAVE_ACCEL * u);
}

/** The share of its time a line's wave takes to run share `x` of its run: `waveEase` turned around. */
function waveTime(x: number): number {
  const a = WAVE_ACCEL;
  return (Math.sqrt((1 - a) * (1 - a) + 4 * a * x) - (1 - a)) / (2 * a);
}

/** When a hit comes and how far it is, in cells, from where its strike began: along a chain the cells add up. */
export interface Reach {
  at: number;
  far: number;
}

export interface ClearPlan {
  /** the beat before anything goes off: a combo's charge, else 0 */
  lead: number;
  /** start of each blast, in the order of the event's blasts */
  blasts: number[];
  /** when a piece hit in playback order `order` at `pos` is reached */
  at(pos: Pos, order: number): number;
  layer(change: LayerChange): Reach;
  popup(popup: ScorePopup): number;
}

/** The booster strike of a clear step, if the player aimed one: it falls from the sky before anything goes. */
export function strikeOf(ev: ClearEvent): Blast | undefined {
  return ev.blasts.find((b) => b.kind === BlastKind.Star || b.kind === BlastKind.Meteor);
}

/**
 * When everything in a clear step happens on a board of `size`. A blast's wave runs out from its origin, so each piece
 * goes the moment the beam, ring or bolt reaches it; a special hit by a wave goes off once the wave got to it, and its
 * own cells count on from how far that was. Without the wave a whole blast lands at once; without the charge a combo
 * goes off at once. A booster strike always takes its fall first: the fall is what the player aimed.
 */
export function planClear(ev: ClearEvent, { wave, charge, size }: { wave: boolean; charge: boolean; size: { rows: number; cols: number } }): ClearPlan {
  const strike = strikeOf(ev);
  const lead = strike ? (strike.kind === BlastKind.Meteor ? Timing.meteorFall : Timing.starFall) : ev.combo && charge ? Timing.comboCharge : 0;
  const base = (order: number): number => lead + order * Timing.orderStep;
  const hits = new Map<string, Reach>();
  const note = (k: string, hit: Reach): void => {
    const prev = hits.get(k);
    if (prev === undefined || hit.at < prev.at) hits.set(k, hit);
  };

  const blasts = ev.blasts.map(() => 0);
  const byOrder = ev.blasts.map((_, i) => i).sort((a, b) => ev.blasts[a].order - ev.blasts[b].order);
  for (const i of byOrder) {
    const b = ev.blasts[i];
    const from = hits.get(key(b.order - 1, b.origin));
    const start = from === undefined ? base(b.order) : from.at + Timing.fuse;
    const far = from?.far ?? 0;
    blasts[i] = start;
    for (const p of b.cells) note(key(b.order, p), { at: start + (wave ? waveDelay(b, p, size) : 0), far: far + distance(b, p) });
  }

  const reached = (pos: Pos, order: number): Reach | undefined => hits.get(key(order, pos));

  return {
    lead,
    blasts,
    at: (pos, order) => reached(pos, order)?.at ?? base(order),
    layer: ({ pos, order }) => {
      const own = reached(pos, order);
      if (own !== undefined) return own;
      // Crates crack from a hit next door: as the wave passes the neighbor, as far out as it.
      const near = NEIGHBORS.map(([dr, dc]) => reached({ r: pos.r + dr, c: pos.c + dc }, order)).filter((h) => h !== undefined);
      const first = near.reduce<Reach | undefined>((a, h) => (a === undefined || h.at < a.at ? h : a), undefined);
      return first ? { at: first.at + Timing.layerLag, far: first.far } : { at: base(order) + Timing.layerLag, far: 0 };
    },
    popup: (p) => {
      const k = ev.blasts.findIndex((b) => b.order === p.order && b.origin.r === p.r && b.origin.c === p.c);
      return k === -1 ? base(p.order) : blasts[k];
    },
  };
}

const NEIGHBORS: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function key(order: number, p: Pos): string {
  return `${order}:${p.r}:${p.c}`;
}

/** How far a blast's wave runs from its origin to a cell, in cells. */
function distance(b: Blast, p: Pos): number {
  const dr = Math.abs(p.r - b.origin.r);
  const dc = Math.abs(p.c - b.origin.c);
  switch (b.kind) {
    case BlastKind.Row:
      return dc;
    case BlastKind.Col:
      return dr;
    case BlastKind.Bomb:
      return Math.max(dr, dc);
    case BlastKind.Prism:
    case BlastKind.Meteor:
      return Math.hypot(dr, dc);
    case BlastKind.Star:
      return dr + dc;
  }
}

/**
 * When a blast's wave reaches a cell, from the blast's start. A line's beam runs from its origin to the board's edge
 * on each side, speeding up (`waveEase`, as its look runs too): a cell gets the share of that run's time it takes.
 */
function waveDelay(b: Blast, p: Pos, size: { rows: number; cols: number }): number {
  const d = distance(b, p);
  switch (b.kind) {
    case BlastKind.Row:
    case BlastKind.Col: {
      const vertical = b.kind === BlastKind.Col;
      const at = vertical ? b.origin.r : b.origin.c;
      const ahead = (vertical ? p.r : p.c) > at;
      const run = ahead ? (vertical ? size.rows : size.cols) - at - 0.5 : at + 0.5;
      return Timing.line * run * waveTime(d / run);
    }
    case BlastKind.Bomb:
      return d * Timing.bomb;
    case BlastKind.Prism:
      return Math.min(d * Timing.prism, Timing.prismMax);
    case BlastKind.Star:
      return d * Timing.splash;
    case BlastKind.Meteor:
      return d * Timing.crater;
  }
}
