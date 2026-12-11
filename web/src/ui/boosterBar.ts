import { type Charges, EARN, level } from '@/app/boosters';
import { type AimedBooster, Booster } from '@/core/types';
import { Glide } from '@/ui/glide';
import { Action } from '@/ui/actions';
import { S } from '@/ui/strings';

/**
 * The fill chases the charge with this time constant: a big gain rushes, then slows as it arrives, but never below
 * CRAWL levels a second, so a whole booster fills in about 0.9 s.
 */
const CHASE_S = 0.25;
const CRAWL = 0.3;
/** a finished booster bursts this long */
const BURST_MS = 520;
const BURST_EASE = 'cubic-bezier(0.2, 1.6, 0.4, 1)';
/** a button gulps each spark that lands in it */
const GULP_MS = 260;
const GULP_FRAMES: Keyframe[] = [
  { transform: 'scale(1)', easing: BURST_EASE },
  { offset: 0.35, transform: 'scale(1.12)', easing: 'ease-out' },
  { transform: 'scale(1)' },
];

/**
 * The rim's arcs, in hundredths of its length: the gap between two of them, as seen. Their round caps reach into
 * the gap by half the stroke each, so the dash gap adds that; one arc closes the ring.
 */
const RIM_GAP = 6;
const RIM_R = 25.5;
/** a lit arc's stroke (an unlit one is thinner, in the styles): the gaps are made for it */
const RIM_STROKE = 4;
const RIM_CAPS = (RIM_STROKE / (2 * Math.PI * RIM_R)) * 100;

/** One arc's length on the rim of a booster that keeps `max`, in hundredths of the rim, and the gap after it. */
function rimArc(max: number): { arc: number; gap: number } {
  const gap = max > 1 ? RIM_GAP + RIM_CAPS : 0;
  return { arc: 100 / max - gap, gap };
}

/**
 * The orb's rim split into one arc per booster that can be kept, the first one from the top clockwise. Each arc is a
 * thin gray track and, over it, its color filling in clockwise (`level`, drawn as the charge grows): full ones are ready.
 */
function rim(max: number): string {
  const { arc, gap } = rimArc(max);
  const circle = (cls: string, k: number, len: number): string =>
    `<circle class="${cls}" cx="27" cy="27" r="${RIM_R}" transform="rotate(-90 27 27)" pathLength="100" stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${-(gap / 2 + k * (arc + gap))}"/>`;
  const arcs = Array.from({ length: max }, (_, k) => circle('track', k, arc) + circle('level empty', k, 0));
  return `<svg class="rim" viewBox="0 0 54 54" aria-hidden="true">${arcs.join('')}</svg>`;
}

/** a press on a booster that moves this far is a drag, not a tap */
const DRAG_PX = 10;

/** A booster dragged out of its button onto the board. */
export interface BoosterDrag {
  /** the drag begins: false when the booster cannot be aimed now, and the press stays a tap */
  start(b: AimedBooster): boolean;
  move(x: number, y: number): void;
  /** let go at this point of the screen, or null when the gesture was cancelled */
  drop(at: { x: number; y: number } | null): void;
}

const ACTIONS: Record<Booster, Action> = { [Booster.Star]: Action.Star, [Booster.Meteor]: Action.Meteor, [Booster.Supernova]: Action.Supernova };

