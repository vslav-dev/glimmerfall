import { type Blast, BlastKind, type GameEvent, type LayerChange, type Layers, type Pos, type ScorePopup } from '@/core/types';

type ClearEvent = Extract<GameEvent, { type: 'clear' }>;

/**
 * Playback timing of the board's steps, ms unless noted. The game only reads it; the blast lab (tools/lab) turns
 * it live, so whatever it reads takes the current value at the moment it plays.
 */
export const Timing = {
  /** between playback orders that nothing on the board links */
  orderStep: 70,
  /** a special reached by a wave goes off this long after */
  fuse: 40,
  /** wave speeds, ms per cell on average */
  line: 24,
  bomb: 45,
  prism: 22,
  splash: 30,
  /** a prism wave spans at most this long, whatever the board */
  prismMax: 240,
  /** a meteor's crater opens out at this speed */
  crater: 32,
  /** a supernova's blast runs across the board at this speed: a ring of pieces goes at a time, never all at once */
  nova: 26,
  /** a booster falls from the sky this long before it strikes */
  starFall: 430,
  meteorFall: 660,
  /** a supernova's core collapses this long before it blows */
  novaCollapse: 650,
  /** a combo gathers its power this long before it goes off */
  comboCharge: 150,
  /** a layer next to a reached cell cracks this long after it */
  layerLag: 40,
  /**
   * A step's layer hits from blasts sound as rolls: hits less than soundJoin apart run as one, evenly spaced from its first hit,
   * at least soundGap apart, unless that would stretch the roll past soundSpan; a roll the board plays longer keeps its length.
   */
  soundGap: 16,
  soundSpan: 280,
  soundJoin: 60,
  /**
   * A wave speeds up as it runs, from 1 − accel of its mean speed to 1 + accel, in the same time (0: steady, below 1).
   * A line's runs to the board's edge, a bomb's to its farthest cell.
   */
  lineAccel: 0.2,
  bombAccel: 0,
  /**
   * Every step of a chain plays this many times faster than the one before, up to chainMax: long chains,
   * lit specials going off one by one and the finale rush, but stay readable. A board at rest plays at normal speed.
   * The player can turn this off (ChainPaces.steady).
   */
  chainRamp: 1.12,
  chainMax: 3,
  /** a finger resting on a lit special slows the chain to this speed, to catch a combo of two lit ones */
  holdSpeed: 0.35,
  /** a piece falls for fallBase + fallPerCell · √cells */
  fallBase: 90,
  fallPerCell: 95,
  /** falling pieces start at this share of their average speed instead of from rest, then accelerate */
  fallStart: 0.35,
  /** pieces above start falling this much before the cleared ones finish popping */
  fallOverlap: 50,
};

/** How fast a chain's `cascade`-th step plays: the scene's tween speed for it. */
export type ChainPace = (cascade: number) => number;

/**
 * The two ways a chain can play, picked by the player's setting. Only the pace from one step to the next changes:
 * a single blast keeps its own timing (a line's wave still speeds up as it runs) and its sound keeps its pitch.
 */
export const ChainPaces: Readonly<Record<'ramp' | 'steady', ChainPace>> = {
  /** each step faster than the one before, up to chainMax: long chains and the finale rush, but stay readable */
  ramp: (cascade) => Math.min(Timing.chainMax, Timing.chainRamp ** Math.max(0, cascade - 1)),
  /** every step at normal speed, however long the chain */
  steady: () => 1,
};

/** How far a wave has run, as a share of its run, at share `u` of its time. */
export function waveEase(u: number, accel = Timing.lineAccel): number {
  return u * (1 - accel + accel * u);
}

/** The share of its time a wave takes to run share `x` of its run: `waveEase` turned around. */
function waveTime(x: number, accel: number): number {
  const a = accel;
  return a === 0 ? x : (Math.sqrt((1 - a) * (1 - a) + 4 * a * x) - (1 - a)) / (2 * a);
}

/** When a wave at `ms` a cell on average, over a run of `run` cells, reaches `d` cells out. */
function waveAt(d: number, run: number, ms: number, accel: number): number {
  return accel === 0 ? d * ms : ms * run * waveTime(d / run, accel);
}

/** When a hit comes and how far it is, in cells, from where its strike began: along a chain the cells add up. */
export interface Reach {
  at: number;
  far: number;
}

/** A layer's hit: a blast's (its wave or one next door), or a plain match's. */
export interface LayerReach extends Reach {
  blast: boolean;
}

