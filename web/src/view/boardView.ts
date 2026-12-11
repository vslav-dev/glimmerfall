import 'pixi.js/text-bitmap';
import { BitmapFont, BitmapText, Container, Sprite, type Texture } from 'pixi.js';
import { CellSize } from '@/app/settings';
import { isAdjacent } from '@/core/board';
import { findMoves } from '@/core/moves';
import { isExit } from '@/core/pearls';
import { strikeCells } from '@/core/resolve';
import { MAX_COLS, MAX_ROWS, MIN_ROWS } from '@/gen/shapes';
import { type AimedBooster, BlastKind, type Board, Booster, type GameEvent, NO_COLOR, type Piece, type Pos, Special, type SwapEvent } from '@/core/types';
import type { SwapInput } from '@/telemetry/attempt';
import { perfContext, timed } from '@/telemetry/perf';
import { AURA_FIT, FrameName, GEM_TINTS } from '@/view/art';
import { Atlas } from '@/view/atlas';
import { Camera } from '@/view/fx/camera';
import { blastPower, cascadeBoost, feel, METEOR_HITS, NOVA_HITS } from '@/view/fx/impact';
import { SpritePool } from '@/view/fx/pool';
import { blastFx, breakLayer, comboCharge, createFx, flash, type FxKit, knock, land, type Layer, layerFx, novaCollapse, PEARL_GLOW, popPiece, ray, SINK_MS, sinkPearl, strikeFall, WHITE } from '@/view/fx/stage';
import { Fx, FxSwitches } from '@/view/fx/switches';
import { type LayerHit, layerSounds, planClear, strikeOf, Timing } from '@/view/fx/timeline';
import { Particles } from '@/view/particles';
import type { Scene } from '@/view/scene';
import { Ease, type EaseFn } from '@/view/tween';

/** A box on the screen, client pixels (a DOMRect is one). */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type { Layer } from '@/view/fx/stage';

type Writable<T> = { -readonly [K in keyof T]: T[K] };

type ClearEvent = Extract<GameEvent, { type: 'clear' }>;
type FallEvent = Extract<GameEvent, { type: 'fall' }>;
type PiecesEvent = Extract<GameEvent, { type: 'transform' | 'shuffle' }>;
type TransformEvent = Extract<GameEvent, { type: 'transform' }>;
type LightEvent = Extract<GameEvent, { type: 'light' }>;

/** The smallest cell drawn, whatever the screen: below it a board is not playable anyway. */
const MIN_CELL = 16;

/** What sets the size of a cell: the width of the screen, its height, or the player's piece size (plans/25). */
export const CellFit = {
  Width: 'width',
  Height: 'height',
  Max: 'max',
} as const;
export type CellFit = (typeof CellFit)[keyof typeof CellFit];

/** How the board sits on the screen, CSS pixels: the area it is fitted into (the booster bar left out), its cell and what set the cell. */
export interface BoardFit {
  area: [number, number];
  cell: number;
  fit: CellFit;
}

/** Time constant of the drift after a viewport change: ~95% of the way in three of these. */
const GLIDE_TAU = 90;
const HINT_DELAY = 5000;
/** one breath of a hinted piece's aura, ms, how far the aura swells at its top, and how bright it gets there */
const HINT_BEAT = 1000;
const HINT_SWELL = 0.28;
const HINT_GLOW = 1;
/** beat between the "last chance" call-out and the specials going off */
const LAST_CHANCE_PAUSE = 650;
/** beat between the finale lighting its specials and the first one going off */
const LIGHT_PAUSE = 220;
/** period of the pulse of a lit special waiting its turn, ms per radian */
const LIT_PULSE = 70;
/** a score popup lives this long in real time, a fast chain included; fully opaque for this share of it, then fades */
const POPUP_MS = 1800;
const POPUP_SOLID = 0.65;
/**
 * Where a popup may start instead, in its own widths and heights, tried in turn: right there, a line up, half a line up
 * to either side, two lines up, a line down. The first spot clear of every popup still bright is taken.
 */
const POPUP_SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, -1],
  [-0.6, -0.5],
  [0.6, -0.5],
  [0, -2],
  [0, 1],
];
/** a falling piece starts at Timing.fallStart of its average speed, then accelerates */
const fallEase: EaseFn = (t) => t * (Timing.fallStart + (1 - Timing.fallStart) * t);
const SCORE_FONT = 'gf-score';
/**
 * A removed piece pops this long, a merging one slides this long into its special. The slide starts fast
 * and settles into place: one that crept off and then shot in felt like a hitch before every special.
 */
const POP_END = 140;
/** the layers a cell can have: each one a hit breaks sounds once */
const LAYERS: readonly Layer[] = ['ice', 'crate', 'chain'];
const MERGE_MS = 120;
const MERGE_EASE = Ease.outCubic;
/** a created special appears once the pieces merged into it */
const CREATE_DELAY = MERGE_MS;
/** pieces turn into specials one after another this often, nearest to the prism first */
const TURN_STEP = 45;
/** a turned piece settles from its swell this long */
const TURN_MS = 220;
/** a prism's ray takes this long to reach the piece it turns */
const RAY_MS = 90;
const CREATE_MS = 220;
/** a clear with this many pieces throws a full burst for each; more pieces share it */
const FULL_BURSTS = 14;
/** a swapped piece passes over the other: this much bigger, the other this much smaller */
const SWAP_OVER = 0.1;
const SWAP_UNDER = 0.08;
/** the aim's tint per booster, and the period of its pulse, ms per radian */
const AIM_TINTS: Record<AimedBooster, number> = { [Booster.Star]: 0xffd25e, [Booster.Meteor]: 0xff7a2a };
const AIM_PULSE = 110;
/** a booster's blast lands as this many special hits */
const HITS: Partial<Record<BlastKind, number>> = { [BlastKind.Meteor]: METEOR_HITS, [BlastKind.Supernova]: NOVA_HITS };

export interface BoardListener {
  onSwap(a: Pos, b: Pos, input: SwapInput): void;
  /** the player released an aimed booster over this cell */
  onStrike(at: Pos): void;
  /** a blocker layer visibly took a hit (for sound), `far` cells from where its strike began */
  onLayerHit(layer: Layer, far: number): void;
  /** a finger rests on a lit special (true) or let it go (false) */
  onHold(held: boolean): void;
}

interface LayerSprite {
  sprite: Sprite;
  value: number;
}

/**
 * Pixi presentation of the board. It never decides anything: it mirrors the board state
 * and plays back the event script the core produced for a move.
 */
