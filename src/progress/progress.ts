import { Booster, ComboKind, type GameEvent, type Layers, Mechanic, NO_COLOR, type Pos, Special } from '@/core/types';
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
  /** pieces broken, a track per color, in the gems' order */
  Red: 'red',
  Yellow: 'yellow',
  Green: 'green',
  Blue: 'blue',
  Purple: 'purple',
  Cyan: 'cyan',
  /** specials gone off, by kind */
  Lines: 'lines',
  Bombs: 'bombs',
  Prisms: 'prisms',
  /** combos by the two kinds swapped; a prism with a plain piece is the prism's own use, under Prisms */
  LineLine: 'line-line',
  BombLine: 'bomb-line',
  BombBomb: 'bomb-bomb',
  PrismLine: 'prism-line',
  PrismBomb: 'prism-bomb',
  PrismPrism: 'prism-prism',
  /** layers broken: of ice, of crates, of chains */
  Ice: 'ice',
  Crates: 'crates',
  Chains: 'chains',
  /** pearls brought down to the bottom */
  Pearls: 'pearls',
  /** boosters let go, each its own */
  FallingStars: 'falling-stars',
  Meteors: 'meteors',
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
  [Track.Red]: { group: Group.Milestone, ladder: steps(100), inPlay: true },
  [Track.Yellow]: { group: Group.Milestone, ladder: steps(100), inPlay: true },
  [Track.Green]: { group: Group.Milestone, ladder: steps(100), inPlay: true },
  [Track.Blue]: { group: Group.Milestone, ladder: steps(100), inPlay: true },
  [Track.Purple]: { group: Group.Milestone, ladder: steps(100), inPlay: true },
  [Track.Cyan]: { group: Group.Milestone, ladder: steps(100), inPlay: true },
  [Track.Lines]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Bombs]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Prisms]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.LineLine]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.BombLine]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.BombBomb]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.PrismLine]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.PrismBomb]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.PrismPrism]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.Ice]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Crates]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Chains]: { group: Group.Milestone, ladder: steps(10), inPlay: true },
  [Track.Pearls]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.FallingStars]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.Meteors]: { group: Group.Milestone, ladder: steps(1), inPlay: true },
  [Track.ThreeStars]: { group: Group.Achievement, ladder: SPARSE },
  [Track.HardFirst]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Edge]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Margin]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Comeback]: { group: Group.Achievement, ladder: SPARSE },
  [Track.Streak]: { group: Group.Achievement, ladder: { kind: LadderKind.Fibonacci, scale: 1 }, record: true },
  [Track.Starfall]: { group: Group.Achievement, ladder: { kind: LadderKind.Count, scale: 1 }, record: true },
};
export const TRACK_IDS = Object.keys(TRACKS) as Track[];

/** The pieces' track by their color, in the gems' order. */
export const COLOR_TRACKS: readonly Track[] = [Track.Red, Track.Yellow, Track.Green, Track.Blue, Track.Purple, Track.Cyan];
/** The track of a special going off, by its kind. */
const FIRED_TRACKS: Partial<Record<Special, Track>> = {
  [Special.LineH]: Track.Lines,
  [Special.LineV]: Track.Lines,
  [Special.Bomb]: Track.Bombs,
  [Special.Prism]: Track.Prisms,
};

