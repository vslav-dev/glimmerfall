import { NO_COLOR, Special } from '@/core/types';
import { ARCHETYPES, PLAIN } from '@/gen/shapes';
import { Haptic, haptic } from '@/platform/platform';
import {
  type Almost,
  type FormMark,
  Group,
  hasNews,
  nearest,
  newTracks,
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

/** A frame's image as a data URL (cached by the caller). */
export type IconOf = (frame: string) => string;

/** A tier's frame walks through the gems' colors, green to gold; each new round adds a ring. */
const GRADES = [2, 5, 3, 4, 0, 1].map((k) => GEM_PALETTES[k]);
const RING_PX = 3;

const star = (x: number, y: number, s: number): string => `<path transform="translate(${x} ${y}) scale(${s})" d="${STAR_PATH}"/>`;
const stroke = (d: string, w: number, extra = ''): string => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round"${extra}/>`;

/** Each track's icon: a game sprite where one fits, else a glyph. */
const TRACK_ICONS: Record<Track, { frame: string } | { svg: string }> = {
  [Track.Levels]: { svg: '<circle cx="5" cy="17.5" r="2.6"/><circle cx="12" cy="13" r="2.6"/><circle cx="19" cy="8" r="3.6"/>' },
  [Track.Days]: { svg: `<circle cx="12" cy="12" r="4.6"/>${stroke('M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8', 2)}` },
  [Track.Stars]: { svg: star(0, 0, 1) },
  [Track.Gems]: { frame: FrameName.gem(0, Special.None) },
  [Track.Specials]: { frame: FrameName.gem(4, Special.Bomb) },
  [Track.Combos]: { frame: FrameName.Prism },
  [Track.Obstacles]: { frame: FrameName.crate(3) },
  [Track.Boosters]: { frame: FrameName.FallingStar },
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
  'prism-special': [FrameName.Prism, FrameName.gem(1, Special.Bomb)],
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
  return 'frame' in spec ? `<img src="${icon(spec.frame)}" alt="">` : glyph(spec.svg);
}

function thingIcon(p: Possibility, icon: IconOf): string {
  const spec = THING_ICONS[p];
  if (!Array.isArray(spec)) return glyph(spec.svg);
  return spec.map((frame) => `<img src="${icon(frame)}" alt="">`).join('');
}

/** A track's badge: its icon in a frame of its tier's color, gray before the first tier, a ring more each round. */
function badgeHtml(track: Track, tiers: number, icon: IconOf, cls = ''): string {
  if (tiers === 0) return `<span class="tier-badge ${cls}">${trackIcon(track, icon)}</span>`;
  const g = GRADES[(tiers - 1) % GRADES.length];
  const rings = Math.floor((tiers - 1) / GRADES.length);
  const shadow = Array.from({ length: rings }, (_, k) => `0 0 0 ${RING_PX * (k + 1)}px ${k % 2 === 0 ? g.light : g.base}`).join(', ');
  return `<span class="tier-badge lit ${cls}" style="--tier:${g.base};--tier-light:${g.light};--tier-dark:${g.dark}${shadow ? `;--rings:${shadow}` : ''}">${trackIcon(track, icon)}</span>`;
}

function barHtml(fill: number, from = fill): string {
  return `<span class="pr-bar"><i style="--from:${from.toFixed(3)};--to:${fill.toFixed(3)}"></i></span>`;
}

function rowHtml(state: ProgressState, track: Track, icon: IconOf, fresh: boolean, cls = ''): string {
  const s = statusOf(state, track);
  const name = S.progress.tracks[track].name;
  const sub = TRACKS[track].record ? `${S.progress.now(state.runs[track as keyof ProgressState['runs']])} · ` : '';
  const value = TRACKS[track].record ? S.progress.best(s.value) : fmt(s.value);
  return `<div class="pr-row ${cls}${fresh ? ' fresh' : ''}">${badgeHtml(track, s.tiers, icon)}<div class="pr-body">
    <div class="pr-line"><span>${name}</span><b>${value}</b></div>${barHtml(s.fill)}<small>${sub}${S.progress.next(s.next)}</small></div></div>`;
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
  const fresh = newTracks(state);
  const rows = (group: Group): string =>
    TRACK_IDS.filter((t) => TRACKS[t].group === group && t !== Track.Levels && t !== Track.Days)
      .map((t) => rowHtml(state, t, icon, fresh.has(t)))
      .join('');
  const hero = [Track.Levels, Track.Days].map((t) => rowHtml(state, t, icon, fresh.has(t), 'hero')).join('');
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

/** Under the win card's stars: the tiers this win reached, popping in one by one, then the one almost there. */
export function winProgressHtml(reached: Reached[], almost: Almost | null, icon: IconOf): string {
  const shown = reached.slice(0, MAX_BADGES);
  const badges = shown
    .map((r, k) => `<span class="win-tier" style="--i:${k}">${badgeHtml(r.track, r.tier + 1, icon)}<small>${S.progress.tracks[r.track].short} · ${fmt(r.value)}</small></span>`)
    .join('');
  const more = reached.length > MAX_BADGES ? `<span class="win-tier more" style="--i:${MAX_BADGES}">${S.progress.more(reached.length - MAX_BADGES)}</span>` : '';
  const near = almost
    ? `<div class="win-almost">${badgeHtml(almost.status.track, almost.status.tiers, icon, 'small')}<div class="pr-body"><small>${S.progress.almost(
        almost.status.next - almost.status.value,
        almost.status.next,
        S.progress.tracks[almost.status.track].short,
      )}</small>${barHtml(almost.status.fill, almost.from)}</div></div>`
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

/** pieces of one gain flying into the toast at most, each carrying a share of it */
const MAX_FLIGHTS = 6;
const FLIGHT_GAP_MS = 45;
const FLIGHT_MS: [number, number] = [520, 720];
const FLIGHT_SAMPLES = 12;
/** the toast leaves after this long without a landing */
const LINGER_MS = 1500;
const NOTE_MS = 1700;
/** a landing's buzz at most this often */
const BUZZ_MS = 100;

/**
 * The toast under the board, at its left (plans/22): a track's icon and a thin bar, shown on its last stretch to a
 * tier. The pieces that feed it fly in from their cells, each landing fills the bar a share and gives a tap of
 * feedback; it leaves soon after the last. A thing seen for the first time shows in the same spot with its name.
 * Flights are Web Animations of transform and opacity, like the boosters' sparks: the compositor runs them.
 */
export class ProgressToast {
  private readonly el: HTMLElement;
  private readonly iconEl: HTMLElement;
  private readonly fillEl: HTMLElement;
  private readonly labelEl: HTMLElement;
  /** the track on show, null for a note or nothing */
  private track: Track | null = null;
  private fill = 0;
  private hideTimer = 0;
  private lastBuzz = 0;
  /** gains still flying in; a new track waits for them */
  private flying = 0;

  public constructor(
    parent: HTMLElement,
    private readonly layer: HTMLElement,
    private readonly icon: IconOf,
    /** whether the flights are on (the effects menu can switch them off) */
    private readonly on: () => boolean,
    /** a landing's sound, by how full the bar is */
    private readonly tick: (fill: number) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'progress-toast';
    this.el.innerHTML = `<span class="pt-icon"></span><span class="pt-bar"><i></i></span><span class="pt-label"></span>${CHECK}`;
    parent.append(this.el);
    this.iconEl = this.el.querySelector('.pt-icon')!;
    this.fillEl = this.el.querySelector('.pt-bar i')!;
    this.labelEl = this.el.querySelector('.pt-label')!;
  }

  /**
   * A gain on `track` from `before` to `after`; `crossed`: it reached a tier, so the bar fills up. Another track on show
   * keeps the spot unless this one crosses. Resolves once every piece has landed.
   */
  public feed(track: Track, before: TrackStatus, after: TrackStatus, crossed: boolean, sources: FlightSource[]): Promise<void> {
    if (this.track !== track) {
      if (this.track !== null && this.flying > 0 && !crossed) return Promise.resolve();
      this.track = track;
      this.el.classList.remove('note');
      this.iconEl.innerHTML = trackIcon(track, this.icon);
      this.setFill(before.fill, false);
    }
    this.show();
    const target = crossed ? 1 : after.fill;
    if (!this.on() || sources.length === 0) {
      this.setFill(target, true);
      this.linger();
      return Promise.resolve();
    }
    const start = this.fill;
    const picks = spread(sources, MAX_FLIGHTS);
    const z = center(this.iconEl);
    this.flying++;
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
        if (this.track !== track) return;
        this.setFill(start + ((target - start) * landed) / picks.length, true);
        this.land();
      });
    });
    this.layer.append(fragment);
    perfFlagFor('hud', longest);
    return Promise.all(landings).then(() => {
      this.flying--;
      this.linger();
      // A tier reached: a check over the full bar, and the bar starts over at the new tier as it leaves.
      if (crossed && this.track === track) {
        this.el.classList.add('done');
        this.fill = after.fill;
      }
    });
  }

  /** A thing seen for the first time: its picture and name, a moment. */
  public note(p: Possibility): void {
    if (this.flying > 0) return;
    this.track = null;
    this.el.classList.add('note');
    this.iconEl.innerHTML = thingIcon(p, this.icon);
    this.labelEl.textContent = S.progress.found(S.progress.things[p].name);
    this.show();
    this.linger(NOTE_MS);
  }

  /** Off the screen at once: the level is over. */
  public hide(): void {
    window.clearTimeout(this.hideTimer);
    this.el.classList.remove('on');
    this.track = null;
  }

  private show(): void {
    window.clearTimeout(this.hideTimer);
    this.el.classList.remove('done');
    this.el.classList.add('on');
  }

  private linger(ms = LINGER_MS): void {
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (this.flying === 0) this.hide();
    }, ms);
  }

  private setFill(fill: number, animate: boolean): void {
    this.fill = fill;
    this.fillEl.classList.toggle('instant', !animate);
    this.fillEl.style.transform = `scaleX(${Math.min(1, Math.max(0, fill)).toFixed(3)})`;
  }

  /** A piece landed: the icon gulps it, a light buzz and a tick that rises with the fill. */
  private land(): void {
    this.iconEl.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(0.2, 1.8, 0.4, 1)' });
    this.tick(this.fill);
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
  const badges = shown.map((r, k) => `<span class="win-tier" style="--i:${k}">${badgeHtml(r.track, r.tier + 1, icon, k === 0 ? 'big' : '')}</span>`).join('');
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