export class BoardView {
  public inputEnabled = false;
  /** the player's piece size setting, CSS px: the largest cell drawn (plans/25) */
  private wish: number = CellSize.Default;
  private readonly atlas = new Atlas();
  /** Eases viewport changes: maps the board from where it was seen to where it now sits. */
  private readonly glide = new Container();
  private readonly boardRoot = new Container();
  private readonly tiles = new Container();
  private readonly iceLayer = new Container();
  /** where pearls leave: over the tiles and the ice, under the pieces */
  private readonly exitLayer = new Container();
  /** halos behind lit specials */
  private readonly litLayer = new Container();
  private readonly pieceLayer = new Container();
  private readonly crateLayer = new Container();
  private readonly chainLayer = new Container();
  /** particles that cover: shards, splinters, dust */
  private readonly matterLayer = new Container();
  /** additive light: beams, rings, flashes, sparks */
  private readonly lightLayer = new Container();
  private readonly textLayer = new Container();
  /** a booster's aim: the cells it would take */
  private readonly aimLayer = new Container();
  /** shakes and punches the board; between the glide and the board, so neither fights the other */
  private readonly camera = new Camera();
  private readonly pool = new SpritePool();
  private readonly particles: Particles;
  /** effects switched on and off in the debug menu */
  public readonly fx = new FxSwitches();
  private readonly kit: Writable<FxKit>;
  private readonly sprites = new Map<number, Sprite>();
  private readonly ice = new Map<number, LayerSprite>();
  private readonly crates = new Map<number, LayerSprite>();
  private readonly chains = new Map<number, LayerSprite>();
  private readonly popupPool: BitmapText[] = [];
  /**
   * TODO(popup-hunt): temporary probe for score popups missing for a whole level; remove it, its reset and its
   * attempt field once the cause is found. Per board: popups the steps brought, drawn, drawn with no width (no
   * glyphs), and whether the effects menu had them off.
   */
  public readonly popupProbe = { emitted: 0, drawn: 0, blank: 0, off: 0 };
  /** lit specials waiting to go off, by piece id, with their halo (null until drawn) */
  private readonly lit = new Map<number, Sprite | null>();
  private litClock = 0;
  /** piece per cell as the player currently sees it (lags the core board during playback) */
  private grid: (Piece | null)[] = [];
  private board: Board | null = null;
  /** the level brings pearls down: the bottom of a pearl's column is marked */
  private exits = false;
  /** the exit mark at the bottom of each column, by column (pearl levels only) */
  private exitMarks: Sprite[] = [];
  private cell = 48;
  private cellFit: CellFit = CellFit.Width;
  private originX = 0;
  private originY = 0;
  private width = 1;
  private height = 1;
  private selected: Pos | null = null;
  private drag: { pos: Pos; x: number; y: number } | null = null;
  /** the finger came down on a lit special and has not let go or swiped yet */
  private holding = false;
  /** pieces picked since the last swap: the one swapped, and those let go before it */
  private picks = 0;
  private hintTimer = 0;
  /** cells of the pulsing move; cells, not sprites, so a rebuild of the board keeps the hint */
  private hinted: number[] = [];
  /** the aura behind each hinted cell's piece (null until drawn) */
  private hintAuras: (Sprite | null)[] = [];
  private hintClock = 0;
  /** cells being animated; the player can grab only the rest, so moves are possible during a cascade */
  private readonly locked = new Set<number>();
  /** bumped when the board is replaced or removed: playback still in flight stops */
  private epoch = 0;
  /** special hits so far in the script being played: each next one shakes harder */
  private hits = 0;
  /** the booster being aimed, the cell it points at, and whether a finger is down on the board */
  private aiming: AimedBooster | null = null;
  private aimAt: Pos | null = null;
  private aimDown = false;
  private aimClock = 0;

