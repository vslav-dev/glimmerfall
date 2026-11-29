import { Booster, ComboKind, type GameEvent, Mechanic, NO_COLOR, type Pos, Special } from '@/core/types';
import { type Ladder, LadderKind, tiersAt, tierValue } from '@/progress/ladder';

/**
 * Milestones and achievements as one system (plans/22): every track is a count on a ladder of tiers, and the
 * collection is a list of things seen once. Milestones count what the player did, achievements how a level went.
 * Everything here is plain data and pure rules; the app feeds it events and outcomes and shows what it returns.
 */
export const Track = {
  Levels: 'levels',
  Days: 'days',
  Stars: 'stars',
  Gems: 'gems',
  Specials: 'specials',
  Combos: 'combos',
  Obstacles: 'obstacles',
  Boosters: 'boosters',
  ThreeStars: 'three-stars',
  HardFirst: 'hard-first',
  Edge: 'edge',
  Margin: 'margin',
  Comeback: 'comeback',
  Streak: 'streak',
  Starfall: 'starfall',
} as const;
export type Track = (typeof Track)[keyof typeof Track];

export const Group = { Milestone: 'milestone', Achievement: 'achievement' } as const;
export type Group = (typeof Group)[keyof typeof Group];

interface TrackDef {
  group: Group;
  ladder: Ladder;
  /** a best run, not a sum: the run itself is in `runs` */
  record?: boolean;
  /** grows on the board as the player plays: its last stretch shows in play */
  inPlay?: boolean;
}

const steps = (scale: number): Ladder => ({ kind: LadderKind.Steps, scale });
const SPARSE: Ladder = { kind: LadderKind.Sparse, scale: 1 };

/** In the order the screen lists them. */
export const TRACKS: Record<Track, TrackDef> = {
  [Track.Levels]: { group: Group.Milestone, ladder: steps(10) },
  [Track.Days]: { group: Group.Milestone, ladder: { kind: LadderKind.Calendar, scale: 1 } },
  [Track.Stars]: { group: Group.Milestone, ladder: steps(10) },
  [Track.Gems]: { group: Group.Milestone, ladder: steps(1000), inPlay: true },
  [Track.Specials]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Combos]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.Obstacles]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Boosters]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.ThreeStars]: { group: Group.Achievement, ladder: SPARSE },
  [Track.HardFirst]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Edge]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Margin]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Comeback]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Streak]: { group: Group.Achievement, ladder: { kind: LadderKind.Fibonacci, scale: 1 }, record: true },
  [Track.Starfall]: { group: Group.Achievement, ladder: { kind: LadderKind.Count, scale: 1 }, record: true },
};
export const TRACK_IDS = Object.keys(TRACKS) as Track[];

/** Things seen once: specials, combos, boosters, mechanics. The mechanics share their ids with `Mechanic`. */
export const Possibility = {
  Line: 'line',
  Bomb: 'bomb',
  Prism: 'prism',
  PrismPlain: 'prism-plain',
  LineLine: 'line-line',
  BombLine: 'bomb-line',
  BombBomb: 'bomb-bomb',
  PrismSpecial: 'prism-special',
  PrismPrism: 'prism-prism',
  Star: 'star',
  Meteor: 'meteor',
  Ice: Mechanic.Ice,
  Crate: Mechanic.Crate,
  Chain: Mechanic.Chain,
  Pearl: Mechanic.Pearl,
  DoubleGoal: Mechanic.DoubleGoal,
} as const;
export type Possibility = (typeof Possibility)[keyof typeof Possibility];
export const POSSIBILITIES = Object.values(Possibility);

const COMBO_POSSIBILITY: Record<ComboKind, Possibility> = {
  [ComboKind.LineLine]: Possibility.LineLine,
  [ComboKind.BombLine]: Possibility.BombLine,
  [ComboKind.BombBomb]: Possibility.BombBomb,
  [ComboKind.PrismPlain]: Possibility.PrismPlain,
  [ComboKind.PrismLine]: Possibility.PrismSpecial,
  [ComboKind.PrismBomb]: Possibility.PrismSpecial,
  [ComboKind.PrismPrism]: Possibility.PrismPrism,
};
const SPECIAL_POSSIBILITY: Partial<Record<Special, Possibility>> = {
  [Special.LineH]: Possibility.Line,
  [Special.LineV]: Possibility.Line,
  [Special.Bomb]: Possibility.Bomb,
  [Special.Prism]: Possibility.Prism,
};
const BOOSTER_POSSIBILITY: Record<Booster, Possibility> = { [Booster.Star]: Possibility.Star, [Booster.Meteor]: Possibility.Meteor };