export interface ClearPlan {
  /** the beat before anything goes off: a combo's charge, else 0 */
  lead: number;
  /** start of each blast, in the order of the event's blasts */
  blasts: number[];
  /** when a piece hit in playback order `order` at `pos` is reached */
  at(pos: Pos, order: number): number;
  layer(change: LayerChange): LayerReach;
  popup(popup: ScorePopup): number;
}

/** The lead each booster's strike takes before it hits: the star and the meteor fall, the supernova collapses. */
const STRIKE_LEAD: Partial<Record<BlastKind, () => number>> = {
  [BlastKind.Star]: () => Timing.starFall,
  [BlastKind.Meteor]: () => Timing.meteorFall,
  [BlastKind.Supernova]: () => Timing.novaCollapse,
};

/** The booster strike of a clear step, if the player aimed one: its fall or collapse comes before anything goes. */
export function strikeOf(ev: ClearEvent): Blast | undefined {
  return ev.blasts.find((b) => STRIKE_LEAD[b.kind] !== undefined);
}

/**
 * When everything in a clear step happens on a board of `size`. A blast's wave runs out from its origin, so each piece
 * goes the moment the beam, ring or bolt reaches it; a special hit by a wave goes off once the wave got to it, and its
 * own cells count on from how far that was. Without the wave a whole blast lands at once; without the charge a combo
 * goes off at once. A booster strike always takes its fall (or collapse) first: that is what the player aimed.
 */
export function planClear(ev: ClearEvent, { wave, charge, size }: { wave: boolean; charge: boolean; size: { rows: number; cols: number } }): ClearPlan {
  const strike = strikeOf(ev);
  const lead = strike ? STRIKE_LEAD[strike.kind]!() : ev.combo && charge ? Timing.comboCharge : 0;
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
      if (own !== undefined) return { ...own, blast: true };
      // Crates crack from a hit next door: as the wave passes the neighbor, as far out as it.
      const near = NEIGHBORS.map(([dr, dc]) => reached({ r: pos.r + dr, c: pos.c + dc }, order)).filter((h) => h !== undefined);
      const first = near.reduce<Reach | undefined>((a, h) => (a === undefined || h.at < a.at ? h : a), undefined);
      return first ? { at: first.at + Timing.layerLag, far: first.far, blast: true } : { at: base(order) + Timing.layerLag, far: 0, blast: false };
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
    case BlastKind.Prism:
    case BlastKind.Meteor:
    case BlastKind.Supernova:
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
      return waveAt(d, run, Timing.line, Timing.lineAccel);
    }
    case BlastKind.Bomb:
      // A ring, not a square: the corners go last, so a ring of pieces never goes all at once.
      return waveAt(d, Math.max(1, ...b.cells.map((q) => distance(b, q))), Timing.bomb, Timing.bombAccel);
    case BlastKind.Prism:
      return Math.min(d * Timing.prism, Timing.prismMax);
    case BlastKind.Star:
      return d * Timing.splash;
    case BlastKind.Meteor:
      return d * Timing.crater;
    case BlastKind.Supernova:
      return d * Timing.nova;
  }
}

/** A layer a hit broke, as `plan.layer` reached it. */
export interface LayerHit extends LayerReach {
  layer: keyof Layers;
}

/**
 * The layer sounds of a step, by when each plays. A blast's hits run as rolls (see `spreadSounds`): many pieces going
 * one after another. A plain match breaks its layers at once, as one hit: each kind of layer sounds once.
 */
export function layerSounds(hits: readonly LayerHit[]): LayerHit[] {
  const plain = new Map<string, LayerHit>();
  for (const h of hits) if (!h.blast) plain.set(`${h.layer}:${h.at}`, h);
  const blasts = hits.filter((h) => h.blast).sort((a, b) => a.at - b.at || a.far - b.far);
  const rolled = spreadSounds(blasts.map((h) => h.at)).map((at, k) => ({ ...blasts[k], at }));
  return [...plain.values(), ...rolled];
}

/**
 * When each of a step's blast hit sounds plays, from `times` (ascending): hits close together play as a roll, evenly spaced,
 * so a ring of hits at once is heard one by one (see Timing.soundGap). The board need not keep pace: a roll is too quick
 * to tell which hit is which.
 */
export function spreadSounds(times: readonly number[]): number[] {
  const out: number[] = [];
  for (let start = 0; start < times.length; ) {
    let end = start + 1;
    while (end < times.length && times[end] - times[end - 1] < Timing.soundJoin) end++;
    const n = end - start;
    const span = Math.max(times[end - 1] - times[start], Math.min((n - 1) * Timing.soundGap, Timing.soundSpan));
    for (let k = 0; k < n; k++) out.push(times[start] + (n > 1 ? (span * k) / (n - 1) : 0));
    start = end;
  }
  return out;
}
