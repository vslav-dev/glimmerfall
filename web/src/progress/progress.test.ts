import { describe, expect, it } from 'vitest';
import { ComboKind, type GameEvent, Mechanic, NO_COLOR, Special } from '@/core/types';
import {
  almost,
  countDay,
  endAttempt,
  formFamily,
  hasNews,
  inStretch,
  markViewed,
  newProgress,
  observe,
  Possibility,
  type ProgressState,
  Rank,
  recordLoss,
  recordWin,
  statusOf,
  takePending,
  upgradeProgress,
  PROGRESS_LAYOUT,
  Track,
  type WinFacts,
} from '@/progress/progress';

type Clear = Extract<GameEvent, { type: 'clear' }>;

function clear(over: Partial<Clear>): Clear {
  return { type: 'clear', cascade: 0, removed: [], created: [], blasts: [], layers: [], popups: [], lit: [], fired: [], combo: null, comboKind: null, sunk: [], ...over };
}

const piece = (color: number) => ({ id: 1, pos: { r: 0, c: 0 }, color, order: 0, mergeInto: -1 });

function win(over: Partial<WinFacts> = {}): WinFacts {
  return { stars: 1, newStars: 1, left: 5, fails: 0, hard: false, mechanics: [], family: 'classic', form: { rows: 1, cols: 1, mask: '1' }, ...over };
}

