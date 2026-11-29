import { NO_COLOR, Special } from '@/core/types';
import { ARCHETYPES, PLAIN } from '@/gen/shapes';
import { Haptic, haptic } from '@/platform/platform';
import {
  type Almost,
  type FormMark,
  Group,
  hasNews,
  nearest,
  POSSIBILITIES,
  type Possibility,
  type ProgressState,
  Rank,
  type Reached,
  statusOf,
  totalTiers,
  Track,
  TRACK_IDS,
  TRACKS,
  type TrackStatus,
} from '@/progress/progress';
import { perfFlagFor } from '@/telemetry/perf';
import { STAR_PATH } from '@/ui/icons';
import { S } from '@/ui/strings';
import { FrameName, GEM_PALETTES } from '@/view/art';
import type { ScreenBox } from '@/view/boardView';

/** A frame's image as a data URL (cached by the caller). */
export type IconOf = (frame: string) => string;

/** A tier's frame walks through the gems' colors, green to gold; each new round adds a ring. */
const GRADES = [2, 5, 3, 4, 0, 1].map((k) => GEM_PALETTES[k]);
const RING_PX = 3;

const star = (x: number, y: number, s: number): string => `<path transform="translate(${x} ${y}) scale(${s})" d="${STAR_PATH}"/>`;
const stroke = (d: string, w: number, extra = ''): string => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round"${extra}/>`;