/** A board's form as first won: its cells row by row, '1' a cell, '0' a hole. */
export interface FormMark {
  rows: number;
  cols: number;
  mask: string;
  /** won with three stars at least once */
  three: boolean;
}

export interface ProgressState {
  /** each track's count; a record track's best run */
  counts: Record<Track, number>;
  /** the record tracks' current runs */
  runs: { [Track.Streak]: number; [Track.Starfall]: number };
  /** the last day counted, local `YYYY-MM-DD` */
  day: string;
  /** what a finished attempt adds to each track, a moving average: how near "near" is */
  perLevel: Partial<Record<Track, number>>;
  /** what the attempt in progress has added so far */
  attempt: Partial<Record<Track, number>>;
  found: Possibility[];
  /** board forms won, by family */
  forms: Record<string, FormMark>;
  /** what the achievements screen showed last: tiers per track, and the collections' sizes */
  viewed: Record<string, number>;
  /** the days played count when each track last reached a tier: how rare its next one is */
  tierDays: Partial<Record<Track, number>>;
  /** tiers rare enough for a screen of their own, waiting for the level to end */
  pending: Reached[];
}

export function newProgress(): ProgressState {
  const counts = Object.fromEntries(TRACK_IDS.map((t) => [t, 0])) as Record<Track, number>;
  return { counts, runs: { [Track.Streak]: 0, [Track.Starfall]: 0 }, day: '', perLevel: {}, attempt: {}, found: [], forms: {}, viewed: {}, tierDays: {}, pending: [] };
}

/**
 * How a tier is greeted, by how rare it is for this player: days played since the track's last tier.
 * Several a day just fill up and tick; about one a day gets a card after the level; a week or more, fireworks.
 */
export const Rank = { Quiet: 'quiet', Card: 'card', Grand: 'grand' } as const;
export type Rank = (typeof Rank)[keyof typeof Rank];
const CARD_DAYS = 1;
const GRAND_DAYS = 7;

/** A new tier: `tier` 0-based, `value` its threshold, `rank` how it is greeted. */
export interface Reached {
  track: Track;
  tier: number;
  value: number;
  rank: Rank;
}

/** Where a gain came from on the board, for the flight into the toast: a piece's cell and color (NO_COLOR: no piece). */
export interface Source {
  pos: Pos;
  color: number;
}

export interface Gain {
  track: Track;
  amount: number;
  sources: Source[];
}

/** What something that happened added: the gains, things seen for the first time, tiers reached. */
export interface Outcome {
  gains: Gain[];
  found: Possibility[];
  reached: Reached[];
}

const emptyOutcome = (): Outcome => ({ gains: [], found: [], reached: [] });

/** An average over about the last five attempts. */
const PER_LEVEL_RATE = 0.2;
/** the toast shows within this share of a step at most, however much a level adds */
const STRETCH_SHARE = 0.25;
/** the win card names a track this many levels from its next tier at most */
const ALMOST_LEVELS = 10;
const EDGE_LEFT = 1;
const MARGIN_LEFT = 15;
const COMEBACK_FAILS = 3;

/** Adds to a track; a new tier (the highest, when one gain crosses several) is returned. */
function add(state: ProgressState, track: Track, amount: number): Reached | null {
  if (amount <= 0) return null;
  const { ladder } = TRACKS[track];
  const before = tiersAt(ladder, state.counts[track]);
  state.counts[track] += amount;
  state.attempt[track] = (state.attempt[track] ?? 0) + amount;
  return reachedFrom(state, track, before, state.counts[track]);
}

/** A record track's run goes on; a new best may reach a tier. */
function extendRun(state: ProgressState, track: typeof Track.Streak | typeof Track.Starfall): Reached | null {
  const run = ++state.runs[track];
  if (run <= state.counts[track]) return null;
  const before = tiersAt(TRACKS[track].ladder, state.counts[track]);
  state.counts[track] = run;
  return reachedFrom(state, track, before, run);
}

/** A tier crossed: ranked by the days played since the track's last one; a card or fireworks wait for the level's end. */
function reachedFrom(state: ProgressState, track: Track, before: number, value: number): Reached | null {
  const { ladder } = TRACKS[track];
  const after = tiersAt(ladder, value);
  if (after <= before) return null;
  const days = state.counts[Track.Days];
  // A track that never reached a tier counts from the first day played.
  const since = days - (state.tierDays[track] ?? 1);
  state.tierDays[track] = days;
  const rank = since >= GRAND_DAYS ? Rank.Grand : since >= CARD_DAYS ? Rank.Card : Rank.Quiet;
  const reached = { track, tier: after - 1, value: tierValue(ladder, after - 1), rank };
  if (rank !== Rank.Quiet) state.pending.push(reached);
  return reached;
}

