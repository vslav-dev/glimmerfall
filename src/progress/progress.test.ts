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
  Track,
  type WinFacts,
} from '@/progress/progress';

type Clear = Extract<GameEvent, { type: 'clear' }>;

function clear(over: Partial<Clear>): Clear {
  return { type: 'clear', cascade: 0, removed: [], created: [], blasts: [], layers: [], popups: [], lit: [], combo: null, comboKind: null, sunk: [], ...over };
}

const piece = (color: number) => ({ id: 1, pos: { r: 0, c: 0 }, color, order: 0, mergeInto: -1 });

function win(over: Partial<WinFacts> = {}): WinFacts {
  return { stars: 1, newStars: 1, left: 5, fails: 0, hard: false, mechanics: [], family: 'classic', form: { rows: 1, cols: 1, mask: '1' }, ...over };
}

describe('progress', () => {
  it('counts the pieces broken, not the colorless ones', () => {
    const s = newProgress();
    const out = observe(s, clear({ removed: [piece(0), piece(2), piece(NO_COLOR)] }));
    expect(s.counts[Track.Gems]).toBe(2);
    expect(out.gains).toEqual([{ track: Track.Gems, amount: 2, sources: [{ pos: { r: 0, c: 0 }, color: 0 }, { pos: { r: 0, c: 0 }, color: 2 }] }]);
  });

  it('reports a tier once, as the gain crosses it', () => {
    const s = newProgress();
    s.counts[Track.Gems] = 998;
    const first = observe(s, clear({ removed: [piece(0), piece(1), piece(2)] }));
    expect(first.reached).toEqual([{ track: Track.Gems, tier: 0, value: 1000, rank: Rank.Quiet }]);
    expect(observe(s, clear({ removed: [piece(0)] })).reached).toEqual([]);
  });

  it.each([
    [ComboKind.LineLine, Possibility.LineLine, 1],
    [ComboKind.PrismLine, Possibility.PrismSpecial, 1],
    [ComboKind.PrismBomb, Possibility.PrismSpecial, 1],
    [ComboKind.PrismPlain, Possibility.PrismPlain, 0],
  ])('a %s combo finds %s and counts %i combo', (kind, found, combos) => {
    const s = newProgress();
    const out = observe(s, clear({ combo: { r: 1, c: 1 }, comboKind: kind }));
    expect(out.found).toEqual([found]);
    expect(s.counts[Track.Combos]).toBe(combos);
  });

  it('finds a special the first time it is made only', () => {
    const s = newProgress();
    const made = clear({ created: [{ pos: { r: 0, c: 0 }, piece: { id: 2, color: 3, special: Special.LineV } }] });
    expect(observe(s, made).found).toEqual([Possibility.Line]);
    expect(observe(s, made).found).toEqual([]);
    expect(s.counts[Track.Specials]).toBe(2);
  });

  it('counts layers hit and pearls brought down as obstacles', () => {
    const s = newProgress();
    const layer = { pos: { r: 0, c: 0 }, ice: 0, crate: 1, chain: 0, order: 0 };
    observe(s, clear({ layers: [layer, layer], sunk: [{ id: 3, pos: { r: 2, c: 0 } }] }));
    expect(s.counts[Track.Obstacles]).toBe(3);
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

  it('keeps the best run of wins; a loss breaks the run, not the best', () => {
    const s = newProgress();
    const reached = [1, 2, 3].map(() => recordWin(s, win()).reached.map((r) => r.track));
    expect(reached[2]).toContain(Track.Streak);
    recordLoss(s);
    recordWin(s, win());
    expect(s.counts[Track.Streak]).toBe(3);
    expect(s.runs[Track.Streak]).toBe(1);
  });

  it('a starfall is three stars in a row: a lesser win breaks it', () => {
    const s = newProgress();
    recordWin(s, win({ stars: 3 }));
    recordWin(s, win({ stars: 3 }));
    expect(s.counts[Track.Starfall]).toBe(2);
    recordWin(s, win({ stars: 2 }));
    recordWin(s, win({ stars: 3 }));
    expect(s.runs[Track.Starfall]).toBe(1);
    expect(s.counts[Track.Starfall]).toBe(2);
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
    s.counts[Track.Gems] = 1800;
    s.perLevel[Track.Gems] = 150;
    expect(inStretch(s, Track.Gems)).toBe(false);
    s.counts[Track.Gems] = 1860;
    expect(inStretch(s, Track.Gems)).toBe(true);
    s.perLevel[Track.Gems] = 5000;
    s.counts[Track.Gems] = 1700;
    expect(inStretch(s, Track.Gems)).toBe(false);
  });

  it('averages what an attempt added into the per-level gain', () => {
    const s = newProgress();
    observe(s, clear({ removed: Array.from({ length: 100 }, () => piece(1)) }));
    endAttempt(s);
    expect(s.perLevel[Track.Gems]).toBe(100);
    endAttempt(s);
    expect(s.perLevel[Track.Gems]).toBe(80);
    expect(s.attempt).toEqual({});
  });

  it('names the counted track fewest levels from its next tier', () => {
    const s = newProgress();
    s.counts[Track.Levels] = 18;
    s.perLevel[Track.Levels] = 1;
    s.counts[Track.Stars] = 15;
    s.perLevel[Track.Stars] = 1.7;
    s.attempt[Track.Levels] = 1;
    expect(almost(s)).toEqual({ status: { track: Track.Levels, value: 18, tiers: 1, prev: 10, next: 20, fill: 0.8 }, from: 0.7 });
    s.counts[Track.Levels] = 0;
    s.perLevel[Track.Levels] = 0.5;
    delete s.perLevel[Track.Stars];
    expect(almost(s)).toBeNull();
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
});
