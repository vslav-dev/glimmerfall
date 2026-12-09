import { describe, expect, it } from 'vitest';
import { type Blast, BlastKind, type GameEvent, NO_COLOR, type Pos } from '@/core/types';
import { blastPower, bombRadius, feel } from '@/view/fx/impact';
import { ChainPaces, type LayerHit, layerSounds, planClear, spreadSounds, Timing, waveEase } from '@/view/fx/timeline';

type ClearEvent = Extract<GameEvent, { type: 'clear' }>;

function blast(kind: BlastKind, origin: Pos, cells: Pos[], order = 0): Blast {
  return { kind, origin, cells, order, color: NO_COLOR };
}

function clear(blasts: Blast[], combo: Pos | null = null): ClearEvent {
  return { type: 'clear', cascade: 0, removed: [], created: [], blasts, layers: [], popups: [], lit: [], fired: [], combo, comboKind: null, sunk: [] };
}

const SIZE = { rows: 9, cols: 8 };
const ON = { wave: true, charge: true, size: SIZE };
const row = (r: number, cols: number): Pos[] => Array.from({ length: cols }, (_, c) => ({ r, c }));

describe('planClear', () => {
  it('runs a line out from its origin to the edge in its usual time, speeding up a little', () => {
    const plan = planClear(clear([blast(BlastKind.Row, { r: 2, c: 0 }, row(2, 8))]), ON);
    const times = row(2, 8).map((p) => plan.at(p, 0));
    expect(times[0]).toBe(0);
    const gaps = times.slice(1).map((t, k) => t - times[k]);
    for (let k = 1; k < gaps.length; k++) expect(gaps[k]).toBeLessThan(gaps[k - 1]);
    // Later than at an even speed, never past the beam's time to the edge, half a cell beyond the last one.
    expect(times[7]).toBeGreaterThan(7 * Timing.line);
    expect(times[7]).toBeLessThan(7.5 * Timing.line);
    expect(waveEase(0)).toBe(0);
    expect(waveEase(1)).toBe(1);
    expect(gaps[0] / gaps[6]).toBeLessThan(1.6);
  });

  it('runs each side of a line by its own way to the edge', () => {
    const plan = planClear(clear([blast(BlastKind.Row, { r: 2, c: 3 }, row(2, 8))]), ON);
    expect(plan.at({ r: 2, c: 3 }, 0)).toBe(0);
    expect(plan.at({ r: 2, c: 0 }, 0)).toBeGreaterThan(3 * Timing.line);
    expect(plan.at({ r: 2, c: 0 }, 0)).toBeLessThan(3.5 * Timing.line);
    expect(plan.at({ r: 2, c: 7 }, 0)).toBeLessThan(4.5 * Timing.line);
  });

  it('rings a bomb out by true distance: the corners go after the sides', () => {
    const o = { r: 4, c: 4 };
    const cells = [-2, -1, 0, 1, 2].flatMap((dr) => [-2, -1, 0, 1, 2].map((dc) => ({ r: o.r + dr, c: o.c + dc })));
    const plan = planClear(clear([blast(BlastKind.Bomb, o, cells)]), ON);
    const at = (dr: number, dc: number): number => plan.at({ r: o.r + dr, c: o.c + dc }, 0);
    expect(at(0, 1)).toBeCloseTo(Timing.bomb);
    expect(at(1, 1)).toBeCloseTo(Math.SQRT2 * Timing.bomb);
    expect(at(1, 1)).toBeLessThan(at(0, 2));
    expect(at(1, 2)).toBeGreaterThan(at(0, 2));
    expect(at(2, 2)).toBeGreaterThan(at(1, 2));
  });

  it('lands a whole blast at once without the wave', () => {
    const plan = planClear(clear([blast(BlastKind.Row, { r: 2, c: 3 }, row(2, 8))]), { ...ON, wave: false });
    expect(plan.at({ r: 2, c: 7 }, 0)).toBe(0);
  });

  it('fires a chained special once the wave reached it', () => {
    const line = blast(BlastKind.Row, { r: 0, c: 0 }, row(0, 6));
    const bomb = blast(BlastKind.Bomb, { r: 0, c: 5 }, [{ r: 0, c: 4 }, { r: 1, c: 5 }], 1);
    const plan = planClear(clear([bomb, line]), ON);
    expect(plan.blasts[0]).toBe(plan.at({ r: 0, c: 5 }, 0) + Timing.fuse);
    expect(plan.at({ r: 1, c: 5 }, 1)).toBe(plan.blasts[0] + Timing.bomb);
    // How far out, in cells, adds up along the chain: the bomb went off 5 cells down the line.
    const crate = (r: number, c: number, order: number) => ({ pos: { r, c }, ice: 0, crate: 1, chain: 0, order, broken: { ice: 0, crate: 1, chain: 0 } });
    expect(plan.layer(crate(1, 5, 1)).far).toBe(6);
    expect(plan.layer(crate(0, 2, 0)).far).toBe(2);
  });

  it('holds everything back while a booster falls, the meteor longest', () => {
    const star = planClear(clear([blast(BlastKind.Star, { r: 2, c: 2 }, [{ r: 2, c: 2 }])]), ON);
    const meteor = planClear(clear([blast(BlastKind.Meteor, { r: 2, c: 2 }, [{ r: 2, c: 2 }, { r: 2, c: 4 }])]), ON);
    expect(star.at({ r: 2, c: 2 }, 0)).toBe(Timing.starFall);
    expect(meteor.at({ r: 2, c: 2 }, 0)).toBe(Timing.meteorFall);
    expect(meteor.at({ r: 2, c: 4 }, 0)).toBe(Timing.meteorFall + 2 * Timing.crater);
    expect(Timing.meteorFall).toBeGreaterThan(Timing.starFall);
  });

  it('holds everything back for a combo charge', () => {
    const plan = planClear(clear([blast(BlastKind.Bomb, { r: 3, c: 3 }, [{ r: 3, c: 3 }])], { r: 3, c: 3 }), ON);
    expect(plan.lead).toBe(Timing.comboCharge);
    expect(plan.blasts[0]).toBe(Timing.comboCharge);
    expect(plan.at({ r: 9, c: 9 }, 0)).toBe(Timing.comboCharge);
  });

  it('cracks a crate as the wave passes next door', () => {
    const plan = planClear(clear([blast(BlastKind.Row, { r: 0, c: 0 }, row(0, 4))]), ON);
    expect(plan.layer({ pos: { r: 1, c: 3 }, ice: 0, crate: 1, chain: 0, order: 0, broken: { ice: 0, crate: 1, chain: 0 } })).toEqual({ at: plan.at({ r: 0, c: 3 }, 0) + Timing.layerLag, far: 3, blast: true });
  });

  it('tells a plain match\'s layer from a blast\'s', () => {
    const plan = planClear(clear([blast(BlastKind.Row, { r: 0, c: 0 }, row(0, 4))]), ON);
    expect(plan.layer({ pos: { r: 0, c: 2 }, ice: 0, crate: 0, chain: 0, order: 0, broken: { ice: 1, crate: 0, chain: 0 } }).blast).toBe(true);
    expect(plan.layer({ pos: { r: 5, c: 5 }, ice: 0, crate: 0, chain: 0, order: 0, broken: { ice: 1, crate: 0, chain: 0 } }).blast).toBe(false);
  });

  it('caps a prism wave on a big board', () => {
    const plan = planClear(clear([blast(BlastKind.Prism, { r: 0, c: 0 }, [{ r: 20, c: 20 }])]), ON);
    expect(plan.at({ r: 20, c: 20 }, 0)).toBe(Timing.prismMax);
  });
});