/** Each track's icon: a game sprite where one fits, else a glyph. */
const TRACK_ICONS: Record<Track, { frames: string[] } | { svg: string }> = {
  [Track.Levels]: { svg: '<circle cx="5" cy="17.5" r="2.6"/><circle cx="12" cy="13" r="2.6"/><circle cx="19" cy="8" r="3.6"/>' },
  [Track.Days]: { svg: `<circle cx="12" cy="12" r="4.6"/>${stroke('M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8', 2)}` },
  [Track.Stars]: { svg: star(0, 0, 1) },
  [Track.Red]: { frames: [FrameName.gem(0, Special.None)] },
  [Track.Yellow]: { frames: [FrameName.gem(1, Special.None)] },
  [Track.Green]: { frames: [FrameName.gem(2, Special.None)] },
  [Track.Blue]: { frames: [FrameName.gem(3, Special.None)] },
  [Track.Purple]: { frames: [FrameName.gem(4, Special.None)] },
  [Track.Cyan]: { frames: [FrameName.gem(5, Special.None)] },
  [Track.Lines]: { frames: [FrameName.gem(3, Special.LineH)] },
  [Track.Bombs]: { frames: [FrameName.gem(4, Special.Bomb)] },
  [Track.Prisms]: { frames: [FrameName.Prism] },
  [Track.LineLine]: { frames: [FrameName.gem(3, Special.LineH), FrameName.gem(1, Special.LineV)] },
  [Track.BombLine]: { frames: [FrameName.gem(2, Special.LineH), FrameName.gem(4, Special.Bomb)] },
  [Track.BombBomb]: { frames: [FrameName.gem(5, Special.Bomb), FrameName.gem(0, Special.Bomb)] },
  [Track.PrismLine]: { frames: [FrameName.Prism, FrameName.gem(1, Special.LineH)] },
  [Track.PrismBomb]: { frames: [FrameName.Prism, FrameName.gem(1, Special.Bomb)] },
  [Track.PrismPrism]: { frames: [FrameName.Prism, FrameName.Prism] },
  [Track.Ice]: { frames: [FrameName.ice(1)] },
  [Track.Crates]: { frames: [FrameName.crate(3)] },
  [Track.Chains]: { frames: [FrameName.gem(2, Special.None), FrameName.chain(1)] },
  [Track.Pearls]: { frames: [FrameName.Pearl] },
  [Track.FallingStars]: { frames: [FrameName.FallingStar] },
  [Track.Meteors]: { frames: [FrameName.Meteor] },
  [Track.ThreeStars]: { svg: star(-1.6, 7.5, 0.55) + star(6.6, 1.5, 0.55) + star(14.8, 7.5, 0.55) },
  [Track.HardFirst]: { svg: '<path d="M12 2c1.2 4.2 6.4 6.2 6.4 12.2a6.4 6.4 0 0 1-12.8 0c0-3.2 1.9-5.3 3.3-6.4 0 2.2 1 3.4 2.2 3.4 0-4.3-1-6.4 .9-9.2z"/>' },
  [Track.Edge]: { svg: '<path d="M6 2h12v2.2c0 4-4.2 5.8-4.2 7.8s4.2 3.8 4.2 7.8V22H6v-2.2c0-4 4.2-5.8 4.2-7.8S6 8.2 6 4.2z"/>' },
  [Track.Margin]: { svg: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1.4 5h2.8v3.6H17v2.8h-3.6V17h-2.8v-3.6H7v-2.8h3.6z"/>' },
  [Track.Comeback]: { svg: '<path d="M3.5 20.5c0-8.4 5.2-12.6 11.4-12.6V3.6l6.3 6.3-6.3 6.3v-4.1c-4.1 0-8.3 2-11.4 8.4z"/>' },
  [Track.Streak]: { svg: '<path d="M13.4 1.8 4 14.2h6.2l-1.4 8 9.6-12.6h-6.3z"/>' },
  [Track.Starfall]: { svg: star(8.4, -0.6, 0.64) + stroke('M2.5 21.5l8.6-8.6', 2.4) + stroke('M2.8 14.6l4.6-4.6M9.4 21.2l4.6-4.6', 1.6, ' opacity="0.6"') },
};

/** Each possibility's picture: one or two sprites, or a glyph. */
const THING_ICONS: Record<Possibility, string[] | { svg: string }> = {
  line: [FrameName.gem(3, Special.LineH)],
  bomb: [FrameName.gem(4, Special.Bomb)],
  prism: [FrameName.Prism],
  'prism-plain': [FrameName.Prism, FrameName.gem(0, Special.None)],
  'line-line': [FrameName.gem(3, Special.LineH), FrameName.gem(1, Special.LineV)],
  'bomb-line': [FrameName.gem(2, Special.LineH), FrameName.gem(4, Special.Bomb)],
  'bomb-bomb': [FrameName.gem(5, Special.Bomb), FrameName.gem(0, Special.Bomb)],
  'prism-line': [FrameName.Prism, FrameName.gem(1, Special.LineH)],
  'prism-bomb': [FrameName.Prism, FrameName.gem(1, Special.Bomb)],
  'prism-prism': [FrameName.Prism, FrameName.Prism],
  star: [FrameName.FallingStar],
  meteor: [FrameName.Meteor],
  ice: [FrameName.ice(1)],
  crate: [FrameName.crate(3)],
  chain: [FrameName.gem(2, Special.None), FrameName.chain(1)],
  pearl: [FrameName.Pearl],
  'double-goal': { svg: '<text x="12" y="17.5" text-anchor="middle" font-size="16" font-weight="900">2</text>' },
};

/** The board forms in the atlas: the plain board, the templates, the generators. */
const FAMILIES = [PLAIN, ...ARCHETYPES.map((a) => a.name)];

const fmt = (n: number): string => Math.floor(n).toLocaleString('ru-RU');
const glyph = (svg: string): string => `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;

function trackIcon(track: Track, icon: IconOf): string {
  const spec = TRACK_ICONS[track];
  return 'frames' in spec ? spec.frames.map((frame) => `<img src="${icon(frame)}" alt="">`).join('') : glyph(spec.svg);
}

function thingIcon(p: Possibility, icon: IconOf): string {
  const spec = THING_ICONS[p];
  if (!Array.isArray(spec)) return glyph(spec.svg);
  return spec.map((frame) => `<img src="${icon(frame)}" alt="">`).join('');
}

/**
 * A track's badge: its icon in a frame of its tier's color, gray before the first tier, a ring more each round;
 * the tier's number at its corner. `up`: the tier was just reached: in gold, the number before it (none before the
 * first) leaves upward as the new one comes up from below.
 */
function badgeHtml(track: Track, tiers: number, icon: IconOf, cls = '', up = false): string {
  if (tiers === 0) return `<span class="tier-badge ${cls}">${trackIcon(track, icon)}</span>`;
  const g = GRADES[(tiers - 1) % GRADES.length];
  const rings = Math.floor((tiers - 1) / GRADES.length);
  const shadow = Array.from({ length: rings }, (_, k) => `0 0 0 ${RING_PX * (k + 1)}px ${k % 2 === 0 ? g.light : g.base}`).join(', ');
  const num = up ? `<i class="tier-num">${tiers > 1 ? `<b class="old">${tiers - 1}</b>` : ''}<b class="new">${tiers}</b></i>` : `<i class="tier-num">${tiers}</i>`;
  return `<span class="tier-badge lit${up ? ' up' : ''} ${cls}" style="--tier:${g.base};--tier-light:${g.light};--tier-dark:${g.dark}${shadow ? `;--rings:${shadow}` : ''}">${trackIcon(track, icon)}${num}</span>`;
}

function barHtml(fill: number, from = fill): string {
  return `<span class="pr-bar"><i style="--from:${from.toFixed(3)};--to:${fill.toFixed(3)}"></i></span>`;
}

/**
 * A track's name and how far along its step it is, in percent; the bar; under it the step's start at the left, its
 * end at the right, and the count between them, as near under the fill's end as the two leave room for.
 */
function bodyHtml(s: TrackStatus, bar: string): string {
  const f = Math.min(1, Math.max(0, s.fill));
  return `<div class="pr-body"><div class="pr-line"><span>${S.progress.tracks[s.track].name}</span><b>${Math.floor(f * 100)}%</b></div>${bar}<div class="pr-foot" style="--f:${f.toFixed(3)}">
    <small>${fmt(s.prev)}</small><i></i><small class="now">${fmt(s.value)}</small><i></i><small>${fmt(s.next)}</small></div></div>`;
}

/** A track's row: its badge and body. */
function rowHtml(state: ProgressState, track: Track, icon: IconOf, cls = ''): string {
  const s = statusOf(state, track);
  return `<div class="pr-row ${cls}" data-track="${track}">${badgeHtml(track, s.tiers, icon)}${bodyHtml(s, barHtml(s.fill))}</div>`;
}

function formHtml(family: string, mark: FormMark | undefined): string {
  const name = S.progress.families[family] ?? family;
  if (!mark) return `<div class="pr-form"><span class="pr-form-pic unknown">${S.progress.unknown}</span><small>${S.progress.unknown}</small></div>`;
  const cells: string[] = [];
  for (let i = 0; i < mark.mask.length; i++) {
    if (mark.mask[i] !== '1') continue;
    cells.push(`<rect x="${(i % mark.cols) + 0.1}" y="${Math.floor(i / mark.cols) + 0.1}" width="0.8" height="0.8" rx="0.2"/>`);
  }
  return `<div class="pr-form${mark.three ? ' three' : ''}"><svg class="pr-form-pic" viewBox="0 0 ${mark.cols} ${mark.rows}" aria-hidden="true">${cells.join('')}</svg><small>${name}</small></div>`;
}

/** The achievements screen: the levels and days on top, milestones, achievements, the collection, the atlas. */
export function achievementsHtml(state: ProgressState, icon: IconOf): string {
  const rows = (group: Group): string =>
    TRACK_IDS.filter((t) => TRACKS[t].group === group && t !== Track.Levels && t !== Track.Days)
      .map((t) => rowHtml(state, t, icon))
      .join('');
  const hero = [Track.Levels, Track.Days].map((t) => rowHtml(state, t, icon, 'hero')).join('');
  const things = POSSIBILITIES.map((p) => {
    const got = state.found.includes(p);
    const { name, how } = S.progress.things[p];
    return `<div class="pr-thing${got ? ' got' : ''}"><span class="pr-thing-pic">${thingIcon(p, icon)}</span><span>${name}</span>${got ? '' : `<small>${how}</small>`}</div>`;
  }).join('');
  const forms = FAMILIES.map((f) => formHtml(f, state.forms[f])).join('');
  const won = FAMILIES.filter((f) => state.forms[f]).length;
  return `${hero}
    <h3>${S.progress.milestones}</h3>${rows(Group.Milestone)}
    <h3>${S.progress.achievements}</h3>${rows(Group.Achievement)}
    <h3>${S.progress.possibilities} · ${S.progress.count(state.found.length, POSSIBILITIES.length)}</h3><div class="pr-things">${things}</div>
    <h3>${S.progress.forms} · ${S.progress.count(won, FAMILIES.length)}</h3><div class="pr-forms">${forms}</div>`;
}

const RING_R = 21;
const RING_LEN = 2 * Math.PI * RING_R;

/** The title's way in: a star in a ring that fills toward the nearest tier, the tiers taken under it; it shimmers with news. */
export function medalHtml(state: ProgressState, action: string): string {
  const fill = nearest(state).fill;
  return `<button class="btn icon corner left medal${hasNews(state) ? ' news' : ''}" data-action="${action}" aria-label="${S.progress.title}">
    <svg class="medal-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="${RING_R}"/><circle class="arc" cx="24" cy="24" r="${RING_R}" stroke-dasharray="${(fill * RING_LEN).toFixed(1)} ${RING_LEN.toFixed(1)}"/></svg>
    ${glyph(star(0, 0, 1))}<b>${totalTiers(state)}</b></button>`;
}

/**
 * Under the win card's stars: the tiers this win reached, popping in one by one, then the one almost there,
 * laid out as its row on the achievements screen.
 * Each opens the achievements screen at its track (`action`, the track as the item).
 */
export function winProgressHtml(reached: Reached[], almost: Almost | null, icon: IconOf, action: string): string {
  const shown = reached.slice(0, MAX_BADGES);
  const badges = shown
    .map(
      (r, k) =>
        `<button class="win-tier" style="--i:${k}" data-action="${action}" data-item="${r.track}">${badgeHtml(r.track, r.tier + 1, icon, '', true)}<small>${S.progress.tracks[r.track].short} · ${fmt(r.value)}</small></button>`,
    )
    .join('');
  const more = reached.length > MAX_BADGES ? `<span class="win-tier more" style="--i:${MAX_BADGES}">${S.progress.more(reached.length - MAX_BADGES)}</span>` : '';
  const near = almost
    ? `<button class="win-almost" data-action="${action}" data-item="${almost.status.track}">${badgeHtml(almost.status.track, almost.status.tiers, icon)}${bodyHtml(almost.status, barHtml(almost.status.fill, almost.from))}</button>`
    : '';
  return reached.length > 0 || near ? `<div class="win-progress">${badges ? `<div class="win-tiers">${badges}${more}</div>` : ''}${near}</div>` : '';
}

const MAX_BADGES = 3;
/** the toast's check over a full bar */
const CHECK = '<svg class="pt-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2L18.5 8"/></svg>';

/** A point on the screen a gain flies from, and the color of what was there (NO_COLOR: no piece). */
export interface FlightSource {
  x: number;
  y: number;
  color: number;
}

/** pieces of one gain flying into its toast at most, each carrying a share of it */
const MAX_FLIGHTS = 6;
const FLIGHT_GAP_MS = 45;
const FLIGHT_MS: [number, number] = [520, 720];
const FLIGHT_SAMPLES = 12;
/** a toast leaves after this long without a landing; a note after this long */
const LINGER_MS = 1500;
const NOTE_MS = 1700;
/** a toast clear of the board's cells hides nothing: it stays this many times as long, to be read at leisure */
const CLEAR_LINGER = 5;
/** a landing's buzz at most this often, over all toasts */
const BUZZ_MS = 100;
/** toasts on screen at most: the oldest leaves for a new one */
const MAX_TOASTS = 4;
/** a toast's height and the gap over it: one step of the stack */
const STACK_STEP = 48;
/** a toast slides in from and out to this far left, a little smaller */
const SLIDE_PX = 14;
const SLIDE_SCALE = 0.9;
const LEAVE_MS = 260;
/**
 * The toast's bar and the scale under it are this wide (as in the styles). Where one unit would move it less than MIN_UNIT_PX, the bar zooms
 * into the step's end: it starts late enough that the last stretch takes its last 1 − LEAD_IN.
 */
const BAR_PX = 100;
const MIN_UNIT_PX = 2;
const LEAD_IN = 0.35;

/** the scale's decimals at most: past them a single unit may not move the shown percent, but a landing still does */
const MAX_DIGITS = 2;

/**
 * Decimals of a step's percent that one unit of the count moves: none up to a step of 100, one up to 1000, and so on.
 * Rounded down at them, a share under the full step never shows as 100%.
 */
function digitsOf(step: number): number {
  return Math.min(MAX_DIGITS, Math.max(0, Math.ceil(Math.log10(step / 100))));
}

/** A share of the step in percent, rounded down at `digits` decimals. */
function percent(share: number, digits: number): string {
  const k = 10 ** digits;
  // The epsilon keeps a share that is exact on paper, like 29%, from flooring a hair below it.
  return `${(Math.floor(share * 100 * k + 1e-9) / k).toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

/**
 * One toast of the stack: a track's (or a first sight's) icon and its bar, with its own timer. The bar spans the step
 * from a point (0% of it, or zoomed, close to its end) to 100%. Under it, in small type and in percent of the step:
 * its start, its end, and between them the count, moving with the fill's end as an achievement row's does.
 */
class Toast {
  public readonly el: HTMLElement;
  public readonly iconEl: HTMLElement;
  private readonly barEl: HTMLElement;
  private readonly fillEl: HTMLElement;
  private readonly scaleEl: HTMLElement;
  private readonly fromEl: HTMLElement;
  private readonly nowEl: HTMLElement;
  /** the bar's fill as shown, 0…1 */
  public fill = 0;
  public value = 0;
  /** the counts at the step's start, at the bar's start and at its end: the tier it heads for */
  private prev = 0;
  private from = 0;
  private next = 1;
  /** the scale's decimals, for this step */
  private digits = 0;
  /** gains still flying in: the toast stays for them */
  public flying = 0;
  /** in: slid in and shown; out: on its way, no longer in the stack */
  public shown = false;
  /** the bar went full on a tier: the next gain starts it over at the new tier */
  public done = false;
  public timer = 0;

  public constructor(
    public readonly key: string,
    icon: string,
    label: string | null,
  ) {
    this.el = document.createElement('div');
    this.el.className = `progress-toast${label !== null ? ' note' : ''}`;
    this.el.innerHTML = `<span class="pt-icon">${icon}</span><span class="pt-meter"><span class="pt-bar"><i></i></span><span class="pt-scale"><small></small><i></i><small class="now"></small><i></i><small>100%</small></span></span><span class="pt-label"></span>${CHECK}`;
    this.iconEl = this.el.querySelector('.pt-icon')!;
    this.barEl = this.el.querySelector('.pt-bar')!;
    this.fillEl = this.el.querySelector('.pt-bar i')!;
    this.scaleEl = this.el.querySelector('.pt-scale')!;
    [this.fromEl, this.nowEl] = this.scaleEl.querySelectorAll('small');
    if (label !== null) this.el.querySelector('.pt-label')!.textContent = label;
  }

  /**
   * Starts on a tier at `at`: the bar spans the whole step if one unit moves it enough, else it starts where the last
   * `stretch` (what the toast shows on) begins at LEAD_IN of its width. Its start goes under it in percent of the step.
   */
  public begin(at: TrackStatus, stretch: number): void {
    const step = at.next - at.prev;
    this.prev = at.prev;
    this.next = at.next;
    this.from = BAR_PX / step < MIN_UNIT_PX ? at.next - stretch / (1 - LEAD_IN) : at.prev;
    this.digits = digitsOf(step);
    this.fromEl.textContent = percent((this.from - at.prev) / step, this.digits);
    this.set(at.value, false);
  }

  /** The bar at `value`, full at the tier; the count under it follows the fill's end. */
  public set(value: number, animate: boolean): void {
    this.value = value;
    this.fill = Math.min(1, Math.max(0, (value - this.from) / (this.next - this.from)));
    this.fillEl.classList.toggle('instant', !animate);
    this.fillEl.style.setProperty('--to', this.fill.toFixed(3));
    this.scaleEl.classList.toggle('instant', !animate);
    this.scaleEl.style.setProperty('--f', this.fill.toFixed(3));
    this.nowEl.textContent = percent(Math.min(1, (value - this.prev) / (this.next - this.prev)), this.digits);
  }

  /** A piece landed: the bar swells a moment, so even a small step is felt. */
  public blink(): void {
    this.barEl.animate([{ transform: 'scaleY(1.7)' }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' });
  }

  /** At slot `k` of the stack from the bottom, slid in or out. */
  public place(k: number): void {
    const x = this.shown ? 0 : -SLIDE_PX;
    const scale = this.shown ? 1 : SLIDE_SCALE;
    this.el.style.transform = `translate(${x}px, ${-k * STACK_STEP}px) scale(${scale})`;
    this.el.classList.toggle('on', this.shown);
  }
}

/**
 * The toasts in the booster bar at the screen's bottom, at its left (plans/22), stacked: each track on its last stretch to a tier gets its own,
 * with its icon and a thin bar, zoomed into the step's end where the whole step would not visibly move. Its pieces fly
 * in from their cells, each landing fills the bar a share, makes it blink and gives a tap
 * of feedback. Every toast keeps its own timer: one still fed stays, one no longer fed leaves, and the ones over it
 * slide down into its place. One over the board's cells leaves soon, so the board is seen again; one clear of them
 * stays CLEAR_LINGER times as long, judged by its slot whenever its timer starts. A thing seen for the first time gets a toast of its own with its name.
 * Everything moves by transform and opacity, the flights are Web Animations: the compositor runs them.
 */
export class ProgressToasts {
  /** bottom first: the oldest */
  private stack: Toast[] = [];
  private lastBuzz = 0;

  public constructor(
    private readonly parent: HTMLElement,
    private readonly layer: HTMLElement,
    private readonly icon: IconOf,
    /** whether the flights are on (the effects menu can switch them off) */
    private readonly on: () => boolean,
    /** a landing's sound, by how full its bar is */
    private readonly tick: (fill: number) => void,
    /** whether a box on the screen lies over the board's cells */
    private readonly coversBoard: (box: ScreenBox) => boolean,
  ) {}

  /** A gain on `track` from `before` to `after`; `crossed`: it reached a tier, so the bar fills up and gets a check. */
  public feed(track: Track, before: TrackStatus, after: TrackStatus, stretch: number, crossed: boolean, sources: FlightSource[]): void {
    let toast = this.stack.find((t) => t.key === track);
    if (!toast) {
      toast = this.open(track, trackIcon(track, this.icon), null);
      toast.begin(before, stretch);
    } else if (toast.done) {
      toast.begin(before, stretch);
    }
    toast.done = false;
    toast.el.classList.remove('done');
    window.clearTimeout(toast.timer);
    if (!this.on() || sources.length === 0) {
      toast.set(after.value, true);
      this.settle(toast, crossed);
      return;
    }
    const t = toast;
    const startValue = t.value;
    const picks = spread(sources, MAX_FLIGHTS);
    const z = center(t.iconEl);
    t.flying++;
    let landed = 0;
    let longest = 0;
    const fragment = document.createDocumentFragment();
    const landings = picks.map((src, k) => {
      const el = document.createElement('i');
      el.className = 'pt-spark';
      if (src.color !== NO_COLOR) el.style.setProperty('--c', GEM_PALETTES[src.color].base);
      fragment.append(el);
      const duration = FLIGHT_MS[0] + Math.random() * (FLIGHT_MS[1] - FLIGHT_MS[0]);
      const delay = k * FLIGHT_GAP_MS;
      longest = Math.max(longest, delay + duration);
      const anim = el.animate(arc(src, z), { duration, delay, fill: 'backwards', easing: 'ease-in' });
      return anim.finished.then(() => {
        el.remove();
        landed++;
        const share = landed / picks.length;
        t.set(startValue + (after.value - startValue) * share, true);
        this.land(t);
      });
    });
    this.layer.append(fragment);
    perfFlagFor('hud', longest);
    void Promise.all(landings).then(() => {
      t.flying--;
      this.settle(t, crossed);
    });
  }

  /** A thing seen for the first time: its picture and name in a toast of its own, a moment. */
  public note(p: Possibility): void {
    const key = `note:${p}`;
    if (this.stack.some((t) => t.key === key)) return;
    const toast = this.open(key, thingIcon(p, this.icon), S.progress.found(S.progress.things[p].name));
    this.linger(toast, NOTE_MS);
  }

  /** Every toast off the screen at once: the level is over. */
  public hide(): void {
    for (const t of this.stack) {
      window.clearTimeout(t.timer);
      t.el.remove();
    }
    this.stack = [];
  }

  /** A new toast on top of the stack, sliding in on the next frame; the oldest leaves when the stack is full. */
  private open(key: string, icon: string, label: string | null): Toast {
    if (this.stack.length >= MAX_TOASTS) this.leave(this.stack[0]);
    const toast = new Toast(key, icon, label);
    this.stack.push(toast);
    toast.place(this.stack.length - 1);
    this.parent.append(toast.el);
    requestAnimationFrame(() => {
      if (!this.stack.includes(toast)) return;
      toast.shown = true;
      this.restack();
    });
    return toast;
  }

  /** The gains have landed: a tier gets its check; the toast leaves after a while unless it is fed again. */
  private settle(toast: Toast, crossed: boolean): void {
    if (crossed) {
      toast.done = true;
      toast.el.classList.add('done');
    }
    this.linger(toast, LINGER_MS);
  }

  /** The toast leaves after `ms`, or CLEAR_LINGER times as long where its slot keeps it clear of the board's cells. */
  private linger(toast: Toast, ms: number): void {
    window.clearTimeout(toast.timer);
    const wait = this.coversBoard(this.slotBox(toast)) ? ms : ms * CLEAR_LINGER;
    toast.timer = window.setTimeout(() => {
      if (toast.flying === 0) this.leave(toast);
      else this.linger(toast, ms);
    }, wait);
  }

  /**
   * Where the toast rests in its slot, client pixels: its layout box (offsets from the bar, which places it) moved up by
   * the slot, as it stands once slid in; the slide on its way there does not count.
   */
  private slotBox(toast: Toast): ScreenBox {
    const bar = this.parent.getBoundingClientRect();
    const { el } = toast;
    const left = bar.left + this.parent.clientLeft + el.offsetLeft;
    const top = bar.top + this.parent.clientTop + el.offsetTop - this.stack.indexOf(toast) * STACK_STEP;
    return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
  }

  /** The toast slides out; the ones over it slide down into its place. */
  private leave(toast: Toast): void {
    const k = this.stack.indexOf(toast);
    if (k < 0) return;
    window.clearTimeout(toast.timer);
    this.stack.splice(k, 1);
    toast.shown = false;
    toast.place(k);
    window.setTimeout(() => toast.el.remove(), LEAVE_MS);
    this.restack();
  }

  private restack(): void {
    this.stack.forEach((t, k) => t.place(k));
  }

  /** A piece landed: the icon gulps it, a light buzz and a tick that rises with the fill. */
  private land(toast: Toast): void {
    toast.iconEl.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(0.2, 1.8, 0.4, 1)' });
    toast.blink();
    this.tick(toast.fill);
    const now = performance.now();
    if (now - this.lastBuzz < BUZZ_MS) return;
    this.lastBuzz = now;
    haptic(Haptic.Light);
  }
}

/** `count` of the sources at most, spread evenly over them. */
function spread<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_, k) => items[Math.floor(((k + 0.5) * items.length) / count)]);
}

function center(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** A quadratic arc that rises off the cell and drops into the toast; the piece pops in and shrinks into it. */
function arc(a: { x: number; y: number }, z: { x: number; y: number }): Keyframe[] {
  const c = { x: (a.x + z.x) / 2 + (Math.random() - 0.5) * 120, y: Math.min(a.y, z.y) - 60 - Math.random() * 80 };
  const frames: Keyframe[] = [];
  for (let i = 0; i <= FLIGHT_SAMPLES; i++) {
    const u = i / FLIGHT_SAMPLES;
    const v = 1 - u;
    const x = v * v * a.x + 2 * v * u * c.x + u * u * z.x;
    const y = v * v * a.y + 2 * v * u * c.y + u * u * z.y;
    const scale = i === 0 ? 0.4 : i === 1 ? 1.3 : 1.1 - 0.6 * u;
    frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(2)})`, opacity: i === 0 ? 0 : 1 });
  }
  return frames;
}

const CONFETTI = 90;
const CONFETTI_WAVE_MS = 650;
const CONFETTI_MS: [number, number] = [2200, 3600];
const BURST_SPARKS = 24;

/**
 * Tiers rare enough for a screen of their own, shown once the level is over: a card for about one a day,
 * fireworks for a week or more. The top tier's badge leads, its color lights the rays.
 */
export function congratsHtml(reached: Reached[], grand: boolean, icon: IconOf, action: string): string {
  const g = topGrade(reached);
  const shown = reached.slice(0, MAX_BADGES);
  const badges = shown.map((r, k) => `<span class="win-tier" style="--i:${k}">${badgeHtml(r.track, r.tier + 1, icon, k === 0 ? 'big' : '', true)}</span>`).join('');
  const names = shown.map((r) => `<p class="cg-name"><b>${fmt(r.value)}</b> ${S.progress.tracks[r.track].name}</p>`).join('');
  const more = reached.length > MAX_BADGES ? `<p class="cg-name">${S.progress.more(reached.length - MAX_BADGES)}</p>` : '';
  return `<div class="card congrats${grand ? ' grand' : ''}" style="--tier:${g.base};--tier-light:${g.light}">
    <i class="rays"></i>
    <h2>${grand ? S.progress.grand : S.progress.card}</h2>
    <div class="win-tiers">${badges}</div>
    ${names}${more}
    <button class="btn primary big" data-action="${action}">${S.next}</button>
  </div>`;
}

/** The color a congratulation takes: the rarest tier's, the first one's among equals. */
function topGrade(reached: Reached[]): (typeof GRADES)[number] {
  const top = reached.find((r) => r.rank === Rank.Grand) ?? reached[0];
  return GRADES[top.tier % GRADES.length];
}

/**
 * Fireworks over a grand tier's card: two waves of confetti fall from the top in the gems' colors and the tier's own,
 * sparks burst out of the middle. Every piece is one Web Animation of transform and opacity, gone when it ends.
 */
export function confetti(layer: HTMLElement, reached: Reached[]): void {
  const tier = topGrade(reached).base;
  const colors = [...GEM_PALETTES.map((p) => p.base), tier, '#ffffff'];
  const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];
  const fragment = document.createDocumentFragment();
  let longest = 0;
  for (let k = 0; k < CONFETTI; k++) {
    const el = document.createElement('i');
    el.className = `confetti ${pick(['strip', 'dot', 'star'])}`;
    el.style.setProperty('--c', pick(colors));
    fragment.append(el);
    const x = Math.random() * innerWidth;
    const drift = (Math.random() - 0.5) * 160;
    const spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720);
    const duration = CONFETTI_MS[0] + Math.random() * (CONFETTI_MS[1] - CONFETTI_MS[0]);
    const delay = (k % 2) * CONFETTI_WAVE_MS + Math.random() * 400;
    longest = Math.max(longest, delay + duration);
    const anim = el.animate(
      [
        { transform: `translate(${x.toFixed(0)}px, -30px) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${(x + drift / 2).toFixed(0)}px, ${(innerHeight * 0.5).toFixed(0)}px) rotate(${(spin / 2).toFixed(0)}deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${(x + drift).toFixed(0)}px, ${(innerHeight + 30).toFixed(0)}px) rotate(${spin.toFixed(0)}deg)`, opacity: 0.6 },
      ],
      { duration, delay, easing: 'cubic-bezier(0.3, 0.2, 0.6, 1)', fill: 'backwards' },
    );
    void anim.finished.then(() => el.remove());
  }
  const cx = innerWidth / 2;
  const cy = innerHeight * 0.4;
  for (let k = 0; k < BURST_SPARKS; k++) {
    const el = document.createElement('i');
    el.className = 'confetti spark-dot';
    el.style.setProperty('--c', k % 3 === 0 ? '#ffffff' : tier);
    fragment.append(el);
    const angle = (k / BURST_SPARKS) * Math.PI * 2 + Math.random() * 0.3;
    const far = 120 + Math.random() * 120;
    const anim = el.animate(
      [
        { transform: `translate(${cx}px, ${cy}px) scale(1.4)`, opacity: 1 },
        { transform: `translate(${(cx + Math.cos(angle) * far).toFixed(0)}px, ${(cy + Math.sin(angle) * far).toFixed(0)}px) scale(0.2)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 400, delay: 150, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)', fill: 'backwards' },
    );
    void anim.finished.then(() => el.remove());
  }
  layer.append(fragment);
  perfFlagFor('hud', longest);
}