/** Things seen once: specials, combos, boosters, mechanics. The mechanics share their ids with `Mechanic`. */
export const Possibility = {
  Line: 'line',
  Bomb: 'bomb',
  Prism: 'prism',
  PrismPlain: 'prism-plain',
  LineLine: 'line-line',
  BombLine: 'bomb-line',
  BombBomb: 'bomb-bomb',
  PrismLine: 'prism-line',
  PrismBomb: 'prism-bomb',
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
  [ComboKind.PrismLine]: Possibility.PrismLine,
  [ComboKind.PrismBomb]: Possibility.PrismBomb,
  [ComboKind.PrismPrism]: Possibility.PrismPrism,
};
const SPECIAL_POSSIBILITY: Partial<Record<Special, Possibility>> = {
  [Special.LineH]: Possibility.Line,
  [Special.LineV]: Possibility.Line,
  [Special.Bomb]: Possibility.Bomb,
  [Special.Prism]: Possibility.Prism,
};
const BOOSTER_POSSIBILITY: Record<Booster, Possibility> = { [Booster.Star]: Possibility.Star, [Booster.Meteor]: Possibility.Meteor };
const BOOSTER_TRACKS: Record<Booster, Track> = { [Booster.Star]: Track.FallingStars, [Booster.Meteor]: Track.Meteors };
/** A combo's track; a prism with a plain piece has none: it is the prism's own use, counted as the prism going off. */
const COMBO_TRACKS: Partial<Record<ComboKind, Track>> = {
  [ComboKind.LineLine]: Track.LineLine,
  [ComboKind.BombLine]: Track.BombLine,
  [ComboKind.BombBomb]: Track.BombBomb,
  [ComboKind.PrismLine]: Track.PrismLine,
  [ComboKind.PrismBomb]: Track.PrismBomb,
  [ComboKind.PrismPrism]: Track.PrismPrism,
};
/** Layers broken, by their kind. */
const LAYER_TRACKS: Record<keyof Layers, Track> = { ice: Track.Ice, crate: Track.Crates, chain: Track.Chains };

/** A board's form as first won: its cells row by row, '1' a cell, '0' a hole. */
export interface FormMark {
  rows: number;
  cols: number;
  mask: string;
  /** won with three stars at least once */
  three: boolean;
}

/**
 * How the tracks are laid out. 2 split every total of 1 apart: pieces by color, specials by kind as they go off
 * (not as made), combos, layers, pearls and boosters each their own. 1's totals cannot be split: they are dropped,
 * and the split tracks start at zero; the tracks that kept their names count as before.
 */
export const PROGRESS_LAYOUT = 2;

export interface ProgressState {
  layout: number;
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
  /** the days played count when the last card and the last fireworks were shown: across all tracks, they stay rare */
  greeted: { card: number; grand: number };
}

export function newProgress(): ProgressState {
  const counts = Object.fromEntries(TRACK_IDS.map((t) => [t, 0])) as Record<Track, number>;
  return { layout: PROGRESS_LAYOUT, counts, runs: { [Track.Streak]: 0, [Track.Starfall]: 0 }, day: '', perLevel: {}, attempt: {}, found: [], forms: {}, viewed: {}, tierDays: {}, pending: [], greeted: { card: 0, grand: 0 } };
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
  const rank = capped(state, since >= GRAND_DAYS ? Rank.Grand : since >= CARD_DAYS ? Rank.Card : Rank.Quiet);
  const reached = { track, tier: after - 1, value: tierValue(ladder, after - 1), rank };
  if (rank !== Rank.Quiet) state.pending.push(reached);
  return reached;
}

/**
 * A saved progress in the current layout: a track added later starts at zero, one taken out is dropped, and one an
 * older layout counted another way starts over, with what was learned about it; so does a possibility since split.
 */
export function upgradeProgress(saved: Partial<ProgressState> | undefined): ProgressState {
  const fresh = newProgress();
  if (!saved) return fresh;
  const found = (saved.found ?? []).filter((p) => POSSIBILITIES.includes(p));
  const counts = Object.fromEntries(TRACK_IDS.map((t) => [t, saved.counts?.[t] ?? 0])) as ProgressState['counts'];
  const pick = <T>(rec: Partial<Record<Track, T>> | undefined): Partial<Record<Track, T>> =>
    Object.fromEntries(TRACK_IDS.filter((t) => rec?.[t] !== undefined).map((t) => [t, rec![t]]));
  const known = new Set<string>([...TRACK_IDS, FOUND, FORMS]);
  return {
    ...fresh,
    ...saved,
    layout: PROGRESS_LAYOUT,
    counts,
    perLevel: pick(saved.perLevel),
    attempt: pick(saved.attempt),
    tierDays: pick(saved.tierDays),
    found,
    viewed: Object.fromEntries(Object.entries(saved.viewed ?? {}).filter(([k]) => known.has(k)).map(([k, n]) => [k, k === FOUND ? Math.min(n, found.length) : n])),
    pending: (saved.pending ?? []).filter((r) => TRACK_IDS.includes(r.track)),
  };
}

/**
 * Many tracks, each slow on its own, would make cards daily and fireworks often: across all of them, fireworks come
 * once a week of days played at most and a card once a day; one more steps down a rank. Tiers reached before the
 * level's screen shows go on it together.
 */