/** A golden star falling down left, three tapered streaks of its tail up right. */
const STAR_ICON = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <defs>
    <linearGradient id="bt-star-tail" gradientUnits="userSpaceOnUse" x1="20" y1="28" x2="44" y2="6">
      <stop offset="0" stop-color="#fff6d0"/><stop offset="0.45" stop-color="#ffd25e" stop-opacity="0.7"/><stop offset="1" stop-color="#ffb030" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="bt-star-body" cx="0.5" cy="0.55" r="0.55">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.4" stop-color="#fff0b0"/><stop offset="0.8" stop-color="#ffc940"/><stop offset="1" stop-color="#f09a1c"/>
    </radialGradient>
  </defs>
  <path d="M22.4 30.6 17.6 25.4 44 6Z" fill="url(#bt-star-tail)"/>
  <path d="M26.1 34.2 23.9 31.8 42 20Z" fill="url(#bt-star-tail)" opacity="0.75"/>
  <path d="M15.1 25.2 12.9 22.8 27 8Z" fill="url(#bt-star-tail)" opacity="0.75"/>
  <path transform="rotate(-14 17 31)" d="M17 19 20.2 26.6 28.4 27.3 22.1 32.7 24.1 40.7 17 36.4 10 40.7 11.9 32.7 5.6 27.3 13.8 26.6Z" fill="url(#bt-star-body)" stroke="#fff4cf" stroke-width="1" stroke-linejoin="round"/>
</svg>`;

/** A hot rock falling down left, its glowing face leading, flames streaming up right. */
const METEOR_ICON = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <defs>
    <linearGradient id="bt-flame-out" gradientUnits="userSpaceOnUse" x1="16" y1="30" x2="46" y2="3">
      <stop offset="0" stop-color="#ff5a1f"/><stop offset="0.55" stop-color="#ff3d2e" stop-opacity="0.55"/><stop offset="1" stop-color="#c2185b" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="bt-flame-in" gradientUnits="userSpaceOnUse" x1="18" y1="30" x2="40" y2="8">
      <stop offset="0" stop-color="#fff1a8"/><stop offset="0.5" stop-color="#ffb347" stop-opacity="0.8"/><stop offset="1" stop-color="#ff7a2a" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="bt-rock" cx="0.3" cy="0.72" r="0.8">
      <stop offset="0" stop-color="#ffc061"/><stop offset="0.3" stop-color="#d4501e"/><stop offset="0.7" stop-color="#57261a"/><stop offset="1" stop-color="#2a130e"/>
    </radialGradient>
  </defs>
  <path d="M8 25C17 13 31 6 46 2 40 14 32 28 23 40Z" fill="url(#bt-flame-out)"/>
  <path d="M12 26C20 16 29 11 40 7 35 16 29 26 22 35Z" fill="url(#bt-flame-in)"/>
  <path d="M28.5 30 25.2 36.1 19.9 40.8 13.4 38 8.3 33.5 8.9 26.7 12.7 20.7 19.6 21.1 25.8 23.5Z" fill="url(#bt-rock)" stroke="#ff9a4a" stroke-width="1" stroke-linejoin="round"/>
  <path class="line" d="M12 27 17 30 15 35M17 30 23 28 24 33" fill="none" stroke="#ffd27a" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/**
 * A star blowing apart: a lobed shell of violet and teal gas around a white-hot core and its four rays. Flat
 * gradients only, no filter: the icon is painted once, like the others.
 */
const SUPERNOVA_ICON = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <defs>
    <radialGradient id="bt-nova-shell" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0.45" stop-color="#b77bff" stop-opacity="0"/><stop offset="0.62" stop-color="#c58cff"/><stop offset="0.82" stop-color="#5fd6e8" stop-opacity="0.8"/><stop offset="1" stop-color="#3a7bd5" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bt-nova-core" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="#fbeaff"/><stop offset="0.7" stop-color="#d9a8ff" stop-opacity="0.6"/><stop offset="1" stop-color="#b77bff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <path d="M24 3C31 4 37 7 40 12 45 16 46 23 44 29 45 35 40 41 34 43 28 46 20 46 14 42 8 40 4 34 4 27 2 21 5 14 10 10 14 5 19 3 24 3Z" fill="url(#bt-nova-shell)"/>
  <circle cx="24" cy="24" r="12" fill="url(#bt-nova-core)"/>
  <path d="M24 5 25.4 22.6 43 24 25.4 25.4 24 43 22.6 25.4 5 24 22.6 22.6Z" fill="#fff"/>
  <path d="M31.8 16.2 25 24 31.8 31.8 24 25 16.2 31.8 23 24 16.2 16.2 24 23Z" fill="#fff" opacity="0.7"/>
  <circle cx="24" cy="24" r="3.2" fill="#fff"/>
</svg>`;