/** The tiers waiting for a screen of their own, taken out. */
export function takePending(state: ProgressState): Reached[] {
  return state.pending.splice(0);
}

function find(state: ProgressState, out: Outcome, p: Possibility | undefined): void {
  if (p && !state.found.includes(p)) {
    state.found.push(p);
    out.found.push(p);
  }
}

function gain(state: ProgressState, out: Outcome, track: Track, sources: Source[], amount = sources.length): void {
  if (amount <= 0) return;
  out.gains.push({ track, amount, sources });
  const reached = add(state, track, amount);
  if (reached) out.reached.push(reached);
}

/** A day played: the first attempt of a local day counts it. */
export function countDay(state: ProgressState, today: string): Reached | null {
  if (state.day === today) return null;
  state.day = today;
  return add(state, Track.Days, 1);
}

/** What a board event adds: pieces broken, specials made, obstacles hit, a combo, first sights of them. */
export function observe(state: ProgressState, ev: GameEvent): Outcome {
  const out = emptyOutcome();
  if (ev.type !== 'clear') return out;
  const gems = ev.removed.filter((p) => p.color !== NO_COLOR).map((p) => ({ pos: p.pos, color: p.color }));
  gain(state, out, Track.Gems, gems);
  gain(state, out, Track.Specials, ev.created.map((c) => ({ pos: c.pos, color: c.piece.color })));
  for (const c of ev.created) find(state, out, SPECIAL_POSSIBILITY[c.piece.special]);
  const obstacles = [...ev.layers.map((l) => ({ pos: l.pos, color: NO_COLOR })), ...ev.sunk.map((p) => ({ pos: p.pos, color: NO_COLOR }))];
  gain(state, out, Track.Obstacles, obstacles);
  if (ev.combo && ev.comboKind) {
    find(state, out, COMBO_POSSIBILITY[ev.comboKind]);
    // A prism with a plain piece is the prism's own use, not two specials together.
    if (ev.comboKind !== ComboKind.PrismPlain) gain(state, out, Track.Combos, [{ pos: ev.combo, color: NO_COLOR }]);
  }
  return out;
}

/** A booster aimed and let go. */
export function observeStrike(state: ProgressState, booster: Booster, at: Pos): Outcome {
  const out = emptyOutcome();
  find(state, out, BOOSTER_POSSIBILITY[booster]);
  gain(state, out, Track.Boosters, [{ pos: at, color: NO_COLOR }]);
  return out;
}

export interface WinFacts {
  stars: number;
  /** stars over the best this level had before: the stars track sums the best per level */
  newStars: number;
  left: number;
  fails: number;
  hard: boolean;
  mechanics: Mechanic[];
  /** the board's form family and its cells */
  family: string;
  form: Omit<FormMark, 'three'>;
}

/** A level won: the milestones it moves, how it went, the runs, the mechanics and form it shows. */
export function recordWin(state: ProgressState, win: WinFacts): Outcome {
  const out = emptyOutcome();
  const push = (r: Reached | null): void => {
    if (r) out.reached.push(r);
  };
  push(add(state, Track.Levels, 1));
  push(add(state, Track.Stars, win.newStars));
  if (win.stars === 3) push(add(state, Track.ThreeStars, 1));
  if (win.hard && win.fails === 0) push(add(state, Track.HardFirst, 1));
  if (win.left <= EDGE_LEFT) push(add(state, Track.Edge, 1));
  if (win.left >= MARGIN_LEFT) push(add(state, Track.Margin, 1));
  if (win.fails >= COMEBACK_FAILS) push(add(state, Track.Comeback, 1));
  push(extendRun(state, Track.Streak));
  if (win.stars === 3) push(extendRun(state, Track.Starfall));
  else state.runs[Track.Starfall] = 0;
  for (const m of win.mechanics) find(state, out, m);
  const mark = state.forms[win.family];
  state.forms[win.family] = { ...(mark ?? win.form), three: (mark?.three ?? false) || win.stars === 3 };
  return out;
}

/** A level lost: the runs break. A restart or a stuck board is no loss and breaks nothing. */
export function recordLoss(state: ProgressState): void {
  state.runs[Track.Streak] = 0;
  state.runs[Track.Starfall] = 0;
}

/** An attempt is over, however it ended: what it added goes into the per-level averages. */
export function endAttempt(state: ProgressState): void {
  for (const t of TRACK_IDS) {
    if (TRACKS[t].record) continue;
    const added = state.attempt[t] ?? 0;
    const avg = state.perLevel[t];
    state.perLevel[t] = avg === undefined ? added : avg + PER_LEVEL_RATE * (added - avg);
  }
  state.attempt = {};
}