describe('progress', () => {
  it('counts the pieces broken by color, not the colorless ones', () => {
    const s = newProgress();
    const out = observe(s, clear({ removed: [piece(0), piece(2), piece(0), piece(NO_COLOR)] }));
    expect(s.counts[Track.Red]).toBe(2);
    expect(s.counts[Track.Green]).toBe(1);
    expect(s.counts[Track.Blue]).toBe(0);
    expect(out.gains.map((g) => [g.track, g.amount, g.sources.map((src) => src.color)])).toEqual([
      [Track.Red, 2, [0, 0]],
      [Track.Green, 1, [2]],
    ]);
  });

  it('counts the specials that go off by kind, both lines as lines', () => {
    const s = newProgress();
    const fired = (special: Special) => ({ pos: { r: 0, c: 0 }, special, color: 1 });
    observe(s, clear({ fired: [fired(Special.LineH), fired(Special.LineV), fired(Special.Bomb), fired(Special.Prism)] }));
    expect([s.counts[Track.Lines], s.counts[Track.Bombs], s.counts[Track.Prisms]]).toEqual([2, 1, 1]);
  });

  it('reports a tier once, as the gain crosses it', () => {
    const s = newProgress();
    s.counts[Track.Red] = 98;
    const first = observe(s, clear({ removed: [piece(0), piece(0), piece(0)] }));
    expect(first.reached).toEqual([{ track: Track.Red, tier: 0, value: 100, rank: Rank.Quiet }]);
    expect(observe(s, clear({ removed: [piece(0)] })).reached).toEqual([]);
  });

  it.each([
    [ComboKind.LineLine, Possibility.LineLine, Track.LineLine],
    [ComboKind.BombLine, Possibility.BombLine, Track.BombLine],
    [ComboKind.BombBomb, Possibility.BombBomb, Track.BombBomb],
    [ComboKind.PrismLine, Possibility.PrismLine, Track.PrismLine],
    [ComboKind.PrismBomb, Possibility.PrismBomb, Track.PrismBomb],
    [ComboKind.PrismPrism, Possibility.PrismPrism, Track.PrismPrism],
    [ComboKind.PrismPlain, Possibility.PrismPlain, null],
  ])('a %s combo finds %s and counts on %s', (kind, found, track) => {
    const s = newProgress();
    const out = observe(s, clear({ combo: { r: 1, c: 1 }, comboKind: kind }));
    expect(out.found).toEqual([found]);
    expect(out.gains.map((g) => g.track)).toEqual(track ? [track] : []);
  });

  it('finds a special the first time it is made only', () => {
    const s = newProgress();
    const made = clear({ created: [{ pos: { r: 0, c: 0 }, piece: { id: 2, color: 3, special: Special.LineV } }] });
    expect(observe(s, made).found).toEqual([Possibility.Line]);
    expect(observe(s, made).found).toEqual([]);
    // made is not gone off: the lines count when they fire
    expect(s.counts[Track.Lines]).toBe(0);
  });

  it('counts the layers broken by kind, pearls brought down on their own', () => {
    const s = newProgress();
    const layer = (ice: number, crate: number, chain: number) => ({ pos: { r: 0, c: 0 }, ice: 0, crate: 0, chain: 0, order: 0, broken: { ice, crate, chain } });
    observe(s, clear({ layers: [layer(1, 0, 0), layer(2, 0, 1), layer(0, 3, 0)], sunk: [{ id: 3, pos: { r: 2, c: 0 } }] }));
    expect([s.counts[Track.Ice], s.counts[Track.Crates], s.counts[Track.Chains], s.counts[Track.Pearls]]).toEqual([3, 3, 1, 1]);
  });

  it.each([
    ['a plain win', win(), [] as Track[]],
    ['three stars', win({ stars: 3 }), [Track.ThreeStars]],
    ['a hard level first try', win({ hard: true }), [Track.HardFirst]],
    ['a hard level after a loss', win({ hard: true, fails: 1 }), []],
    ['on the last move', win({ left: 1 }), [Track.Edge]],
    ['with moves to spare', win({ left: 15 }), [Track.Margin]],
    ['after three losses', win({ fails: 3 }), [Track.Comeback]],
  ])('%s counts its achievements', (_, facts, tracks) => {
    const s = newProgress();
    recordWin(s, facts);
    expect(s.counts[Track.Levels]).toBe(1);
    for (const t of [Track.ThreeStars, Track.HardFirst, Track.Edge, Track.Margin, Track.Comeback]) expect(s.counts[t]).toBe(tracks.includes(t) ? 1 : 0);
  });

  it('counts a win after a win: a loss in between breaks it, a restart does not', () => {
    const s = newProgress();
    const reached = [1, 2].map(() => recordWin(s, win()).reached.map((r) => r.track));
    expect(reached[0]).not.toContain(Track.Streak);
    expect(reached[1]).toContain(Track.Streak);
    recordWin(s, win());
    expect(s.counts[Track.Streak]).toBe(2);
    recordLoss(s);
    recordWin(s, win());
    expect(s.counts[Track.Streak]).toBe(2);
    recordWin(s, win());
    expect(s.counts[Track.Streak]).toBe(3);
  });

  it('counts three stars after three stars: a lesser win breaks it, a loss does not', () => {
    const s = newProgress();
    for (const stars of [3, 3, 3, 2, 3]) recordWin(s, win({ stars }));
    expect(s.counts[Track.Starfall]).toBe(2);
    recordLoss(s);
    recordWin(s, win({ stars: 3 }));
    expect(s.counts[Track.Starfall]).toBe(3);
  });

  it('marks a form when first won and gilds it at three stars', () => {
    const s = newProgress();
    recordWin(s, win({ form: { rows: 1, cols: 2, mask: '10' } }));
    recordWin(s, win({ stars: 3, form: { rows: 3, cols: 3, mask: '111111111' } }));
    expect(s.forms.classic).toEqual({ rows: 1, cols: 2, mask: '10', three: true });
  });

  it('finds the mechanics of a level won', () => {
    const s = newProgress();
    expect(recordWin(s, win({ mechanics: [Mechanic.Ice, Mechanic.DoubleGoal] })).found).toEqual([Possibility.Ice, Possibility.DoubleGoal]);
  });

  it('counts a day once', () => {
    const s = newProgress();
    countDay(s, '2026-11-29');
    countDay(s, '2026-11-29');
    countDay(s, '2026-11-30');
    expect(s.counts[Track.Days]).toBe(2);
  });

  it('the last stretch is about what a level adds, at most a quarter of the step', () => {
    const s: ProgressState = newProgress();
    s.counts[Track.Red] = 180;
    s.perLevel[Track.Red] = 15;
    expect(inStretch(s, Track.Red)).toBe(false);
    s.counts[Track.Red] = 186;
    expect(inStretch(s, Track.Red)).toBe(true);
    s.perLevel[Track.Red] = 500;
    s.counts[Track.Red] = 170;
    expect(inStretch(s, Track.Red)).toBe(false);
  });

  it('averages what an attempt added into the per-level gain', () => {
    const s = newProgress();
    observe(s, clear({ removed: Array.from({ length: 100 }, () => piece(1)) }));
    endAttempt(s);
    expect(s.perLevel[Track.Yellow]).toBe(100);
    endAttempt(s);
    expect(s.perLevel[Track.Yellow]).toBe(80);
    expect(s.attempt).toEqual({});
  });

  it('names the counted track fewest levels from its next tier', () => {
    const s = newProgress();
    s.counts[Track.Levels] = 18;
    s.perLevel[Track.Levels] = 1;
    s.counts[Track.Stars] = 15;
    s.perLevel[Track.Stars] = 1.7;
    s.attempt[Track.Levels] = 1;
    expect(almost(s)).toEqual([{ status: { track: Track.Levels, value: 18, tiers: 1, prev: 10, next: 20, fill: 0.8 }, from: 0.7 }]);
    s.counts[Track.Levels] = 0;
    s.perLevel[Track.Levels] = 0.5;
    delete s.perLevel[Track.Stars];
    expect(almost(s)).toEqual([]);
  });

  it('names only a track this win moved', () => {
    const s = newProgress();
    s.counts[Track.ThreeStars] = 6;
    s.perLevel[Track.ThreeStars] = 0.4;
    expect(almost(s)).toEqual([]);
    s.attempt[Track.ThreeStars] = 1;
    expect(almost(s).map((a) => a.status.track)).toEqual([Track.ThreeStars]);
  });

  it('names every moved track within reach, the fewest levels away first', () => {
    const s = newProgress();
    s.counts[Track.Levels] = 18;
    s.perLevel[Track.Levels] = 1;
    s.attempt[Track.Levels] = 1;
    s.counts[Track.ThreeStars] = 6;
    s.perLevel[Track.ThreeStars] = 0.5;
    s.attempt[Track.ThreeStars] = 1;
    s.counts[Track.Stars] = 21;
    s.perLevel[Track.Stars] = 0.5;
    s.attempt[Track.Stars] = 3;
    expect(almost(s).map((a) => a.status.track)).toEqual([Track.Levels, Track.ThreeStars]);
  });

  it('has news until the screen shows it', () => {
    const s = newProgress();
    expect(hasNews(s)).toBe(false);
    recordWin(s, win());
    expect(hasNews(s)).toBe(true);
    markViewed(s);
    expect(hasNews(s)).toBe(false);
  });

  it('reads a status between tiers', () => {
    const s = newProgress();
    s.counts[Track.Levels] = 25;
    expect(statusOf(s, Track.Levels)).toEqual({ track: Track.Levels, value: 25, tiers: 2, prev: 20, next: 30, fill: 0.5 });
  });

  it.each([
    [null, 'plain'],
    ['cave', 'cave'],
    ['heart~', 'heart'],
    ['donut~+', 'donut'],
  ])('%s belongs to the %s family', (archetype, family) => {
    expect(formFamily(archetype)).toBe(family);
  });

  it.each([
    ['the same day as the last tier', 5, 5, Rank.Quiet],
    ['a day later', 5, 6, Rank.Card],
    ['six days later', 5, 11, Rank.Card],
    ['a week later', 5, 12, Rank.Grand],
  ])('a tier %s is greeted %s', (_, last, today, rank) => {
    const s = newProgress();
    s.counts[Track.Days] = today;
    s.tierDays[Track.Levels] = last;
    s.counts[Track.Levels] = 9;
    const reached = recordWin(s, win()).reached.find((r) => r.track === Track.Levels);
    expect(reached?.rank).toBe(rank);
    expect(s.tierDays[Track.Levels]).toBe(today);
    expect(takePending(s).map((r) => r.track)).toEqual(rank === Rank.Quiet ? [] : [Track.Levels]);
    expect(s.pending).toEqual([]);
  });

  it('first tiers on the first day are quiet, the third day played gets a card', () => {
    const s = newProgress();
    countDay(s, '2026-11-29');
    s.counts[Track.Levels] = 9;
    expect(recordWin(s, win()).reached.map((r) => r.rank)).toEqual([Rank.Quiet]);
    countDay(s, '2026-11-30');
    expect(countDay(s, '2026-12-01')?.rank).toBe(Rank.Card);
  });

  it('upgrades layout 1: tracks that keep their sense stay, the rest starts over', () => {
    const old = {
      ...newProgress(),
      layout: undefined,
      counts: { levels: 40, stars: 70, gems: 9000, specials: 120, obstacles: 300 },
      perLevel: { levels: 1, obstacles: 20, gems: 300 },
      found: ['line', 'prism-special'],
      viewed: { levels: 3, obstacles: 4, found: 2 },
    } as unknown as ProgressState;
    const s = upgradeProgress(old);
    expect(s.layout).toBe(PROGRESS_LAYOUT);
    expect([s.counts[Track.Levels], s.counts[Track.Stars], s.counts[Track.Ice], s.counts[Track.Red], s.counts[Track.Lines]]).toEqual([40, 70, 0, 0, 0]);
    expect(s.perLevel).toEqual({ levels: 1 });
    expect(s.found).toEqual([Possibility.Line]);
    expect(s.viewed).toEqual({ levels: 3, found: 1 });
    expect(upgradeProgress(s).counts).toEqual(s.counts);
  });

  it('upgrades layout 2: the best runs start over as sums, the rest stays', () => {
    const old = {
      ...newProgress(),
      layout: 2,
      counts: { ...newProgress().counts, levels: 40, streak: 14, starfall: 2 },
      runs: { streak: 1, starfall: 1 },
      perLevel: { levels: 1, streak: 0 },
      tierDays: { levels: 3, streak: 3 },
      viewed: { levels: 3, streak: 2 },
    } as unknown as ProgressState;
    const s = upgradeProgress(old);
    expect([s.counts[Track.Levels], s.counts[Track.Streak], s.counts[Track.Starfall]]).toEqual([40, 0, 0]);
    expect([s.perLevel, s.tierDays, s.viewed]).toEqual([{ levels: 1 }, { levels: 3 }, { levels: 3 }]);
    expect('runs' in s).toBe(false);
    expect(upgradeProgress(s)).toEqual(s);
  });

  it('across all tracks a card comes once a day, fireworks once a week of days played', () => {
    const s = newProgress();
    s.counts[Track.Days] = 20;
    const tierOn = (track: Track) => {
      s.counts[track] = 9;
      s.tierDays[track] = 1;
      s.counts[Track.Levels] = 9;
      return recordWin(s, win()).reached.find((r) => r.track === Track.Levels)!.rank;
    };
    expect(tierOn(Track.Levels)).toBe(Rank.Grand);
    takePending(s);
    s.tierDays[Track.Levels] = 1;
    expect(tierOn(Track.Levels)).toBe(Rank.Quiet);
    s.counts[Track.Days] = 21;
    s.tierDays[Track.Levels] = 1;
    expect(tierOn(Track.Levels)).toBe(Rank.Card);
    takePending(s);
    s.counts[Track.Days] = 27;
    s.tierDays[Track.Levels] = 1;
    expect(tierOn(Track.Levels)).toBe(Rank.Grand);
  });
});