describe('impact', () => {
  it('ranks hits: star < line < bomb < big bomb < meteor', () => {
    const p = (b: Blast): number => blastPower(b);
    const small = blast(BlastKind.Bomb, { r: 2, c: 2 }, [{ r: 1, c: 1 }, { r: 3, c: 3 }]);
    const big = blast(BlastKind.Bomb, { r: 2, c: 2 }, [{ r: 0, c: 0 }, { r: 4, c: 4 }]);
    expect(bombRadius(small)).toBe(1);
    expect(bombRadius(big)).toBe(2);
    expect(p(blast(BlastKind.Star, { r: 0, c: 0 }, []))).toBeLessThan(p(blast(BlastKind.Row, { r: 0, c: 0 }, [])));
    expect(p(blast(BlastKind.Row, { r: 0, c: 0 }, []))).toBeLessThan(p(small));
    expect(p(small)).toBeLessThan(p(big));
    expect(p(big)).toBeLessThan(p(blast(BlastKind.Meteor, { r: 0, c: 0 }, [])));
  });

  it('builds up along the move: trembles first, freezes only deep into a chain', () => {
    expect(feel(1).shake).toBeGreaterThan(feel(0).shake);
    expect(feel(3).punch).toBeGreaterThan(feel(0).punch);
    expect(feel(0).stopMs).toBe(0);
    expect(feel(4).stopMs).toBe(0);
    expect(feel(8).stopMs).toBeGreaterThan(feel(5).stopMs);
  });
});

describe('spreadSounds', () => {
  it('plays a ring of hits at once one by one, soundGap apart', () => {
    expect(spreadSounds([45, 45, 45, 45])).toEqual([45, 45 + Timing.soundGap, 45 + 2 * Timing.soundGap, 45 + 3 * Timing.soundGap]);
  });

  it('spreads a roll evenly over its own time when the board plays it longer', () => {
    expect(spreadSounds([0, 0, 50, 100, 100])).toEqual([0, 25, 50, 75, 100]);
  });

  it('squeezes a crowded roll into soundSpan', () => {
    const out = spreadSounds(Array.from({ length: 41 }, () => 0));
    expect(out[40]).toBe(Timing.soundSpan);
    expect(out[1]).toBeCloseTo(Timing.soundSpan / 40);
  });

  it('keeps hits far apart as they are', () => {
    expect(spreadSounds([0, 200, 500])).toEqual([0, 200, 500]);
  });
});

describe('layerSounds', () => {
  const hit = (layer: LayerHit['layer'], at: number, blast: boolean): LayerHit => ({ layer, at, far: 0, blast });

  it('sounds a plain match once per kind of layer', () => {
    const out = layerSounds([hit('ice', 40, false), hit('ice', 40, false), hit('ice', 40, false), hit('crate', 40, false)]);
    expect(out.map((h) => [h.layer, h.at])).toEqual([['ice', 40], ['crate', 40]]);
  });

  it('rolls a blast\'s hits one by one', () => {
    expect(layerSounds([hit('ice', 45, true), hit('ice', 45, true), hit('ice', 45, true)]).map((h) => h.at)).toEqual([45, 45 + Timing.soundGap, 45 + 2 * Timing.soundGap]);
  });
});

describe('chain paces', () => {
  it('ramps up step after step to its cap, or stays steady', () => {
    expect(ChainPaces.ramp(1)).toBe(1);
    expect(ChainPaces.ramp(3)).toBeGreaterThan(ChainPaces.ramp(2));
    expect(ChainPaces.ramp(100)).toBe(Timing.chainMax);
    for (const cascade of [0, 1, 5, 100]) expect(ChainPaces.steady(cascade)).toBe(1);
  });
});