const ICONS: Record<Booster, string> = { [Booster.Star]: STAR_ICON, [Booster.Meteor]: METEOR_ICON, [Booster.Supernova]: SUPERNOVA_ICON };

/** An arrow rising out of a ring, a spark beside it: something new is waiting. */
const UPDATE_ICON = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="70 25" stroke-linecap="round" transform="rotate(-60 24 24)"/>
  <path d="M24 32V16M17 22.5 24 15.5 31 22.5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M38 6l1.4 3.6L43 11l-3.6 1.4L38 16l-1.4-3.6L33 11l3.6-1.4z" fill="#fff"/>
</svg>`;

/**
 * The booster buttons at the screen's bottom right, as far from its edge as the HUD from the top. Each rim is made of
 * one arc per booster it can keep, a thin gray track each: the arc of the booster on its way fills with color clockwise
 * as the charge grows, dimmer until it is whole, and a whole one is a booster ready. The icon is a gray silhouette
 * until one is ready, then lit in its colors, and a ready booster glows. Gains play out: the arc fills, and as it
 * closes the booster bursts and the next arc fills on at once.
 * A booster is aimed by a tap (then the board takes the strike) or dragged straight onto the board; the supernova,
 * which takes the whole board, goes off at a tap.
 */
export class BoosterBar {
  private readonly glide: Glide;
  private readonly buttons: Record<Booster, BoosterButton>;
  private readonly updateEl: HTMLElement;
  private readonly giveUpEl: HTMLElement;

  public constructor(
    private readonly el: HTMLElement,
    onCharged: () => void,
    drag: BoosterDrag,
  ) {
    this.glide = new Glide(el);
    el.innerHTML =
      `<button class="update-btn" data-action="${Action.Update}" aria-label="${S.update.button}" hidden>${UPDATE_ICON}</button>` +
      `<button class="give-up" data-action="${Action.GiveUp}" hidden>${S.giveUp}</button>` +
      Object.values(Booster)
      .map((b) => {
        return `<button class="booster ${b}" data-action="${ACTIONS[b]}" aria-label="${S.boosterNames[b]}">
          <span class="orb">
            <span class="layer empty">${ICONS[b]}</span>
            <span class="layer fill">${ICONS[b]}</span>
          </span>
          ${rim(EARN[b].max)}
        </button>`;
      })
      .join('');
    this.updateEl = el.querySelector<HTMLElement>('.update-btn')!;
    this.giveUpEl = el.querySelector<HTMLElement>('.give-up')!;
    const button = (b: Booster): BoosterButton => new BoosterButton(el.querySelector<HTMLElement>(`.booster.${b}`)!, EARN[b].max, onCharged);
    this.buttons = { [Booster.Star]: button(Booster.Star), [Booster.Meteor]: button(Booster.Meteor), [Booster.Supernova]: button(Booster.Supernova) };
    draggable(Booster.Star, this.buttons[Booster.Star].el, drag);
    draggable(Booster.Meteor, this.buttons[Booster.Meteor].el, drag);
    cancellable(this.buttons[Booster.Supernova].el);
  }

  /** Shows the bar with these charges as they are: a new level opens without replaying old gains, or the last one's beckon. */
  public show(charges: Charges): void {
    this.el.classList.remove('off');
    this.beckon(false);
    for (const b of Object.values(Booster)) this.buttons[b].reset(level(charges, b));
  }

  public hide(): void {
    this.el.classList.add('off');
    this.beckon(false);
  }

  /**
   * Out of moves, a saved booster may still finish the level: rings keep running out of the ready ones, as when
   * one is earned, and «Again» (the level ends as lost, to be played again) sits beside them for a player who would rather keep it: the level starts over at once.
   */
  public beckon(on: boolean): void {
    this.el.classList.toggle('beckon', on);
    this.giveUpEl.hidden = !on;
  }

  /** Follows the charges (gains animate), whether a booster can be aimed now, and which one is being aimed. */
  public update(charges: Charges, usable: boolean, aiming: Booster | null): void {
    for (const b of Object.values(Booster)) {
      const button = this.buttons[b];
      button.set(level(charges, b));
      button.el.classList.toggle('usable', usable);
      button.el.classList.toggle('aiming', aiming === b);
    }
  }

  /** A new version is out: its button appears at the bar's left end, with one pop to catch the eye. */
  public showUpdate(): void {
    if (!this.updateEl.hidden) return;
    this.updateEl.hidden = false;
    this.updateEl.animate([{ transform: 'scale(0)', opacity: 0, easing: BURST_EASE }, { transform: 'scale(1)', opacity: 1 }], BURST_MS);
  }

  /** The effects menu can stop a ready button's breathing halo. */
  public setGlow(on: boolean): void {
    this.el.classList.toggle('calm', !on);
  }

  /** Where a booster's sparks fly into: its orb. */
  public orb(b: Booster): HTMLElement {
    return this.buttons[b].orbEl;
  }

  /** A spark landed in the booster: the button gulps it. */
  public gulp(b: Booster): void {
    this.buttons[b].gulp();
  }

  /** Resolves once every gain has played out. */
  public settled(): Promise<void> {
    return Promise.all(Object.values(this.buttons).map((b) => b.settled)).then(() => undefined);
  }

  /** The viewport changed: the bar, pinned to the screen's bottom, drifts to its new spot like the HUD. */
  public relayout(): void {
    this.glide.follow();
  }
}

class BoosterButton {
  /** the level the button heads to and the one it shows (see `level`); the stock shown, to burst as it grows */
  private target = 0;
  private shown = 0;
  private stock = 0;
  private frame = 0;
  private lastTime = 0;
  private arrived: () => void = () => {};
  /** resolves once the shown level got to the target */
  public settled: Promise<void> = Promise.resolve();
  public readonly orbEl: HTMLElement;
  private readonly rimEl: SVGElement;
  /** each arc's color over its track, and the share of it drawn now: only an arc that changed is written */
  private readonly levels: SVGElement[];
  private readonly drawn: number[];
  private readonly arcLen: number;
  private gulping: Animation | null = null;

  public constructor(
    public readonly el: HTMLElement,
    private readonly max: number,
    private readonly onCharged: () => void,
  ) {
    this.orbEl = el.querySelector('.orb')!;
    this.rimEl = el.querySelector('.rim')!;
    this.levels = [...this.rimEl.querySelectorAll<SVGElement>('.level')];
    this.drawn = this.levels.map(() => 0);
    this.arcLen = rimArc(max).arc;
  }

  /** Jumps to the level at once: a new level opens without replaying old gains. */
  public reset(level: number): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.target = this.shown = level;
    this.stock = Math.floor(level);
    this.arrived();
    this.render();
  }

  /** Heads to the level: each small gain of a stream retargets the fill on its way, with no stop. */
  public set(level: number): void {
    if (level === this.target) return;
    this.target = level;
    if (this.frame) return;
    this.settled = new Promise((resolve) => (this.arrived = resolve));
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame((t) => this.step(t));
  }

  /** One frame of the chase; a fill that tops out bursts and goes on from the bottom in the same frame. */
  private step(time: number): void {
    const dt = Math.min(0.1, (time - this.lastTime) / 1000);
    this.lastTime = time;
    const gap = this.target - this.shown;
    const move = Math.max(Math.abs(gap) * (1 - Math.exp(-dt / CHASE_S)), CRAWL * dt);
    this.shown = move >= Math.abs(gap) ? this.target : this.shown + Math.sign(gap) * move;
    const stock = Math.floor(this.shown);
    if (stock > this.stock) this.burst();
    this.stock = stock;
    this.render();
    if (this.shown !== this.target) {
      this.frame = requestAnimationFrame((t) => this.step(t));
      return;
    }
    this.frame = 0;
    this.arrived();
  }

  /** A ring of light bursts out and the button pops: Web Animations, transform and opacity only. */
  private burst(): void {
    this.onCharged();
    this.el.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.9)' }], {
      duration: BURST_MS,
      easing: 'ease-out',
      pseudoElement: '::after',
    });
    // The rim pops with its orb.
    for (const part of [this.orbEl, this.rimEl]) {
      part.animate([{ transform: 'scale(1)', easing: BURST_EASE }, { offset: 0.4, transform: 'scale(1.22)', easing: BURST_EASE }, { transform: 'scale(1)' }], BURST_MS);
    }
  }

  /** Restarted by every spark that lands, also mid-way: a stream of them keeps the button swallowing. */
  public gulp(): void {
    this.gulping?.cancel();
    this.gulping = this.el.animate(GULP_FRAMES, GULP_MS);
  }

  /**
   * The ready boosters' arcs whole, the next one filled as far as it got, the rest empty; a full stock shows all whole.
   * One dash length per changed arc, the frames of a gain usually one: the small rim repaints, nothing lays out.
   */
  private render(): void {
    this.el.classList.toggle('ready', this.stock > 0);
    const full = this.stock >= this.max;
    this.levels.forEach((arc, k) => {
      const share = full ? 1 : Math.min(1, Math.max(0, this.shown - k));
      if (share === this.drawn[k]) return;
      this.drawn[k] = share;
      const len = share * this.arcLen;
      arc.setAttribute('stroke-dasharray', `${len} ${100 - len}`);
      // A round cap would show an empty arc as a dot.
      arc.classList.toggle('empty', share === 0);
      arc.classList.toggle('on', share === 1);
    });
  }
}

/**
 * A press that moves past DRAG_PX drags the booster: the button holds the pointer, so the finger is followed
 * over the board, and letting go drops it there. The click that may follow a drag does not reach the bar.
 */
function draggable(b: AimedBooster, el: HTMLElement, drag: BoosterDrag): void {
  let from: { x: number; y: number } | null = null;
  let dragging = false;
  let dragged = false;
  const end = (at: { x: number; y: number } | null): void => {
    if (dragging) drag.drop(at);
    from = null;
    dragging = false;
  };
  el.addEventListener('pointerdown', (e) => {
    from = { x: e.clientX, y: e.clientY };
    dragging = dragged = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!dragging) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_PX) return;
      dragging = dragged = drag.start(b);
      if (!dragging) {
        from = null;
        return;
      }
    }
    drag.move(e.clientX, e.clientY);
  });
  el.addEventListener('pointerup', (e) => end({ x: e.clientX, y: e.clientY }));
  el.addEventListener('pointercancel', () => end(null));
  el.addEventListener('click', (e) => {
    if (dragged) e.stopPropagation();
    dragged = false;
  });
}

/**
 * A tap sets the button off; a press held can still be taken back: the finger slid off the button and let go there,
 * the click does not reach the bar. The button dims while the finger is off it.
 */
function cancellable(el: HTMLElement): void {
  let cancelled = false;
  const away = (e: PointerEvent): boolean => {
    const r = el.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  el.addEventListener('pointerdown', (e) => {
    cancelled = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (el.hasPointerCapture(e.pointerId)) el.classList.toggle('away', away(e));
  });
  el.addEventListener('pointerup', (e) => {
    cancelled = away(e);
    el.classList.remove('away');
  });
  el.addEventListener('pointercancel', () => el.classList.remove('away'));
  el.addEventListener('click', (e) => {
    if (cancelled) e.stopPropagation();
    cancelled = false;
  });
}