  public constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    private readonly input: BoardListener,
  ) {
    this.boardRoot.addChild(this.tiles, this.iceLayer, this.exitLayer, this.litLayer, this.pieceLayer, this.crateLayer, this.chainLayer, this.matterLayer, this.lightLayer, this.aimLayer, this.textLayer);
    this.camera.view.addChild(this.boardRoot);
    this.glide.addChild(this.camera.view);
    scene.root.addChild(this.glide);
    this.particles = new Particles(this.matterLayer, this.lightLayer, this.pool, (name) => this.atlas.get(name), () => scene.request());
    this.kit = this.makeKit();
    scene.addUpdater((dt) => this.particles.update(dt));
    scene.addUpdater((dt) => this.settleGlide(dt), { realTime: true });
    scene.addUpdater((dt) => this.camera.update(dt), { realTime: true });
    scene.addUpdater((dt) => this.pulseLit(dt), { calm: true });
    scene.addUpdater((dt) => this.pulseAim(dt), { calm: true });
    scene.addUpdater((dt) => this.pulseHint(dt), { calm: true });
    scene.onQualityChange = () => this.layout(this.width, this.height);

    BitmapFont.install({
      name: SCORE_FONT,
      chars: [['0', '9'], '+'],
      resolution: 2,
      style: {
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: 48,
        fontWeight: '800',
        fill: '#ffffff',
        stroke: { color: '#3b1466', width: 10 },
      },
    });

    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointercancel', () => {
      this.drag = null;
      this.hold(false);
      this.aimDown = false;
    });
  }

  // ---------- setup ----------

  /** What the effects may use of the board; its sizes follow the layout. */
  private makeKit(): Writable<FxKit> {
    return {
      cell: this.cell,
      cols: 1,
      rows: 1,
      x: (c) => this.x(c),
      y: (r) => this.y(r),
      texture: (name) => this.atlas.get(name),
      light: this.lightLayer,
      matter: this.matterLayer,
      pool: this.pool,
      particles: this.particles,
      camera: this.camera,
      tweens: this.scene.tweens,
      on: (fx) => this.fx.on(fx),
      after: (ms, fn) => this.after(ms, fn),
      pieceAt: (p) => (this.board && p.r >= 0 && p.r < this.board.rows && p.c >= 0 && p.c < this.board.cols ? this.spriteAt(this.indexOf(p)) : undefined),
    };
  }

  /** The cells take the theme's color: a tint on their layer, white tiles turn colored glass at no cost a frame. */
  public setTileTint(tint: number): void {
    this.tiles.tint = tint;
    this.scene.request();
  }

  /** The atlas is repainted for the new cell size, so a smaller board stays sharp. */
  public setCellSize(px: number): void {
    if (px === this.wish) return;
    this.wish = px;
    this.layout(this.width, this.height);
  }

  /**
   * Rows a board may have on this screen (plans/25): as many as its height holds at the cell the width and the
   * piece size give a board of seven columns. A board this tall or less keeps that cell.
   */
  public get rowsFit(): number {
    const cell = Math.min(this.wish, this.width / MAX_COLS);
    return Math.min(MAX_ROWS, Math.max(MIN_ROWS, Math.floor(this.height / cell)));
  }

  /** `exits`: the level brings pearls down, so the bottom of a pearl's column is marked. */
  public setBoard(board: Board, exits: boolean): void {
    this.cancelHint();
    this.epoch++;
    Object.assign(this.popupProbe, { emitted: 0, drawn: 0, blank: 0, off: 0 }); // TODO(popup-hunt): remove
    this.locked.clear();
    this.board = board;
    this.exits = exits;
    this.lit.clear();
    this.grid = board.cells.map((c) => c.piece);
    this.camera.reset();
    this.deselect();
    this.aim(null);
    this.picks = 0;
    this.layout(this.width, this.height, true);
  }

  /** Removes the board from the screen (menus show the bare background). */
  public clear(): void {
    this.cancelHint();
    this.epoch++;
    this.locked.clear();
    this.lit.clear();
    this.wipe();
    this.camera.reset();
    this.aim(null);
    this.board = null;
    this.grid = [];
    this.scene.request();
  }

  /** Destroys every sprite; running animations jump to their end first. A hint survives: it names cells. */
  private wipe(): void {
    this.scene.tweens.finishAll();
    this.particles.clear();
    for (const layer of [this.tiles, this.iceLayer, this.exitLayer, this.litLayer, this.pieceLayer, this.crateLayer, this.chainLayer, this.matterLayer, this.lightLayer]) {
      for (const child of layer.removeChildren()) child.destroy();
    }
    this.sprites.clear();
    this.exitMarks = [];
    // Lit ids survive a rebuild; their halos come back on the next frame.
    for (const id of this.lit.keys()) this.lit.set(id, null);
    this.hintAuras.fill(null);
    this.ice.clear();
    this.crates.clear();
    this.chains.clear();
    this.selected = null;
  }

  /**
   * The canvas area changed size and moved by `dx, dy` (CSS pixels):
   * the board is refitted but drifts there from where it was seen instead of jumping.
   */
  public resize(width: number, height: number, dx: number, dy: number): void {
    const { originX, originY, cell } = this;
    const shown = this.board !== null;
    this.layout(width, height);
    if (!shown || !this.board) return;
    // screen = glide.position + glide.scale · local; keep the old picture, then let it decay to identity
    const g = this.glide;
    const scale = (g.scale.x * cell) / this.cell;
    g.position.set(g.x + dx + g.scale.x * originX - scale * this.originX, g.y + dy + g.scale.y * originY - scale * this.originY);
    g.scale.set(scale);
  }

  /** How the board sits on the screen now, for telemetry. */
  public get fit(): BoardFit {
    return { area: [Math.round(this.width), Math.round(this.height)], cell: this.cell, fit: this.cellFit };
  }

  /** Fits the board into the canvas area (CSS pixels). */
  public layout(width: number, height: number, forceRebuild = false): void {
    this.width = width;
    this.height = height;
    const b = this.board;
    if (!b) return;
    // A narrower board gets the cells of a seven-column one: a strip at the sides instead of bigger pieces.
    const byWidth = width / Math.max(b.cols, MAX_COLS);
    const byHeight = height / b.rows;
    const fitted = Math.min(byWidth, byHeight, this.wish);
    this.cellFit = fitted === this.wish ? CellFit.Max : fitted === byWidth ? CellFit.Width : CellFit.Height;
    const cell = Math.max(MIN_CELL, Math.floor(fitted));
    this.cell = cell;
    this.originX = Math.round((width - cell * b.cols) / 2);
    this.originY = Math.round((height - cell * b.rows) / 2);
    this.boardRoot.position.set(this.originX, this.originY);
    this.camera.frame(this.originX + (cell * b.cols) / 2, this.originY + (cell * b.rows) / 2, cell);
    this.particles.density = this.scene.particleDensity;
    this.particles.cell = cell;
    Object.assign(this.kit, { cell, cols: b.cols, rows: b.rows });
    perfContext({ cell });
    if (this.atlas.build(cell, this.scene.resolution) || forceRebuild) timed('rebuild', () => this.rebuild());
    this.drawAim();
    this.scene.request();
  }

  private rebuild(): void {
    const b = this.board!;
    this.wipe();
    b.cells.forEach((cell, i) => {
      if (!cell.exists) return;
      const { r, c } = this.posOf(i);
      this.tiles.addChild(this.sprite(FrameName[(r + c) % 2 === 0 ? 'TileA' : 'TileB'], r, c));
      if (cell.ice > 0) this.addLayer(this.ice, this.iceLayer, i, FrameName.ice(cell.ice), cell.ice);
      if (cell.crate > 0) this.addLayer(this.crates, this.crateLayer, i, FrameName.crate(cell.crate), cell.crate);
      if (cell.chain > 0) this.addLayer(this.chains, this.chainLayer, i, FrameName.chain(cell.chain), cell.chain);
      if (this.exits && isExit(b, i)) this.exitMarks[c] = this.exitLayer.addChild(this.sprite(FrameName.Exit, r, c));
    });
    this.grid.forEach((piece, i) => {
      if (piece) this.addPiece(piece, this.posOf(i));
    });
    this.markExits();
  }

  /** Only the column a pearl is in shows its exit, as the player sees the board. */
  private markExits(): void {
    if (this.exitMarks.length === 0) return;
    const cols = this.board!.cols;
    for (const mark of this.exitMarks) if (mark) mark.visible = false;
    this.grid.forEach((piece, i) => {
      const mark = piece?.pearl ? this.exitMarks[i % cols] : undefined;
      if (mark) mark.visible = true;
    });
  }

  // ---------- playback ----------

  /**
   * Plays a script; `onEvent` fires as each event starts (sound, haptics).
   * Every cell the script touches stays locked until it ends.
   */
  public async play(events: GameEvent[], onEvent: (ev: GameEvent) => void): Promise<void> {
    const epoch = this.epoch;
    const cells = this.cellsOf(events);
    for (const i of cells) this.locked.add(i);
    this.hits = 0;
    if (this.selected && cells.has(this.indexOf(this.selected))) this.deselect();

    for (const ev of events) {
      if (epoch !== this.epoch) return;
      onEvent(ev);
      switch (ev.type) {
        case 'swap':
          await this.playSwap(ev);
          break;
        case 'clear':
          await this.playClear(ev);
          break;
        case 'fall':
          await this.playFall(ev);
          break;
        case 'transform':
          await this.playTransform(ev);
          break;
        case 'shuffle':
          await this.playShuffle(ev);
          break;
        case 'light':
          await this.playLight(ev);
          break;
        case 'lastChance':
          // The announcement gets a beat before the specials go off.
          await this.scene.tweens.wait(LAST_CHANCE_PAUSE);
          break;
      }
    }
    if (epoch === this.epoch) for (const i of cells) this.locked.delete(i);
  }

  private cellsOf(events: GameEvent[]): Set<number> {
    const b = this.board!;
    const cells = new Set<number>();
    const add = (p: Pos): void => {
      if (p.r >= 0 && p.r < b.rows) cells.add(this.indexOf(p));
    };
    for (const ev of events) {
      switch (ev.type) {
        case 'swap':
          add(ev.a);
          add(ev.b);
          break;
        case 'clear':
          for (const x of [...ev.removed, ...ev.created, ...ev.layers, ...ev.sunk]) add(x.pos);
          break;
        case 'fall':
          for (const m of ev.moves) m.path.forEach(add);
          break;
        case 'transform':
        case 'shuffle':
          for (const p of ev.pieces) add(p.pos);
          break;
      }
    }
    return cells;
  }

  /** Pieces rain in column by column at level start. */
  public async entrance(): Promise<void> {
    const b = this.board!;
    const jobs: Promise<void>[] = [];
    this.grid.forEach((piece, i) => {
      if (!piece) return;
      const sprite = this.sprites.get(piece.id)!;
      const { r, c } = this.posOf(i);
      const targetY = this.y(r);
      const startY = targetY - (b.rows + 1) * this.cell;
      sprite.y = startY;
      const delay = c * 28 + (b.rows - 1 - r) * 22;
      jobs.push(
        this.scene.tweens
          .run(380, (k) => (sprite.y = startY + (targetY - startY) * k), { delay, ease: Ease.inQuad })
          .then(() => land(this.kit, sprite, b.rows + 1)),
      );
    });
    await Promise.all(jobs);
  }

  /** Pieces sparkle away when the level ends. */
  public async vanish(): Promise<void> {
    const jobs = [...this.sprites.values()].map((sprite) => {
      const delay = Math.random() * 250;
      return this.scene.tweens.run(
        260,
        (k) => {
          sprite.scale.set(1 - k);
          sprite.alpha = 1 - k;
        },
        { delay, ease: Ease.inQuad },
      );
    });
    await Promise.all(jobs);
  }

  private async playSwap(ev: SwapEvent): Promise<void> {
    const ia = this.indexOf(ev.a);
    const ib = this.indexOf(ev.b);
    const sa = this.spriteAt(ia);
    const sb = this.spriteAt(ib);
    if (!sa || !sb) return;
    const [ax, ay, bx, by] = [this.x(ev.a.c), this.y(ev.a.r), this.x(ev.b.c), this.y(ev.b.r)];
    const depth = this.fx.on(Fx.SwapDepth);
    // The moved piece passes over the other one.
    if (depth) this.pieceLayer.addChild(sa);
    const move = (k: number): void => {
      sa.position.set(ax + (bx - ax) * k, ay + (by - ay) * k);
      sb.position.set(bx + (ax - bx) * k, by + (ay - by) * k);
      if (!depth) return;
      const d = Math.sin(Math.PI * Math.min(1, Math.max(0, k)));
      sa.scale.set(1 + SWAP_OVER * d);
      sb.scale.set(1 - SWAP_UNDER * d);
    };
    if (ev.valid) {
      [this.grid[ia], this.grid[ib]] = [this.grid[ib], this.grid[ia]];
      this.markExits();
      await this.scene.tweens.run(150, move, { ease: Ease.outQuad });
      return;
    }
    await this.scene.tweens.run(130, move, { ease: Ease.outQuad });
    await this.scene.tweens.run(170, (k) => move(1 - k), { ease: Ease.outBack });
  }

  /**
   * A clear step, timed by its plan: every piece pops as its blast's wave reaches it, a chained special
   * goes off once the wave got to it, a combo gathers its power first. Every hit shakes the board, harder along the move.
   */
  private async playClear(ev: ClearEvent): Promise<void> {
    const plan = planClear(ev, { wave: this.fx.on(Fx.Wave), charge: this.fx.on(Fx.Combo), size: { rows: this.kit.rows, cols: this.kit.cols } });
    const createdAt = new Map(ev.created.map((c) => [c.piece.id, c.pos]));
    const boost = cascadeBoost(ev.cascade);
    const strike = strikeOf(ev);
    const nova = strike?.kind === BlastKind.Supernova;
    // A crowded clear shares one budget of particles, so the last pieces are not left without any. A supernova's
    // whole board splits it evenly: the particles of the board do not outgrow one clear's (plans/24).
    const share = Math.min(1, FULL_BURSTS / Math.max(1, ev.removed.length));
    const amount = boost * (nova ? share : Math.sqrt(share));
    let end = plan.lead;
    // One freeze per step at most: a freeze on every blast of a chain would drag.
    const step = { frozen: false };

    // An aimed booster falls from the sky first, or a supernova collapses: the lead is its fall or collapse.
    if (nova) novaCollapse(this.kit, strike, plan.lead, [...this.sprites.values()]);
    else if (strike) strikeFall(this.kit, strike, plan.lead);

    if (ev.combo) {
      const center = ev.combo;
      const pair = ev.removed
        .filter((rm) => rm.order === 0 && Math.max(Math.abs(rm.pos.r - center.r), Math.abs(rm.pos.c - center.c)) <= 1)
        .flatMap((rm) => this.sprites.get(rm.id) ?? []);
      if (plan.lead > 0) comboCharge(this.kit, center, pair, plan.lead);
      // Two specials at once: lands as two hits.
      this.after(plan.lead, () => this.impact(step, 2));
    }

    const powers = ev.blasts.map((b) => blastPower(b) * boost);
    ev.blasts.forEach((blast, i) => {
      const start = plan.blasts[i];
      const tint = blast.color !== NO_COLOR ? GEM_TINTS[blast.color] : tintOf(colorAt(ev, blast.origin));
      this.after(start, () => {
        blastFx(this.kit, blast, tint, powers[i], (p) => plan.at(p, blast.order) - start);
        // A combo's own blasts hit as one, at its center; a meteor lands as a whole chain's worth, a supernova more.
        if (!ev.combo || blast.order > 0) this.impact(step, HITS[blast.kind] ?? 1);
      });
      end = Math.max(end, start + 120);
    });

    // A pearl at the bottom leaves first, before anything in the step goes off.
    for (const s of ev.sunk) {
      const i = this.indexOf(s.pos);
      if (this.grid[i]?.id === s.id) this.grid[i] = null;
      const sprite = this.sprites.get(s.id);
      if (!sprite) continue;
      this.sprites.delete(s.id);
      sinkPearl(this.kit, sprite);
      end = Math.max(end, SINK_MS);
    }
    this.markExits();

    for (const rm of ev.removed) {
      const i = this.indexOf(rm.pos);
      if (this.grid[i]?.id === rm.id) this.grid[i] = null;
      const sprite = this.sprites.get(rm.id);
      if (!sprite) continue;
      this.sprites.delete(rm.id);
      const at = plan.at(rm.pos, rm.order);
      const target = rm.mergeInto >= 0 ? createdAt.get(rm.mergeInto) : undefined;
      if (target) {
        const [sx, sy, tx, ty] = [sprite.x, sprite.y, this.x(target.c), this.y(target.r)];
        void this.scene.tweens
          .run(
            MERGE_MS,
            (k) => {
              sprite.position.set(sx + (tx - sx) * k, sy + (ty - sy) * k);
              sprite.scale.set(1 - k * 0.4);
            },
            { delay: at, ease: MERGE_EASE },
          )
          .then(() => sprite.destroy());
        end = Math.max(end, at + MERGE_MS);
      } else {
        this.after(at, () => popPiece(this.kit, sprite, rm.color, tintOf(rm.color), amount));
        end = Math.max(end, at + POP_END);
      }
    }

    for (const c of ev.created) {
      this.grid[this.indexOf(c.pos)] = c.piece;
      const sprite = this.addPiece(c.piece, c.pos);
      sprite.scale.set(0);
      const at = plan.lead + CREATE_DELAY;
      void this.scene.tweens.run(CREATE_MS, (k) => sprite.scale.set(k), { delay: at, ease: Ease.outBack });
      this.after(at, () => createFx(this.kit, this.x(c.pos.c), this.y(c.pos.r), tintOf(c.piece.color)));
      end = Math.max(end, at + CREATE_MS);
    }

    // A blast's layer hits sound as rolls, one by one even where a ring breaks many at once; a plain match's once.
    const hits: LayerHit[] = [];
    for (const l of ev.layers) {
      const i = this.indexOf(l.pos);
      const reach = plan.layer(l);
      const { at } = reach;
      this.after(at, () => {
        this.setLayer('ice', this.ice, i, l.ice, FrameName.ice);
        this.setLayer('crate', this.crates, i, l.crate, FrameName.crate);
        this.setLayer('chain', this.chains, i, l.chain, FrameName.chain);
      });
      for (const layer of LAYERS) if (l.broken[layer] > 0) hits.push({ ...reach, layer });
      end = Math.max(end, at);
    }
    for (const h of layerSounds(hits)) this.after(h.at, () => this.input.onLayerHit(h.layer, h.far));

    this.popupProbe.emitted += ev.popups.length; // TODO(popup-hunt): remove
    if (!this.fx.on(Fx.Popups)) this.popupProbe.off = 1; // TODO(popup-hunt): remove
    if (this.fx.on(Fx.Popups)) for (const p of ev.popups) this.after(plan.popup(p), () => this.popup(p.r, p.c, p.value));
    // A special lights up as the blast reaches it.
    for (const l of ev.lit) this.after(plan.at(l.pos, l.order), () => this.light(l.id));

    await this.scene.tweens.wait(Math.max(0, end - Timing.fallOverlap));
  }

  /** A special's hit, worth `count` hits: lands harder the further the move got (see `feel`). */
  private impact(step: { frozen: boolean }, count = 1): void {
    const f = feel(this.hits + count - 1);
    this.hits += count;
    if (this.fx.on(Fx.Shake)) this.camera.shake(f.shake);
    if (this.fx.on(Fx.Punch)) this.camera.punch(f.punch);
    if (this.fx.on(Fx.Hitstop) && f.stopMs > 0 && !step.frozen) {
      step.frozen = true;
      this.scene.hitstop(f.stopMs);
    }
  }

  private async playFall(ev: FallEvent): Promise<void> {
    for (const m of ev.moves) {
      if (m.spawned) continue;
      const i = this.indexOf(m.path[0]);
      if (this.grid[i]?.id === m.piece.id) this.grid[i] = null;
    }
    for (const m of ev.moves) {
      this.grid[this.indexOf(m.path[m.path.length - 1])] = m.piece;
    }
    this.markExits();
    let end = 0;
    for (const m of ev.moves) {
      const sprite = this.sprites.get(m.piece.id) ?? this.addPiece(m.piece, m.path[0]);
      const points = m.path.map((p) => ({ x: this.x(p.c), y: this.y(p.r) }));
      const lengths = points.slice(1).map((p, k) => Math.hypot(p.x - points[k].x, p.y - points[k].y));
      const total = lengths.reduce((a, b) => a + b, 0);
      const duration = Timing.fallBase + Timing.fallPerCell * Math.sqrt(total / this.cell);
      const fadeIn = m.spawned;
      // A column whose top is a hole takes its pieces in at its first cell, not at the board's top edge.
      const edge = fadeIn ? this.topRow(m.path[m.path.length - 1].c) * this.cell : 0;
      if (fadeIn) sprite.alpha = 0;
      void this.scene.tweens
        .run(
          duration,
          (k) => {
            let d = k * total;
            let seg = 0;
            while (seg < lengths.length - 1 && d > lengths[seg]) d -= lengths[seg++];
            const from = points[seg];
            const to = points[seg + 1];
            const t = lengths[seg] > 0 ? Math.min(1, d / lengths[seg]) : 1;
            sprite.position.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
            // Spawned pieces fade in as they cross the column's top edge instead of using a mask.
            if (fadeIn) sprite.alpha = Math.max(0, Math.min(1, (sprite.y - edge) / this.cell + 0.5));
          },
          { ease: fallEase },
        )
        .then(() => {
          land(this.kit, sprite, total / this.cell);
          // A new pearl drops in with a pearly glow, so the eye catches where it starts.
          if (m.spawned && m.piece.pearl && !sprite.destroyed) flash(this.kit, sprite.x, sprite.y, 1.5, PEARL_GLOW);
        });
      end = Math.max(end, duration);
    }
    await this.scene.tweens.wait(end + 40);
  }

  private async playLight(ev: LightEvent): Promise<void> {
    for (const p of ev.pieces) this.light(p.id);
    await this.scene.tweens.wait(LIGHT_PAUSE);
  }

  /** A lit special pulses with a halo until it goes off. */
  private light(id: number): void {
    const sprite = this.sprites.get(id);
    if (!sprite || this.lit.has(id)) return;
    this.lit.set(id, null);
    flash(this.kit, sprite.x, sprite.y, 1.5, WHITE);
    this.scene.request();
  }

  /** Halos follow their pieces as they fall; a piece that went off takes its halo along. */
  private pulseLit(dt: number): boolean {
    if (this.lit.size === 0) return false;
    this.litClock += dt;
    const pulse = Math.sin(this.litClock / LIT_PULSE);
    for (const [id, halo] of this.lit) {
      const piece = this.sprites.get(id);
      if (!piece) {
        halo?.destroy();
        this.lit.delete(id);
        continue;
      }
      const h = halo ?? this.addHalo(id);
      h.position.copyFrom(piece.position);
      h.scale.set(1.3 + 0.15 * pulse);
      h.alpha = 0.75 + 0.25 * pulse;
    }
    return this.lit.size > 0;
  }

  private addHalo(id: number): Sprite {
    const halo = new Sprite(this.atlas.get(FrameName.Glow));
    halo.anchor.set(0.5);
    halo.blendMode = 'add';
    this.litLayer.addChild(halo);
    this.lit.set(id, halo);
    return halo;
  }

  /**
   * Pieces turn one by one. A spreading prism shoots a ray at each and it turns, lit, as the ray lands;
   * the step ends with the last turn, so the turned specials start going off right after.
   */
  private async playTransform(ev: TransformEvent): Promise<void> {
    const from = ev.from;
    const rays = from !== null && this.fx.on(Fx.Prism);
    const travel = rays ? RAY_MS : 0;
    let end = 0;
    ev.pieces.forEach((p, k) => {
      const sprite = this.sprites.get(p.piece.id);
      if (!sprite) return;
      const at = k * TURN_STEP;
      const tint = tintOf(p.piece.color);
      if (rays) this.after(at, () => ray(this.kit, this.x(from.c), this.y(from.r), sprite.x, sprite.y, tint, travel));
      this.after(at + travel, () => {
        sprite.texture = this.pieceTexture(p.piece);
        if (rays) flash(this.kit, sprite.x, sprite.y, 1.6, tint);
        // Lighting flashes white; a finale piece is not lit yet and flashes on its own.
        if (from !== null) this.light(p.piece.id);
        else flash(this.kit, sprite.x, sprite.y, 1.4, WHITE);
      });
      void this.scene.tweens.run(TURN_MS, (t) => sprite.scale.set(1.35 - 0.35 * t), { delay: at + travel, ease: Ease.outQuad });
      end = at + travel;
    });
    await this.scene.tweens.wait(end + (from !== null ? 0 : TURN_MS));
  }

  private async playShuffle(ev: PiecesEvent): Promise<void> {
    const jobs = ev.pieces.map((p) => {
      this.grid[this.indexOf(p.pos)] = p.piece;
      const sprite = this.sprites.get(p.piece.id);
      if (!sprite) return Promise.resolve();
      sprite.texture = this.pieceTexture(p.piece);
      const [sx, sy, tx, ty] = [sprite.x, sprite.y, this.x(p.pos.c), this.y(p.pos.r)];
      return this.scene.tweens.run(
        460,
        (k) => {
          sprite.position.set(sx + (tx - sx) * k, sy + (ty - sy) * k);
          sprite.scale.set(1 - Math.sin(k * Math.PI) * 0.35);
        },
        { ease: Ease.inOutCubic },
      );
    });
    await Promise.all(jobs);
  }

  // ---------- effects ----------

  private popup(r: number, c: number, value: number): void {
    const text = this.popupPool.pop() ?? new BitmapText({ text: '', style: { fontFamily: SCORE_FONT, fontSize: 24 } });
    text.text = `+${value}`;
    text.style.fontSize = Math.round(this.cell * 0.56);
    text.anchor.set(0.5);
    text.scale.set(1);
    const { x, y: y0 } = this.popupSpot(this.x(c), this.y(r), text.width, text.height);
    text.position.set(x, y0);
    text.alpha = 1;
    this.textLayer.addChild(text);
    this.popupProbe.drawn++; // TODO(popup-hunt): remove
    if (text.width === 0) this.popupProbe.blank++; // TODO(popup-hunt): remove
    // Linear time: the rise eases out on its own, so the number stays readable most of its life, then fades.
    void this.scene.tweens
      .run(
        POPUP_MS,
        (t) => {
          text.y = y0 - Ease.outCubic(t) * this.cell * 0.9;
          text.alpha = t < POPUP_SOLID ? 1 : 1 - (t - POPUP_SOLID) / (1 - POPUP_SOLID);
          const ms = t * POPUP_MS;
          text.scale.set(ms < 45 ? 0.6 + (ms / 45) * 0.6 : ms < 100 ? 1.2 - ((ms - 45) / 55) * 0.2 : 1);
        },
        { ease: Ease.linear, realTime: true },
      )
      .then(() => {
        this.textLayer.removeChild(text);
        this.popupPool.push(text);
      });
  }

  /**
   * A spot near (x, y) for a popup of this size that covers no other still bright one; the least covered when all do.
   * A handful of boxes against a handful of popups: no cost to speak of.
   */
  private popupSpot(x: number, y: number, w: number, h: number): { x: number; y: number } {
    const others = this.textLayer.children.filter((o) => o.alpha > 0.5);
    let best = { x, y };
    let fewest = Infinity;
    for (const [sx, sy] of POPUP_SPOTS) {
      const px = x + sx * w;
      const py = y + sy * h;
      const covered = others.filter((o) => {
        const ow = o.width / o.scale.x;
        const oh = o.height / o.scale.y;
        return Math.abs(o.x - px) < ((w + ow) / 2) * 0.9 && Math.abs(o.y - py) < ((h + oh) / 2) * 0.8;
      }).length;
      if (covered === 0) return { x: px, y: py };
      if (covered < fewest) {
        fewest = covered;
        best = { x: px, y: py };
      }
    }
    return best;
  }

  /** Decays the glide; position and scale shrink by one factor, so every point moves in a straight line. */
  private settleGlide(dt: number): boolean {
    const g = this.glide;
    if (g.scale.x === 1 && g.x === 0 && g.y === 0) return false;
    const k = Math.exp(-dt / GLIDE_TAU);
    const scale = 1 + (g.scale.x - 1) * k;
    if (Math.abs(scale - 1) * this.cell < 0.05 && Math.abs(g.x * k) < 0.5 && Math.abs(g.y * k) < 0.5) {
      g.position.set(0, 0);
      g.scale.set(1);
    } else {
      g.position.set(g.x * k, g.y * k);
      g.scale.set(scale);
    }
    return true;
  }

  /**
   * A layer took a hit. Ice melts as before; with debris on, a crate or chain comes apart: the bits it lost fly
   * off, a crate still standing jolts, and the last one is gone at once, its pieces taking its place.
   */
  private setLayer(layer: Layer, map: Map<number, LayerSprite>, i: number, value: number, frame: (v: number) => string): void {
    const entry = map.get(i);
    if (!entry || entry.value === value) return;
    const { sprite } = entry;
    layerFx(this.kit, layer, sprite.x, sprite.y);
    const breaks = layer !== 'ice' && this.fx.on(Fx.Debris);
    if (breaks) breakLayer(this.kit, layer, sprite.x, sprite.y, entry.value, value);
    if (value === 0) {
      map.delete(i);
      if (breaks) {
        sprite.destroy();
        return;
      }
      void this.scene.tweens
        .run(220, (k) => {
          sprite.scale.set(1 + k * 0.3);
          sprite.alpha = 1 - k;
        }, { ease: Ease.outQuad })
        .then(() => sprite.destroy());
      return;
    }
    entry.value = value;
    sprite.texture = this.atlas.get(frame(value));
    if (breaks && layer === 'crate') knock(this.kit, sprite);
    else void this.scene.tweens.run(200, (k) => sprite.scale.set(1.15 - 0.15 * k), { ease: Ease.outQuad });
  }

  // ---------- aim ----------

  /** Aims a booster: touching the board shows what it would take, letting go there strikes. Null stops aiming. */
  public aim(booster: AimedBooster | null): void {
    this.aiming = booster;
    this.aimAt = null;
    this.aimDown = false;
    this.drag = null;
    if (booster) {
      this.deselect();
      this.cancelHint();
    }
    this.drawAim();
  }

  /** A booster dragged out of its button: the aim follows the finger over the board. */
  public dragAim(x: number, y: number): void {
    if (this.aiming && this.inputEnabled) this.pointAim(this.cellAt(x, y));
  }

  /** Where these cells' centers are on the screen, client pixels: where a gain flies off to the progress toast. */
  public cellPoints(cells: Pos[]): { x: number; y: number }[] {
    const rect = this.canvas.getBoundingClientRect();
    return cells.map((p) => ({ x: rect.left + this.originX + (p.c + 0.5) * this.cell, y: rect.top + this.originY + (p.r + 0.5) * this.cell }));
  }

  /** Whether a box on the screen, client pixels, lies over any cell of the board (holes are no cells). */
  public covers(box: ScreenBox): boolean {
    const b = this.board;
    if (!b) return false;
    const rect = this.canvas.getBoundingClientRect();
    const x = rect.left + this.originX;
    const y = rect.top + this.originY;
    const c0 = Math.max(0, Math.floor((box.left - x) / this.cell));
    const c1 = Math.min(b.cols - 1, Math.ceil((box.right - x) / this.cell) - 1);
    const r0 = Math.max(0, Math.floor((box.top - y) / this.cell));
    const r1 = Math.min(b.rows - 1, Math.ceil((box.bottom - y) / this.cell) - 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (b.cells[r * b.cols + c].exists) return true;
    return false;
  }

  /** The dragged booster was let go here: the cell it strikes, or null off the board. */
  public dropAim(x: number, y: number): Pos | null {
    return this.aiming && this.inputEnabled ? this.cellAt(x, y) : null;
  }

  private pointAim(pos: Pos | null): void {
    if (pos?.r === this.aimAt?.r && pos?.c === this.aimAt?.c) return;
    this.aimAt = pos;
    this.drawAim();
  }

  /** The cells the booster would take, the aimed one brightest. */
  private drawAim(): void {
    for (const child of this.aimLayer.removeChildren()) child.destroy();
    const b = this.board;
    if (!b || !this.aiming || !this.aimAt) {
      this.scene.request();
      return;
    }
    const at = this.indexOf(this.aimAt);
    for (const i of strikeCells(b, this.aiming, at)) {
      const { r, c } = this.posOf(i);
      const s = this.sprite(FrameName.Aim, r, c);
      s.tint = AIM_TINTS[this.aiming];
      s.blendMode = 'add';
      s.alpha = i === at ? 1 : 0.6;
      this.aimLayer.addChild(s);
    }
    this.scene.request();
  }

  private pulseAim(dt: number): boolean {
    if (this.aimLayer.children.length === 0) return false;
    this.aimClock += dt;
    this.aimLayer.alpha = 0.8 + 0.2 * Math.sin(this.aimClock / AIM_PULSE);
    return true;
  }

  // ---------- hints ----------

  /**
   * Starts the idle timer: a possible move pulses when the player hesitates, or at once (`delay` 0) after a miss.
   * A hint already pulsing stays: only a made move (`cancelHint`) stops it.
   */
  public armHint(delay = HINT_DELAY): void {
    if (this.hinted.length > 0) return;
    window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.showHint(), delay);
  }

  /** A move is pulsing: a swap made now may just follow it. */
  public get hintShown(): boolean {
    return this.hinted.length > 0;
  }

  /** Call before the board changes under the hinted cells: their auras go. */
  public cancelHint(): void {
    window.clearTimeout(this.hintTimer);
    for (const aura of this.hintAuras) aura?.destroy();
    this.hinted = [];
    this.hintAuras = [];
  }

  private showHint(): void {
    if (!this.board || !this.inputEnabled) return;
    const moves = findMoves(this.board);
    if (moves.length === 0) return;
    this.hinted = moves[Math.floor(Math.random() * moves.length)];
    this.hintAuras = this.hinted.map(() => null);
    this.hintClock = 0;
    this.scene.request();
  }

  /** A hinted piece breathes a glow in its own outline from behind, the way a ready booster does. */
  private pulseHint(dt: number): boolean {
    if (this.hinted.length === 0) return false;
    this.hintClock += dt;
    const k = (1 - Math.cos((this.hintClock / HINT_BEAT) * Math.PI * 2)) / 2;
    this.hinted.forEach((i, n) => {
      const piece = this.grid[i];
      const sprite = this.spriteAt(i);
      if (!piece || !sprite) return;
      const aura = this.hintAuras[n] ?? this.addAura(piece, n);
      aura.position.copyFrom(sprite.position);
      aura.scale.set((sprite.scale.x / AURA_FIT) * (1 + HINT_SWELL * k));
      aura.alpha = HINT_GLOW * k;
    });
    return true;
  }

  private addAura(piece: Piece, n: number): Sprite {
    const round = piece.pearl || piece.special === Special.Prism;
    const aura = new Sprite(this.atlas.get(FrameName.aura(round ? NO_COLOR : piece.color)));
    aura.anchor.set(0.5);
    aura.blendMode = 'add';
    aura.tint = piece.pearl ? PEARL_GLOW : round ? WHITE : GEM_TINTS[piece.color];
    this.litLayer.addChild(aura);
    this.hintAuras[n] = aura;
    return aura;
  }

  // ---------- input ----------

  private onDown(e: PointerEvent): void {
    if (!this.inputEnabled) return;
    const pos = this.cellAt(e.clientX, e.clientY);
    if (this.aiming) {
      this.aimDown = true;
      this.pointAim(pos);
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (!pos || !this.isFree(pos)) {
      this.deselect();
      return;
    }
    // Next to the selected piece this is either the second tap or a swipe of its own: the finger tells on its way.
    if (!this.selected || !isAdjacent(this.selected, pos)) {
      this.select(pos);
      this.picks++;
    }
    this.drag = { pos, x: e.clientX, y: e.clientY };
    this.hold(this.lit.has(this.grid[this.indexOf(pos)]!.id));
    this.canvas.setPointerCapture(e.pointerId);
  }

  private onMove(e: PointerEvent): void {
    // A mouse aims by hovering; a finger by touching and sliding.
    if (this.aiming && this.inputEnabled && (this.aimDown || e.pointerType === 'mouse')) this.pointAim(this.cellAt(e.clientX, e.clientY));
    if (!this.drag || !this.inputEnabled) return;
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < this.cell * 0.32) return;
    const from = this.drag.pos;
    const to = Math.abs(dx) > Math.abs(dy) ? { r: from.r, c: from.c + Math.sign(dx) } : { r: from.r + Math.sign(dy), c: from.c };
    this.drag = null;
    this.hold(false);
    // A swipe beats the selection: the piece selected next to it is let go.
    if (this.selected && isAdjacent(this.selected, from)) this.picks++;
    this.deselect();
    this.swap(from, to, true);
  }

  /**
   * A finger lifted without swiping next to the selected piece is the second tap: they swap.
   * Aiming, letting go over a cell strikes it; anywhere else the aim just waits.
   */
  private onUp(e: PointerEvent): void {
    const tapped = this.drag?.pos;
    this.drag = null;
    this.hold(false);
    if (tapped && this.inputEnabled && this.selected && isAdjacent(this.selected, tapped)) {
      const from = this.selected;
      this.deselect();
      this.swap(from, tapped, false);
    }
    if (!this.aiming || !this.aimDown) return;
    this.aimDown = false;
    const pos = this.cellAt(e.clientX, e.clientY);
    if (pos && this.inputEnabled) this.input.onStrike(pos);
    else this.pointAim(null);
  }

  private hold(held: boolean): void {
    if (held === this.holding) return;
    this.holding = held;
    this.input.onHold(held);
  }

  /** Both cells must still be calm: a selection or a drag may have started before a cascade reached them. */
  private swap(from: Pos, to: Pos, drag: boolean): void {
    if (!this.isFree(from) || !this.isFree(to)) return;
    const repicks = Math.max(0, this.picks - 1);
    this.picks = 0;
    this.input.onSwap(from, to, { drag, repicks });
  }

  private isFree(p: Pos): boolean {
    const b = this.board!;
    if (p.r < 0 || p.r >= b.rows || p.c < 0 || p.c >= b.cols) return false;
    const i = this.indexOf(p);
    return this.grid[i] !== null && !this.locked.has(i);
  }

  /** The cell under a point of the screen, or null off the board. */
  private cellAt(x: number, y: number): Pos | null {
    const b = this.board;
    if (!b) return null;
    const rect = this.canvas.getBoundingClientRect();
    const c = Math.floor((x - rect.left - this.originX) / this.cell);
    const r = Math.floor((y - rect.top - this.originY) / this.cell);
    if (r < 0 || r >= b.rows || c < 0 || c >= b.cols || !b.cells[r * b.cols + c].exists) return null;
    return { r, c };
  }

  private select(pos: Pos): void {
    this.deselect();
    this.selected = pos;
    const sprite = this.spriteAt(this.indexOf(pos));
    if (!sprite) return;
    void this.scene.tweens.run(
      110,
      (k) => {
        // Only while this very cell stays selected: a quick re-selection must not leave it enlarged.
        if (this.selected === pos) sprite.scale.set(1 + 0.14 * k);
      },
      { ease: Ease.outQuad },
    );
  }

  private deselect(): void {
    if (this.selected) this.spriteAt(this.indexOf(this.selected))?.scale.set(1);
    this.selected = null;
    this.scene.request();
  }

  // ---------- helpers ----------

  private x(c: number): number {
    return (c + 0.5) * this.cell;
  }

  private y(r: number): number {
    return (r + 0.5) * this.cell;
  }

  /** The first row of the board in column `c`. */
  private topRow(c: number): number {
    const b = this.board!;
    let r = 0;
    while (r < b.rows - 1 && !b.cells[r * b.cols + c].exists) r++;
    return r;
  }

  private indexOf(p: Pos): number {
    return p.r * this.board!.cols + p.c;
  }

  private posOf(i: number): Pos {
    const cols = this.board!.cols;
    return { r: Math.floor(i / cols), c: i % cols };
  }

  private spriteAt(i: number): Sprite | undefined {
    const piece = this.grid[i];
    return piece ? this.sprites.get(piece.id) : undefined;
  }

  private pieceTexture(piece: Piece): Texture {
    if (piece.pearl) return this.atlas.get(FrameName.Pearl);
    return this.atlas.get(piece.special === Special.Prism ? FrameName.Prism : FrameName.gem(piece.color, piece.special));
  }

  private sprite(frame: string, r: number, c: number): Sprite {
    const s = new Sprite(this.atlas.get(frame));
    s.anchor.set(0.5);
    s.position.set(this.x(c), this.y(r));
    return s;
  }

  private addPiece(piece: Piece, pos: Pos): Sprite {
    const s = new Sprite(this.pieceTexture(piece));
    s.anchor.set(0.5);
    s.position.set(this.x(pos.c), this.y(pos.r));
    this.pieceLayer.addChild(s);
    this.sprites.set(piece.id, s);
    return s;
  }

  private addLayer(map: Map<number, LayerSprite>, layer: Container, i: number, frame: string, value: number): void {
    const { r, c } = this.posOf(i);
    const sprite = this.sprite(frame, r, c);
    layer.addChild(sprite);
    map.set(i, { sprite, value });
  }

  /** Delayed effect; dropped when the board was replaced meanwhile. */
  private after(delay: number, fn: () => void): void {
    const epoch = this.epoch;
    if (delay <= 0) fn();
    else {
      void this.scene.tweens.wait(delay).then(() => {
        if (epoch === this.epoch) fn();
      });
    }
  }
}

function tintOf(color: number): number {
  return color === NO_COLOR ? WHITE : GEM_TINTS[color];
}

/** Color of the piece that left `pos` in this step: a blast takes the color of the special that went off. */
function colorAt(ev: ClearEvent, pos: Pos): number {
  return ev.removed.find((rm) => rm.pos.r === pos.r && rm.pos.c === pos.c)?.color ?? NO_COLOR;
}