export interface TrackStatus {
  track: Track;
  /** the count, a record track's best run */
  value: number;
  tiers: number;
  /** the last tier's threshold (0 before the first) and the next one's */
  prev: number;
  next: number;
  /** the way from `prev` to `next`, 0…1 */
  fill: number;
}

export function statusOf(state: ProgressState, track: Track, value = state.counts[track]): TrackStatus {
  const { ladder } = TRACKS[track];
  const tiers = tiersAt(ladder, value);
  const prev = tiers > 0 ? tierValue(ladder, tiers - 1) : 0;
  const next = tierValue(ladder, tiers);
  return { track, value, tiers, prev, next, fill: (value - prev) / (next - prev) };
}

/** On the last stretch to its next tier: about what a level adds, at most a quarter of the step. */
export function inStretch(state: ProgressState, track: Track): boolean {
  const s = statusOf(state, track);
  const step = s.next - s.prev;
  const perLevel = state.perLevel[track] ?? 0;
  return s.next - s.value <= Math.min(perLevel > 0 ? perLevel : step, step * STRETCH_SHARE);
}

/** The track the win card names as almost there: its status now and where its bar stood before this attempt. */
export interface Almost {
  status: TrackStatus;
  from: number;
}

/**
 * The track the win card names: the counted one fewest levels from its next tier, within ALMOST_LEVELS.
 * The record runs count too, once the current run is a step or two from a new tier. Read before `endAttempt`:
 * the attempt's own gain tells where the bar started.
 */
export function almost(state: ProgressState): Almost | null {
  let best: Almost | null = null;
  let bestLevels = ALMOST_LEVELS;
  for (const t of TRACK_IDS) {
    const def = TRACKS[t];
    if (def.inPlay || t === Track.Days) continue;
    if (def.record) {
      const run = state.runs[t as keyof ProgressState['runs']];
      const s = statusOf(state, t);
      const levels = s.next - run;
      if (run > 0 && levels <= 2 && levels < bestLevels) {
        best = { status: { ...s, value: run, fill: run / s.next }, from: (run - 1) / s.next };
        bestLevels = levels;
      }
      continue;
    }
    const perLevel = state.perLevel[t] ?? 0;
    if (perLevel <= 0) continue;
    const s = statusOf(state, t);
    const levels = (s.next - s.value) / perLevel;
    if (levels > bestLevels) continue;
    const before = s.value - (state.attempt[t] ?? 0);
    best = { status: s, from: before <= s.prev ? 0 : (before - s.prev) / (s.next - s.prev) };
    bestLevels = levels;
  }
  return best;
}

/** Every tier taken, over all tracks. */
export function totalTiers(state: ProgressState): number {
  return TRACK_IDS.reduce((sum, t) => sum + tiersAt(TRACKS[t].ladder, state.counts[t]), 0);
}

/** The track closest to its next tier, for the title's medallion ring. */
export function nearest(state: ProgressState): TrackStatus {
  return TRACK_IDS.map((t) => statusOf(state, t)).reduce((a, b) => (b.fill > a.fill ? b : a));
}

const FOUND = 'found';
const FORMS = 'forms';

/** Size of what the screen shows per key: a track's tiers, the collections' sizes. */
function shown(state: ProgressState): Record<string, number> {
  const tiers = Object.fromEntries(TRACK_IDS.map((t) => [t, tiersAt(TRACKS[t].ladder, state.counts[t])]));
  const forms = Object.values(state.forms).reduce((n, f) => n + 1 + (f.three ? 1 : 0), 0);
  return { ...tiers, [FOUND]: state.found.length, [FORMS]: forms };
}

/** Whether the screen has something it has not shown yet: a tier, a possibility, a form. */
export function hasNews(state: ProgressState): boolean {
  return Object.entries(shown(state)).some(([k, n]) => n > (state.viewed[k] ?? 0));
}

/** The tracks with tiers the screen has not shown yet. */
export function newTracks(state: ProgressState): Set<Track> {
  return new Set(TRACK_IDS.filter((t) => tiersAt(TRACKS[t].ladder, state.counts[t]) > (state.viewed[t] ?? 0)));
}

export function markViewed(state: ProgressState): void {
  state.viewed = shown(state);
}

/** A board form's family: an archetype's name without its marks (`~` scarred, `+` outposts); the plain board without one. */
export function formFamily(archetype: string | null): string {
  return (archetype ?? 'plain').replace(/[~+]+$/, '');
}

/** The local calendar day, `YYYY-MM-DD`. */
export function localDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