function capped(state: ProgressState, rank: Rank): Rank {
  const days = state.counts[Track.Days];
  const { card, grand } = state.greeted;
  const r = rank === Rank.Grand && days - grand < GRAND_DAYS ? Rank.Card : rank;
  return r === Rank.Card && card === days && state.pending.length === 0 ? Rank.Quiet : r;
}

/** The tiers waiting for a screen of their own, taken out: the screen shows them now. */
export function takePending(state: ProgressState): Reached[] {
  const tiers = state.pending.splice(0);
  const days = state.counts[Track.Days];
  if (tiers.length > 0) state.greeted.card = days;
  if (tiers.some((r) => r.rank === Rank.Grand)) state.greeted.grand = days;
  return tiers;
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

/**
 * What a board event adds: pieces broken by color, specials gone off by kind, obstacles hit, pearls brought down,
 * a combo; and first sights: a special made, a combo played.
 */
export function observe(state: ProgressState, ev: GameEvent): Outcome {
  const out = emptyOutcome();
  if (ev.type !== 'clear') return out;
  COLOR_TRACKS.forEach((track, color) => {
    gain(state, out, track, ev.removed.filter((p) => p.color === color).map((p) => ({ pos: p.pos, color })));
  });
  for (const track of [Track.Lines, Track.Bombs, Track.Prisms]) {
    gain(state, out, track, ev.fired.filter((f) => FIRED_TRACKS[f.special] === track).map((f) => ({ pos: f.pos, color: f.color })));
  }
  for (const c of ev.created) find(state, out, SPECIAL_POSSIBILITY[c.piece.special]);
  for (const [layer, track] of Object.entries(LAYER_TRACKS) as [keyof Layers, Track][]) {
    const hit = ev.layers.filter((l) => l.broken[layer] > 0);
    gain(state, out, track, hit.map((l) => ({ pos: l.pos, color: NO_COLOR })), hit.reduce((n, l) => n + l.broken[layer], 0));
  }
  gain(state, out, Track.Pearls, ev.sunk.map((p) => ({ pos: p.pos, color: NO_COLOR })));
  if (ev.combo && ev.comboKind) {
    find(state, out, COMBO_POSSIBILITY[ev.comboKind]);
    const track = COMBO_TRACKS[ev.comboKind];
    if (track) gain(state, out, track, [{ pos: ev.combo, color: NO_COLOR }]);
  }
  return out;
}

/** A booster aimed and let go. */
export function observeStrike(state: ProgressState, booster: Booster, at: Pos): Outcome {
  const out = emptyOutcome();
  find(state, out, BOOSTER_POSSIBILITY[booster]);
  gain(state, out, BOOSTER_TRACKS[booster], [{ pos: at, color: NO_COLOR }]);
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

/** The last stretch to the tier `s` heads for: about what a level adds, at most a quarter of the step. */
export function stretchOf(state: ProgressState, s: TrackStatus): number {
  const step = s.next - s.prev;
  const perLevel = state.perLevel[s.track] ?? 0;
  return Math.min(perLevel > 0 ? perLevel : step, step * STRETCH_SHARE);
}

/** On the last stretch to its next tier. */
export function inStretch(state: ProgressState, track: Track): boolean {
  const s = statusOf(state, track);
  return s.next - s.value <= stretchOf(state, s);
}

/** The track the win card names as almost there: its status now and where its bar stood before this attempt. */
export interface Almost {
  status: TrackStatus;
  from: number;
}

/**
 * The track the win card names: of those this win moved, the counted one fewest levels from its next tier, within
 * ALMOST_LEVELS. The record runs count too, once the current run (this win in it) is a step or two from a new tier.
 * Nothing moved, nothing named: the card shows no goal the win did not touch. Read before `endAttempt`: the attempt's
 * own gain tells where the bar started.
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
        best = { status: { ...s, value: run, prev: 0, fill: run / s.next }, from: (run - 1) / s.next };
        bestLevels = levels;
      }
      continue;
    }
    const gained = state.attempt[t] ?? 0;
    const perLevel = state.perLevel[t] ?? 0;
    if (gained <= 0 || perLevel <= 0) continue;
    const s = statusOf(state, t);
    const levels = (s.next - s.value) / perLevel;
    if (levels > bestLevels) continue;
    const before = s.value - gained;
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
