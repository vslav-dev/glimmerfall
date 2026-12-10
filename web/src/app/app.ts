import { added, type Charges, comboGain, EARN, newCharges, spend, stock, winGain, withGain, withoutGain } from '@/app/boosters';
import { type Attempt, type CurrentLevel, type SaveData, defaultSave, flushSaves, loadSave, persist, randomSeed } from '@/app/save';
import { changeSetting, isSettingKey, SETTING_KEYS, type SettingKey, type Step } from '@/app/settings';
import { type Update, UpdateWatch } from '@/app/updates';
import { AudioBus } from '@/audio/audio';
import { playClear, playLayerHit } from '@/audio/cues';
import { chosen, VARIANTS } from '@/audio/sounds';
import { Sfx } from '@/audio/synth';
import { goalsOf, type MoveOptions, moveOptions } from '@/bot/features';
import { indexOf } from '@/core/board';
import { addExtraMoves, advance, boardMiddle, canAct, canRescue, canStrike, createGame, EXTRA_MOVES, makeMove, startFinale, starsFor, strike } from '@/core/game';
import { type AimedBooster, BlastKind, Booster, type GameEvent, type GameState, LevelKind, type Mechanic, ObjectiveKind, type Pos } from '@/core/types';
import { LevelDrafts } from '@/gen/drafts';
import { BoardSync, enqueue, fetchTable } from '@/leaderboard/leaderboard';
import { type DraftRequest, finalizeLevel, GEN_VERSION, isSound, twinMoves } from '@/gen/generator';
import { mechanicsOf, planLevel } from '@/gen/plan';
import { targetWinRate } from '@/player/difficulty';
import { paceFactor, updatePace } from '@/player/pace';
import {
  almost,
  countDay,
  endAttempt as endProgressAttempt,
  formFamily,
  inStretch,
  localDay,
  markViewed,
  observe,
  observeStrike,
  type Outcome,
  type Reached,
  recordLoss,
  Rank,
  recordWin,
  statusOf,
  stretchOf,
  takePending,
  TRACKS,
} from '@/progress/progress';
import { observeMove, observeOutcome, twinOf } from '@/player/model';
import { updateThreeStars } from '@/player/stars';
import { AttemptEnd, type AttemptRecord, newRecord, recordMiss, recordMove, recordStep, recordStrike, type SwapInput, trackAttempt } from '@/telemetry/attempt';
import { flushPerf, perfContext, timed } from '@/telemetry/perf';
import { exitApp, Haptic, haptic, isNative, onBackButton, onHidden, onVisible, setFullscreen, setHapticsEnabled } from '@/platform/platform';
import { track } from '@/telemetry/telemetry';
import { BoosterBar } from '@/ui/boosterBar';
import { headHtml } from '@/ui/leaderboardUi';
import { ProgressToasts } from '@/ui/progressUi';
import { Sparks } from '@/ui/sparks';
import { Action } from '@/ui/actions';
import { isSettingsPage, parentPage, SettingsPage } from '@/ui/settingsMenu';
import { Ui } from '@/ui/ui';
import { S } from '@/ui/strings';
import { BoardView } from '@/view/boardView';
import { Fx } from '@/view/fx/switches';
import { type ChainPace, ChainPaces, Timing } from '@/view/fx/timeline';
import type { Scene } from '@/view/scene';

const Mode = {
  Title: 'title',
  Play: 'play',
  Pause: 'pause',
  Settings: 'settings',
  Sounds: 'sounds',
  Effects: 'effects',
  Finale: 'finale',
  Won: 'won',
  Lost: 'lost',
  /** the update notice is open */
  Update: 'update',
  Help: 'help',
  Achievements: 'achievements',
  Leaderboard: 'leaderboard',
  /** a congratulation on a rare tier, as a level ends */
  Congrats: 'congrats',
} as const;
type Mode = (typeof Mode)[keyof typeof Mode];

/** Off until there is something to pay for extra moves with (ads, coins): out of moves means a plain loss. */
const OFFER_EXTRA_MOVES = false;
/** An outcome eased by boosters teaches the player's strength this much: the twin plays without them. */
const BOOSTED_WEIGHT = 0.5;

/** a piece landing in the progress toast ticks like a star mark, higher as the tier nears, and quietly */
const TICK_PITCH = 1.3;
const TICK_RISE = 0.6;
const TICK_GAIN = 0.35;

/** A share of a win's gain: the moves left that feed the star, the stars that feed the meteor. */
type WinShare = { moves: number; stars: number };

/**
 * A won level's gain flies into the bar: `moves` left at the win (the stars follow the score as the finale adds to it),
 * the share that took off as sparks, the charge their landed sparks carried in (what the bar adds), and the sparks
 * still in the air.
 */
type WinGain = { moves: number; sent: WinShare; landed: Charges; landing: Promise<void> };

/** Game flow: screens, moves, results, persistence. Owns no rules (core) and draws nothing itself (view, ui). */
export class GameApp {
  private readonly ui: Ui;
  private readonly boosters: BoosterBar;
  private readonly sparks: Sparks;
  private readonly toasts: ProgressToasts;
  /** what the level's end shows once its congratulation is closed */
  private afterCongrats: (() => void) | null = null;
  private readonly view: BoardView;
  private readonly audio = new AudioBus();
  private readonly drafts = new LevelDrafts();
  /** the leaderboard's outbox, sent as attempts end (plans/23) */
  private readonly board = new BoardSync(
    () => this.save.board,
    () => this.onBoardSent(),
  );
  /** counts the leaderboard's table loads: an answer to an older one is not shown */
  private tableAsked = 0;
  /** what the open leaderboard counts gains after: the time of the table seen before it opened */
  private tableSince: number | undefined;
  private save: SaveData = defaultSave();
  private game: GameState | null = null;
  private mode: Mode = Mode.Title;
  /** where a menu opened from the pause or the title (settings, the guide) goes back to */
  private menuReturn: Mode = Mode.Title;
  /** the settings' page open now, or last: the sound and effects pickers go back to it */
  private settingsPage: SettingsPage = SettingsPage.Root;
  /** how fast each step of a chain plays: the player's setting picks it (applySetting) */
  private chainPace: ChainPace = ChainPaces.ramp;
  /** the win card shown last: the achievements opened from it go back to it */
  private wonCard: ((still: boolean) => void) | null = null;
  /** game whose board steps are being played back; the player may keep swapping meanwhile */
  private running: GameState | null = null;
  /** a finger rests on a lit special: the chain plays slowly */
  private holding = false;
  /** swap animations in flight; the next board step waits for them */
  private readonly swaps = new Set<Promise<void>>();
  private actionRunning = false;
  /** where the stage sat at the last resize, so the board knows how far its canvas moved */
  private stageAt = { x: 0, y: 0 };
  /** the calm board's moves, valued once when it came to rest: the next swap is read against them */
  private rest: MoveOptions | null = null;
  /** when the player could last act: thinking time of the next swap counts from here */
  private thinkFrom = 0;
  /** where the player's last move landed in this attempt, or -1: where they are looking */
  private lastTo = -1;
  /** the booster being aimed, or null */
  private aiming: AimedBooster | null = null;
  /** the gain of the level being won, flying into the bar; null outside a win */
  private win: WinGain | null = null;
  /** supernova charge in the air: saved, not shown yet */
  private novaFlying = 0;
  /** a newer build is live, once noticed */
  private update: Update | null = null;
  /** asks for a newer build; none in a native shell */
  private updates: UpdateWatch | null = null;
  /** where the update notice returns to */
  private updateReturn: Mode = Mode.Title;
  /** `?debug` in the URL shows level and difficulty numbers for tuning, and fills the boosters at each level */
  private readonly debugEl = new URLSearchParams(location.search).has('debug') ? createDebugEl() : null;

  public constructor(
    root: HTMLElement,
    private readonly scene: Scene,
    canvas: HTMLCanvasElement,
  ) {
    this.ui = new Ui(root, (action, item) => void this.onAction(action, item));
    this.boosters = new BoosterBar(root.querySelector<HTMLElement>('#boosters')!, () => this.audio.play(Sfx.Charged), {
      start: (b) => this.startAim(b),
      move: (x, y) => this.view.dragAim(x, y),
      drop: (at) => this.dropAim(at),
    });
    this.sparks = new Sparks(root.querySelector<HTMLElement>('#sparks')!, () => this.save.settings.effects[Fx.BoosterSparks] !== false);
    const progressOn = (): boolean => this.save.settings.effects[Fx.Progress] !== false;
    const icon = (frame: string): string => this.ui.icon(frame);
    this.toasts = new ProgressToasts(
      root.querySelector<HTMLElement>('#boosters')!,
      root.querySelector<HTMLElement>('#sparks')!,
      icon,
      progressOn,
      (fill) => this.audio.play(Sfx.Star, TICK_PITCH + fill * TICK_RISE, TICK_GAIN),
      (box) => this.view.covers(box),
    );
    this.view = new BoardView(scene, canvas, {
      onSwap: (a, b, input) => void this.onSwap(a, b, input),
      onStrike: (at) => this.onStrike(at),
      onLayerHit: (layer, far) => playLayerHit(this.audio, layer, far),
      onHold: (held) => this.onHold(held),
    });

    const stage = root.querySelector<HTMLElement>('#stage')!;
    new ResizeObserver(() => this.resize(stage)).observe(stage);
    this.resize(stage);

    // Mobile browsers allow audio only after a gesture; every tap re-checks cheaply.
    document.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    onHidden(() => {
      if (this.mode === Mode.Play) this.pause();
      this.audio.suspend();
      this.persist();
    });
    onVisible(() => {
      this.audio.resume();
      void this.board.send();
    });
    onBackButton(() => void this.onBack());
  }

  public async init(): Promise<void> {
    this.save = await loadSave();
    // Attempts left unconfirmed when the game last closed go out first.
    void this.board.send();
    this.applySettings();
    this.ui.setTheme(this.save.level);
    this.showTitle();
    if (!this.save.current) void this.drafts.get(this.draftRequest(this.save.level, this.view.rowsFit));
    // The web build updates by reloading; a native shell ships its files and updates through its store.
    if (!isNative) {
      this.updates = new UpdateWatch(__APP_VERSION__, (update) => this.onUpdate(update));
      this.updates.start();
    }
  }

  // ---------- flow ----------

  private showTitle(): void {
    flushPerf('title');
    perfContext({ level: null, board: null });
    this.mode = Mode.Title;
    this.game = null;
    this.aiming = null;
    this.view.inputEnabled = false;
    this.view.clear();
    this.ui.hideHud();
    this.boosters.hide();
    this.toasts.hide();
    this.ui.showTitle(this.save.level, this.save.current?.attempt != null, this.update !== null, this.save.progress);
  }

  /** The level to play now; a new one is built when the saved one is already won. The next one is built meanwhile. */
  private async currentLevel(): Promise<CurrentLevel> {
    const n = this.save.level;
    // The rows this screen holds at the player's piece size (plans/25), measured now: another phone, another frame.
    const rows = this.view.rowsFit;
    let current = this.save.current;
    // A level built by an older generator is rebuilt, unless an attempt on it is under way.
    const stale = current && current.draft.version !== GEN_VERSION && !current.attempt;
    // A level whose board got stuck, or one that is not sound (plans/21), whatever built it, is built anew on a seed of its own.
    const broken = current && (current.stuck === true || !isSound(current.draft));
    // A board taller than the screen holds would shrink its pieces: rebuilt for this screen before an attempt starts.
    const tall = current && current.draft.level.rows > rows && !current.attempt;
    if (!current || current.draft.request.number !== n || stale || broken || tall) {
      const same = current?.draft.request.number === n;
      const kept = current?.draft.request.reroll ?? 0;
      const reroll = !same ? 0 : broken ? kept + 1 : tall ? kept : 0;
      current = { draft: await this.drafts.get(this.draftRequest(n, rows, reroll)), fails: same ? current!.fails : 0, attempt: null };
      this.save.current = current;
    }
    void this.drafts.get(this.draftRequest(n + 1, rows));
    return current;
  }

  /**
   * A level of this player, for their twin as it reads now, cut for `rows` of the screen (plans/25);
   * `reroll`: how many times it was built anew (plans/21).
   */
  private draftRequest(n: number, rows: number, reroll = 0): DraftRequest {
    const { player } = this.save;
    return { seed: this.save.seed, number: n, style: twinOf(player.model), pace: paceFactor(player.pace), reroll, rows };
  }

  /**
   * A new attempt on a fresh random board, finalized for the target of this moment: the difficulty setting
   * and failures so far, and the player's own 3-star rate. Difficulty is calibrated over many boards, not this one.
   */
  private startAttempt(current: CurrentLevel): Attempt {
    const n = current.draft.request.number;
    const { settings, player } = this.save;
    const target = targetWinRate(planLevel(n).baseWinRate, settings.difficulty, current.fails);
    const def = finalizeLevel(current.draft, target, player.threeStars);
    const seed = randomSeed();
    current.attempt = { game: createGame(def, seed), record: newRecord(seed), target, threeStars: player.threeStars };
    return current.attempt;
  }

  /** Straight into play: no level card in between, the HUD shows the goals and explains them on tap. */
  private async playLevel(): Promise<void> {
    flushPerf('level');
    this.updates?.poke();
    // Measured behind the curtain: draft wait, calibration, board build.
    await this.ui.curtain(() => timed('level', async () => {
      const current = await this.currentLevel();
      const game = (current.attempt ?? this.startAttempt(current)).game;
      this.game = game;
      this.rest = null;
      this.lastTo = -1;
      this.aiming = null;
      this.win = null;
      if (this.debugEl) for (const b of Object.values(Booster)) this.save.boosters[b] = EARN[b].unit * EARN[b].max;
      perfContext({ level: game.level.number, board: `${game.board.cols}x${game.board.rows}` });
      this.view.inputEnabled = false;
      this.persist();
      this.view.setTileTint(this.ui.setTheme(game.level.number));
      this.ui.hideOverlay();
      this.ui.showHud(game.level);
      this.ui.updateHud(game);
      this.boosters.show(this.shownCharges());
      this.view.setBoard(game.board, game.level.objectives.some((o) => o.kind === ObjectiveKind.Pearl));
      this.showDebug();
    }));
    const game = this.game;
    const current = this.save.current;
    if (!game || !current) return;
    this.mode = Mode.Play;
    await this.view.entrance();
    if (this.game !== game) return;
    const day = countDay(this.save.progress, localDay(new Date()));
    if (day) this.reportTier(day);
    this.announce(game, current.fails);
    // A save made mid-cascade or right after the last move resumes from there.
    void this.run(game);
  }

  /** A newer build is live: its button shows under the board, and on the title screen. */
  private onUpdate(update: Update): void {
    this.update = update;
    track('update', { event: 'found', to: update.version });
    this.boosters.showUpdate();
    if (this.mode === Mode.Title) this.showTitle();
  }

  /** The notice: what the new version brings. From play it pauses the level; "later" goes back where it was. */
  private openUpdate(): void {
    if (!this.update || (this.mode !== Mode.Play && this.mode !== Mode.Title)) return;
    this.updateReturn = this.mode;
    if (this.mode === Mode.Play) this.pause();
    this.mode = Mode.Update;
    this.ui.showUpdate(__APP_VERSION__, this.update);
  }

  private closeUpdate(): void {
    if (this.mode !== Mode.Update) return;
    if (this.updateReturn === Mode.Play) this.resume();
    else this.showTitle();
  }

  /** Reloads into the new build once the save is written: a level in progress resumes where it was. */
  private async applyUpdate(): Promise<void> {
    track('update', { event: 'applied', to: this.update?.version ?? null });
    flushPerf('update');
    this.persist();
    await flushSaves();
    location.reload();
  }

  /**
   * A mechanic's own level, and the first level with a mechanic the player has not met (one that came after they
   * passed its level), open with the goals explained; otherwise a short flash names the level.
   */
  private announce(game: GameState, fails: number): void {
    const def = game.level;
    const { met } = this.save;
    const fresh = mechanicsOf(def).filter((m) => !met.includes(m));
    if (game.movesMade === 0 && (def.intro !== null || fresh.length > 0)) {
      met.push(...fresh);
      this.persist();
      this.showGoals(fresh[0] ?? def.intro);
      return;
    }
    this.ui.flashText(fails >= 3 ? S.assist : def.kind === LevelKind.Hard ? S.hard : S.level(def.number));
  }

  /** `intro`: the new mechanic the card names. */
  private showGoals(intro: Mechanic | null): void {
    if (!this.game) return;
    this.mode = Mode.Pause;
    this.view.inputEnabled = false;
    this.view.cancelHint();
    this.ui.showGoals(this.game, intro);
  }

  /** Swaps are accepted while a cascade plays on, as long as both cells are calm (the view checks that). */
  private onSwap(a: Pos, b: Pos, input: SwapInput): void {
    const game = this.game;
    if (this.mode !== Mode.Play || !game) return;
    const hint = this.view.hintShown;
    const swap = makeMove(game, a, b);
    if (!swap) return;
    if (swap.valid) {
      // Only a real move ends the hint; a rejected swap leaves it pulsing.
      this.view.cancelHint();
      this.learn(game, a, b, hint, input);
    }
    const anim = this.view.play([swap], (ev) => this.feedback(ev));
    this.swaps.add(anim);
    void anim.then(() => this.swaps.delete(anim));
    if (!swap.valid) {
      const record = this.recordOf(game);
      // An invalid swap leaves the board as it was: the cells are what the player tried.
      if (record) recordMiss(record, game.board, a, b);
      // A miss shows a possible move as soon as the pieces are back; mid-cascade the rest arms the usual wait.
      void anim.then(() => {
        if (this.game === game && this.running !== game && this.mode === Mode.Play) this.view.armHint(0);
      });
      return;
    }
    this.ui.updateHud(game);
    this.updateInput();
    void this.run(game);
  }

  /** The aimed booster was let go over a cell: it strikes there. */
  private onStrike(at: Pos): void {
    if (this.aiming) this.fire(this.aiming, at);
  }

  /** A tap on the supernova sets it off at once from the board's middle: it takes the whole board, nothing to aim. */
  private fireNova(): void {
    const game = this.game;
    if (this.mode !== Mode.Play || !game) return;
    if (stock(this.save.boosters, Booster.Supernova) < 1) this.ui.flashText(S.boosterHint.supernova);
    else this.fire(Booster.Supernova, boardMiddle(game.board));
  }

  /** The booster strikes the cell in the next step, and is spent; an aimed one stops being aimed. */
  private fire(booster: Booster, at: Pos): void {
    const game = this.game;
    if (this.mode !== Mode.Play || !game || this.running === game) return;
    if (stock(this.save.boosters, booster) < 1 || !strike(game, booster, at)) return;
    spend(this.save.boosters, booster);
    this.boosters.beckon(false);
    this.showProgress(observeStrike(this.save.progress, booster, at));
    const record = this.recordOf(game);
    if (record) recordStrike(record, game.board, booster, at);
    // The moves valued at rest no longer stand: the next swap is not read against them.
    this.rest = null;
    this.thinkFrom = performance.now();
    this.aiming = null;
    this.view.aim(null);
    this.persist();
    this.updateInput();
    void this.run(game);
  }

  /** A tap on a booster: aims it, or stops aiming it. One not charged yet says how it charges. */
  private toggleAim(booster: AimedBooster): void {
    if (this.mode !== Mode.Play || !this.game) return;
    if (this.aiming === booster) {
      this.stopAim();
      this.updateInput();
    } else if (stock(this.save.boosters, booster) < 1) {
      this.ui.flashText(S.boosterHint[booster]);
    } else {
      this.startAim(booster);
    }
  }

  /** Aims a booster, by a tap or a drag out of its button; false when it cannot strike now. */
  private startAim(booster: AimedBooster): boolean {
    const game = this.game;
    if (this.mode !== Mode.Play || !game || stock(this.save.boosters, booster) < 1 || !canStrike(game) || this.running === game) return false;
    if (this.aiming !== booster) {
      this.aiming = booster;
      this.view.aim(booster);
      this.ui.flashText(S.aim[booster]);
    }
    this.updateInput();
    return true;
  }

  /** A dragged booster let go: over a cell it strikes there, anywhere else it goes back to its button. */
  private dropAim(at: { x: number; y: number } | null): void {
    const cell = at && this.view.dropAim(at.x, at.y);
    if (cell) {
      this.onStrike(cell);
      return;
    }
    this.stopAim();
    this.updateInput();
  }

  private stopAim(): void {
    if (!this.aiming) return;
    this.aiming = null;
    this.view.aim(null);
    if (this.game && this.running !== this.game && this.mode === Mode.Play) this.view.armHint();
  }

  /**
   * The bar follows the saved charges; once the level is won, the win's gain too, a unit with each spark that lands:
   * the star fills from the moves left, the meteor from each star mark the win and then the score reaches.
   */
  private updateBoosters(): void {
    const game = this.game;
    if (!game) return;
    const usable = this.mode === Mode.Play && canStrike(game) && this.running !== game;
    if (!usable) this.stopAim();
    if (this.win) this.sendGain(game, this.win);
    const landed = this.win?.landed;
    this.boosters.update(landed ? withGain(this.shownCharges(), landed) : this.shownCharges(), usable, this.aiming);
  }

  /** The saved charges less the supernova charge not landed in the bar yet: what the bar shows. */
  private shownCharges(): Charges {
    return withoutGain(this.save.boosters, { [Booster.Supernova]: this.novaFlying });
  }

  /** A prism the player swapped went off: its supernova charge is saved now and flies off its cell into the bar at once. */
  private earnNova(at: Pos, units: number): void {
    const before = this.save.boosters;
    this.save.boosters = withGain(before, { [Booster.Supernova]: units });
    const gained = added(Booster.Supernova, before, this.save.boosters);
    if (gained <= 0) return;
    this.novaFlying += gained;
    const [from] = this.view.cellPoints([at]);
    void this.sparks.fly(Booster.Supernova, from, this.boosters.orb(Booster.Supernova), gained, (units) => {
      this.novaFlying -= units;
      this.boosters.gulp(Booster.Supernova);
      this.updateBoosters();
    });
  }

  /** Sends off what of the win's gain has not flown yet: the moves left to the star, each new star mark to the meteor. */
  private sendGain(game: GameState, win: WinGain): void {
    if (win.moves > win.sent.moves) this.fly(win, Booster.Star, this.ui.movesOrb(), { ...win.sent, moves: win.moves });
    const stars = starsFor(game);
    for (let k = win.sent.stars + 1; k <= stars; k++) {
      const next = { ...win.sent, stars: k };
      // The win's sliver of the supernova takes off with the first star's meteor share.
      if (k === 1) this.fly(win, Booster.Supernova, this.ui.starMark(k), next, false);
      this.fly(win, Booster.Meteor, this.ui.starMark(k), next);
    }
  }

  /**
   * One leg of the gain: its sparks carry the charge it adds; the bar takes each one's share in as it lands.
   * `advance` off sends a leg that shares its step with the next one: that one moves the gain on.
   */
  private fly(win: WinGain, b: Booster, from: HTMLElement | undefined, next: WinShare, advance = true): void {
    const units = added(b, this.chargesWith(win.sent), this.chargesWith(next));
    if (advance) win.sent = next;
    const landing = this.sparks.fly(b, from, this.boosters.orb(b), units, (units) => {
      this.boosters.gulp(b);
      if (this.win !== win) return;
      win.landed = { ...win.landed, [b]: win.landed[b] + units };
      this.updateBoosters();
    });
    win.landing = Promise.all([win.landing, landing]).then(() => undefined);
  }

  /** The saved charges with a share of the win's gain added. */
  private chargesWith(share: WinShare): Charges {
    return withGain(this.save.boosters, winGain(share.moves, share.stars));
  }

  /** Plays board steps one by one until the board rests, then ends the level or waits for the player. */
  private async run(game: GameState): Promise<void> {
    if (this.running === game) return;
    this.running = game;
    while (this.game === game) {
      while (this.swaps.size > 0) await Promise.all(this.swaps);
      if (this.game !== game) break;
      const events = timed('advance', () => advance(game));
      if (!events) break;
      const record = this.recordOf(game);
      if (record) recordStep(record);
      this.ui.updateHud(game);
      this.updateInput();
      this.scene.tweens.speed = this.chainSpeed(game);
      await this.view.play(events, (ev) => this.feedback(ev));
    }
    this.scene.tweens.speed = 1;
    if (this.running === game) this.running = null;
    if (this.game !== game) return;
    this.ui.updateHud(game);
    this.updateInput();
    this.persist();
    await this.onRest();
  }

  /** A finger on a lit special slows the chain down at once, so a combo of two lit ones is easier to catch. */
  private onHold(held: boolean): void {
    this.holding = held;
    if (this.running) this.scene.tweens.speed = this.chainSpeed(this.running);
  }

  private chainSpeed(game: GameState): number {
    return this.holding ? Timing.holdSpeed : this.chainPace(game.cascade);
  }

  /** The board is calm: finish the level or let the player think. Deferred while paused. */
  private async onRest(): Promise<void> {
    const game = this.game;
    if (!game || this.running === game || this.mode !== Mode.Play) return;
    if (game.status === 'won') await this.finishWin(game);
    else if (game.status === 'lost' && game.movesLeft > 0) await this.rebuildStuck(game);
    else if (game.status === 'lost' && this.canRescue(game)) this.offerRescue();
    else if (game.status === 'lost') this.showLose(game);
    else {
      this.rest = timed('options', () => moveOptions(game.board, goalsOf(game), this.lastTo));
      this.thinkFrom = performance.now();
      this.view.armHint();
    }
  }

  /**
   * A valid swap goes into the attempt record. Made on the calm board without a hint, it also shows
   * how the player picks among all the moves there were: that teaches their taste.
   */
  private learn(game: GameState, a: Pos, b: Pos, hint: boolean, input: SwapInput): void {
    const now = performance.now();
    const record = this.recordOf(game);
    // makeMove already swapped the pieces; the cells are what the record needs.
    if (record) recordMove(record, game.board, a, b, hint, now - this.thinkFrom, input);
    this.thinkFrom = now;
    const from = indexOf(game.board, a.r, a.c);
    const to = indexOf(game.board, b.r, b.c);
    this.lastTo = to;
    const options = this.rest;
    this.rest = null;
    if (!options || hint) return;
    const chosen = options.moves.findIndex(([i, j]) => (i === from && j === to) || (i === to && j === from));
    if (chosen >= 0) observeMove(this.save.player.model, options, chosen);
  }

  private recordOf(game: GameState): AttemptRecord | null {
    const attempt = this.save.current?.attempt;
    return attempt?.game === game ? attempt.record : null;
  }

  /** Reports the attempt, then lets the player's strength, star rate and pace learn from it. */
  private endAttempt(game: GameState, end: AttemptEnd, left: number, stars: number): void {
    const attempt = this.save.current?.attempt;
    const current = this.save.current;
    if (!current || !attempt || attempt.game !== game) return;
    const { player, settings } = this.save;
    const { record, target, threeStars } = attempt;
    trackAttempt({ draft: current.draft, game, record, end, left, stars, fails: current.fails, difficulty: settings.difficulty, target, threeStars, model: player.model, view: this.view.fit, cellSize: settings.cellSize, gains: this.save.progress.attempt });
    // Into the outbox with the progress it added: the caller's save writes both at once, before any answer can come.
    enqueue(this.save.board, settings.difficulty, this.save.progress.attempt);
    void this.board.send();
    endProgressAttempt(this.save.progress);
    // A stuck board says nothing about the player: the level broke.
    if (end === AttemptEnd.Stuck) return;
    // An abandoned attempt has no outcome: it teaches neither strength nor stars.
    const weight = game.strikes > 0 ? BOOSTED_WEIGHT : 1;
    if (end !== AttemptEnd.Restart) observeOutcome(player.model, end === AttemptEnd.Won, game.level.targetWinRate, weight);
    if (end === AttemptEnd.Won) player.threeStars = updateThreeStars(player.threeStars, stars === 3);
    const progress = Math.min(...game.level.objectives.map((o, k) => game.progress[k] / o.target));
    player.pace = updatePace(player.pace, twinMoves(current.draft, game.level), game.movesMade, progress);
  }

  private async finishWin(game: GameState): Promise<void> {
    this.mode = Mode.Finale;
    const movesAtWin = game.movesLeft;
    haptic(Haptic.Success);
    this.ui.flashText(S.win);
    // The moves left turn into specials on the board and, as the counter rolls down, fly off the orb to the star.
    const finale = movesAtWin > 0 ? startFinale(game) : [];
    const win: WinGain = { moves: movesAtWin, sent: { moves: 0, stars: 0 }, landed: newCharges(), landing: Promise.resolve() };
    this.win = win;
    this.updateBoosters();
    this.ui.updateHud(game);
    if (movesAtWin > 0) {
      // The finale continues the winning chain: it opens at the speed that chain reached.
      this.scene.tweens.speed = this.chainSpeed(game);
      await this.view.play(finale, (ev) => this.feedback(ev));
      await this.run(game);
      this.ui.updateHud(game);
    }

    const def = game.level;
    const stars = starsFor(game);
    // The bar shows the win's gain as its sparks land and the fill rises; it is saved once all of it has played out.
    this.updateBoosters();
    await win.landing;
    await this.boosters.settled();
    this.save.boosters = withGain(this.save.boosters, winGain(movesAtWin, stars));
    const best = this.save.stars[def.number - 1] ?? 0;
    const won = recordWin(this.save.progress, {
      stars,
      newStars: Math.max(0, stars - best),
      left: movesAtWin,
      fails: this.save.current?.fails ?? 0,
      hard: def.kind === LevelKind.Hard,
      mechanics: mechanicsOf(def),
      family: formFamily(this.save.current?.draft.archetype ?? null),
      form: { rows: def.rows, cols: def.cols, mask: def.mask.join('') },
    });
    won.reached.forEach((r) => this.reportTier(r));
    const near = almost(this.save.progress);
    this.endAttempt(game, AttemptEnd.Won, movesAtWin, stars);
    this.save.stars[def.number - 1] = Math.max(best, stars);
    this.save.level = def.number + 1;
    this.save.current = null;
    this.game = null;
    this.win = null;
    this.persist();

    await this.view.vanish();
    this.ui.hideHud();
    this.boosters.hide();
    this.toasts.hide();
    const quiet = won.reached.filter((r) => r.rank === Rank.Quiet);
    const card = (still: boolean): void => this.ui.showWin(this.save.level, stars, game.score, quiet, near, still);
    this.wonCard = card;
    this.greet(() => {
      this.mode = Mode.Won;
      card(false);
      this.reportWinCard(near.length, quiet.length);
      this.audio.play(Sfx.Win);
      for (let k = 0; k < stars; k++) setTimeout(() => this.audio.play(Sfx.Star, 1 + k * 0.12), 150 + k * 120);
    });
  }

  /**
   * The level is over: tiers rare enough for their own screen, reached in it or as it began, come first,
   * then `then` shows the level's end. Several days' worth of tiers is a card, a week's or more is fireworks.
   */
  private greet(then: () => void): void {
    const tiers = takePending(this.save.progress);
    if (tiers.length === 0) {
      then();
      return;
    }
    this.persist();
    this.mode = Mode.Congrats;
    this.afterCongrats = then;
    this.ui.showCongrats(tiers);
    haptic(Haptic.Success);
    this.audio.play(tiers.some((r) => r.rank === Rank.Grand) ? Sfx.Win : Sfx.Charged);
  }

  private closeCongrats(): void {
    const then = this.afterCongrats;
    this.afterCongrats = null;
    if (this.mode === Mode.Congrats) then?.();
  }

  /** Out of moves with goals left and a booster saved: the level is not lost before the player says so. */
  private canRescue(game: GameState): boolean {
    return canRescue(game) && Object.values(Booster).some((b) => stock(this.save.boosters, b) > 0);
  }

  private offerRescue(): void {
    this.boosters.beckon(true);
    this.updateBoosters();
    this.ui.flashText(S.rescue);
  }

  private showLose(game: GameState): void {
    this.boosters.beckon(false);
    this.toasts.hide();
    this.greet(() => {
      this.mode = Mode.Lost;
      this.audio.play(Sfx.Lose);
      this.ui.showLose(game, OFFER_EXTRA_MOVES && !game.extraMovesUsed, EXTRA_MOVES);
    });
  }

  /**
   * The board ran out of moves with moves still left and no shuffle found one: the level broke, the player did not
   * lose (plans/21). The attempt is reported as stuck, counts no failure and teaches nothing; the level is built anew,
   * and the mark is saved first, so a game closed meanwhile rebuilds it too.
   */
  private async rebuildStuck(game: GameState): Promise<void> {
    const current = this.save.current;
    if (!current || current.attempt?.game !== game) return;
    this.endAttempt(game, AttemptEnd.Stuck, game.movesLeft, 0);
    current.attempt = null;
    current.stuck = true;
    this.game = null;
    this.persist();
    this.ui.flashText(S.rebuilt);
    await this.playLevel();
  }

  /** Ends the attempt as a failure; the next one is finalized with the failure counted. */
  private failLevel(end: AttemptEnd): void {
    const current = this.save.current;
    const game = current?.attempt?.game;
    if (!current || !game) return;
    this.endAttempt(game, end, game.movesLeft, 0);
    if (end === AttemptEnd.Lost) recordLoss(this.save.progress);
    current.fails++;
    current.attempt = null;
    this.game = null;
    this.persist();
  }

  private pause(): void {
    this.stopAim();
    const record = this.game && this.recordOf(this.game);
    if (record) record.pauses++;
    this.mode = Mode.Pause;
    this.view.inputEnabled = false;
    this.view.cancelHint();
    this.ui.showPause(this.save.level);
  }

  private resume(): void {
    this.mode = Mode.Play;
    this.ui.hideOverlay();
    this.updateInput();
    void this.onRest();
  }

  /** Out of moves the board takes no swaps; an aimed booster still takes its cell. */
  private updateInput(): void {
    const game = this.game;
    this.view.inputEnabled = this.mode === Mode.Play && game !== null && (canAct(game) || (this.aiming !== null && canRescue(game)));
    this.updateBoosters();
  }

  // ---------- actions ----------

  /** Screen actions run one at a time; a double tap must not start a level twice. */
  private async onAction(action: Action, item?: string): Promise<void> {
    if (action === Action.ToggleEffect) {
      this.audio.play(Sfx.Button);
      this.toggleEffect(item as Fx);
      return;
    }
    if (item && this.mode === Mode.Sounds) {
      // the sound menu plays the variant itself, without the button sound over it
      this.pickSound(action, item as Sfx);
      return;
    }
    if (this.actionRunning) return;
    this.actionRunning = true;
    this.audio.play(Sfx.Button);
    try {
      await this.runAction(action, item);
    } finally {
      this.actionRunning = false;
    }
  }

  /** `item`: the track a tier on the win card opens the achievements at. */
  private async runAction(action: Action, item?: string): Promise<void> {
    switch (action) {
      case Action.Play:
      case Action.Next:
        await this.playLevel();
        break;
      case Action.Goals:
        if (this.mode === Mode.Play && this.game) this.showGoals(this.game.level.intro);
        break;
      case Action.Update:
        this.openUpdate();
        break;
      case Action.GiveUp:
        if (this.game && this.mode === Mode.Play && this.running !== this.game && this.canRescue(this.game)) {
          // The player said so: the level is lost and played again at once, with no lose card between.
          this.stopAim();
          this.failLevel(AttemptEnd.Lost);
          await this.playLevel();
        }
        break;
      case Action.UpdateLater:
        this.closeUpdate();
        break;
      case Action.ApplyUpdate:
        await this.applyUpdate();
        break;
      case Action.Star:
        this.toggleAim(Booster.Star);
        break;
      case Action.Meteor:
        this.toggleAim(Booster.Meteor);
        break;
      case Action.Supernova:
        this.fireNova();
        break;
      case Action.Pause:
        if (this.mode === Mode.Play) this.pause();
        break;
      case Action.Resume:
        this.resume();
        break;
      case Action.Restart:
        if ((this.game?.movesMade ?? 0) > 0) this.failLevel(AttemptEnd.Restart);
        else if (this.save.current) this.save.current.attempt = null;
        await this.playLevel();
        break;
      case Action.Retry:
        this.failLevel(AttemptEnd.Lost);
        await this.playLevel();
        break;
      case Action.ExtraMoves:
        if (this.game && this.mode === Mode.Lost) {
          addExtraMoves(this.game);
          this.persist();
          this.ui.updateHud(this.game);
          this.ui.hideOverlay();
          this.mode = Mode.Play;
          // Runs the board to rest again: a board without moves gets shuffled.
          void this.run(this.game);
        }
        break;
      case Action.Menu:
        if (this.mode === Mode.Lost) this.failLevel(AttemptEnd.Lost);
        await this.ui.curtain(() => this.showTitle());
        break;
      case Action.Help:
        this.menuReturn = this.mode;
        this.mode = Mode.Help;
        this.ui.showHelp();
        break;
      case Action.Continue:
        this.closeCongrats();
        break;
      case Action.Achievements:
        this.menuReturn = this.mode;
        this.mode = Mode.Achievements;
        this.ui.showAchievements(this.save.progress, item);
        markViewed(this.save.progress);
        this.persist();
        break;
      case Action.Leaderboard:
        this.menuReturn = this.mode;
        this.mode = Mode.Leaderboard;
        this.openLeaderboard();
        break;
      case Action.LeaderboardInfo:
        if (this.mode === Mode.Leaderboard) this.ui.showLeaderboardInfo();
        break;
      case Action.CloseLeaderboardInfo:
        this.ui.closeLeaderboardInfo();
        break;
      case Action.Settings:
        this.menuReturn = this.mode;
        this.openSettings(SettingsPage.Root);
        break;
      case Action.SettingsPage:
        if (isSettingsPage(item)) this.openSettings(item);
        break;
      case Action.Sounds:
        this.mode = Mode.Sounds;
        this.ui.showSounds(this.save.settings.sounds);
        break;
      case Action.Effects:
        this.mode = Mode.Effects;
        this.ui.showEffects(this.save.settings.effects);
        break;
      case Action.Back: {
        // Back walks up the settings one card at a time: picker → its page → the settings → where they were opened.
        if (this.mode === Mode.Sounds || this.mode === Mode.Effects) {
          this.openSettings(this.settingsPage);
          break;
        }
        const parent = this.mode === Mode.Settings ? parentPage(this.settingsPage) : null;
        if (parent) {
          this.openSettings(parent);
          break;
        }
        this.mode = this.menuReturn;
        if (this.mode === Mode.Pause) this.ui.showPause(this.save.level);
        else if (this.mode === Mode.Won && this.wonCard) this.wonCard(true);
        else this.showTitle();
        break;
      }
      case Action.SettingSwitch:
      case Action.SettingDown:
      case Action.SettingUp:
        if (isSettingKey(item)) this.changeSetting(item, action === Action.SettingDown ? -1 : 1);
        break;
      case Action.Reset:
        if (this.ui.confirmReset()) {
          this.save = defaultSave();
          this.game = null;
          this.rest = null;
          this.applySettings();
          this.persist();
          this.ui.setTheme(1);
          this.showTitle();
        }
        break;
    }
  }

  private openSettings(page: SettingsPage): void {
    this.mode = Mode.Settings;
    this.settingsPage = page;
    this.ui.showSettings(page, this.save.settings);
  }

  /** A tap in the settings: saved and applied at once, and only its row redraws. */
  private changeSetting(key: SettingKey, step: Step): void {
    const s = this.save.settings;
    if (!changeSetting(s, key, step)) return;
    this.applySetting(key);
    if (key === 'haptics' && s.haptics) haptic(Haptic.Confirm);
    this.persist();
    this.ui.updateSetting(key, s);
  }

  /** Sound menu: ‹ › step to the neighbouring variant and play it, the name replays it. The pick plays in the game at once. */
  private pickSound(action: Action, id: Sfx): void {
    const sounds = this.save.settings.sounds;
    const variants = VARIANTS[id];
    const step = action === Action.SoundNext ? 1 : action === Action.SoundPrev ? -1 : 0;
    if (step !== 0) {
      const k = variants.indexOf(chosen(sounds, id));
      sounds[id] = variants[(k + step + variants.length) % variants.length];
      this.audio.choose(sounds);
      this.persist();
      this.ui.updateSound(id, sounds);
    }
    void this.audio.preview(id, chosen(sounds, id));
  }

  /** Effects menu: a tap switches the effect on or off, and the board plays it that way at once. */
  private toggleEffect(fx: Fx): void {
    const effects = this.save.settings.effects;
    if (effects[fx] === false) delete effects[fx];
    else effects[fx] = false;
    this.applyEffects();
    this.persist();
    this.ui.updateEffect(fx, effects);
  }

  private async onBack(): Promise<void> {
    switch (this.mode) {
      case Mode.Play:
        this.pause();
        break;
      case Mode.Pause:
        this.resume();
        break;
      case Mode.Settings:
      case Mode.Sounds:
      case Mode.Effects:
      case Mode.Leaderboard:
        // The explanation over the table closes first.
        if (!this.ui.closeLeaderboardInfo()) await this.onAction(Action.Back);
        break;
      case Mode.Help:
      case Mode.Achievements:
        await this.onAction(Action.Back);
        break;
      case Mode.Won:
      case Mode.Lost:
        await this.onAction(Action.Menu);
        break;
      case Mode.Update:
        this.closeUpdate();
        break;
      case Mode.Congrats:
        this.closeCongrats();
        break;
      case Mode.Title:
        exitApp();
        break;
    }
  }

  // ---------- presentation ----------

  private feedback(ev: GameEvent): void {
    // The finale plays itself: the moves left turn into lines and go off without the player, so it counts for nothing.
    if (this.mode !== Mode.Finale) this.showProgress(observe(this.save.progress, ev));
    // Only a swap of the player's carries a combo: the finale and the last chance make none.
    if (ev.type === 'clear' && ev.combo && ev.comboKind) this.earnNova(ev.combo, comboGain(ev.comboKind));
    switch (ev.type) {
      case 'swap':
        this.audio.play(ev.valid ? Sfx.Swap : Sfx.SwapFail);
        if (!ev.valid) haptic(Haptic.Light);
        break;
      case 'clear': {
        playClear(this.audio, ev);
        const kinds = new Set(ev.blasts.map((b) => b.kind));
        // A booster is felt as it strikes, after its fall.
        if (kinds.has(BlastKind.Supernova)) setTimeout(() => haptic(Haptic.Heavy), Timing.novaCollapse);
        else if (kinds.has(BlastKind.Meteor)) setTimeout(() => haptic(Haptic.Heavy), Timing.meteorFall);
        else if (kinds.has(BlastKind.Star)) setTimeout(() => haptic(Haptic.Medium), Timing.starFall);
        else if (kinds.has(BlastKind.Bomb) || kinds.has(BlastKind.Prism)) haptic(Haptic.Heavy);
        else if (kinds.size > 0 || ev.sunk.length > 0) haptic(Haptic.Medium);
        else haptic(Haptic.Light);
        if (ev.cascade >= 2) this.ui.praise(ev.cascade - 2);
        break;
      }
      case 'transform':
        this.audio.play(Sfx.Transform);
        break;
      case 'shuffle':
        this.audio.play(Sfx.Shuffle);
        this.ui.flashText(S.shuffle);
        break;
      case 'light':
        this.audio.play(Sfx.Light);
        break;
      case 'lastChance':
        this.audio.play(Sfx.LastChance);
        haptic(Haptic.Heavy);
        this.ui.flashText(S.lastChance);
        break;
      case 'fall':
        break;
    }
  }

  /**
   * What a board event or a strike added to the progress (plans/22). Every track on its last stretch, or crossing a
   * tier, shows in its own toast with its pieces flying in, a tier reached ticks there. Nothing more in play: tiers rare
   * enough for a screen wait for the level's end. A thing seen for the first time shows its name in a toast of its own.
   */
  private showProgress(out: Outcome): void {
    const progress = this.save.progress;
    out.reached.forEach((r) => this.reportTier(r));
    const crossed = new Set(out.reached.map((r) => r.track));
    for (const g of out.gains) {
      if (!TRACKS[g.track].inPlay || !(crossed.has(g.track) || inStretch(progress, g.track))) continue;
      const points = this.view.cellPoints(g.sources.map((src) => src.pos));
      const sources = points.map((p, k) => ({ ...p, color: g.sources[k].color }));
      const after = statusOf(progress, g.track);
      const before = statusOf(progress, g.track, after.value - g.amount);
      this.toasts.feed(g.track, before, after, stretchOf(progress, before), crossed.has(g.track), sources);
    }
    for (const p of out.found) this.toasts.note(p);
  }

  /**
   * Opens on the table seen last time, sends what waits, and asks for the new one, its gains counted since then;
   * not awaited, so Back works meanwhile.
   */
  private openLeaderboard(): void {
    const { seen, nick } = this.save.board;
    this.tableSince = seen?.at;
    this.ui.showLeaderboard();
    this.ui.updateLeaderboard(headHtml(this.save.board, seen, S.leaderboard.loading), seen?.rows ?? [], nick, false);
    void this.board.send();
    void this.loadTable();
  }

  /** The table of the last 30 days; the screen moves to it if it is still the one that asked, and the save keeps it. */
  private async loadTable(): Promise<void> {
    const asked = ++this.tableAsked;
    const table = await fetchTable(this.tableSince).catch(() => null);
    if (this.mode !== Mode.Leaderboard || asked !== this.tableAsked) return;
    const board = this.save.board;
    if (!table) {
      this.ui.updateLeaderboard(headHtml(board, board.seen, S.leaderboard.offline), null, board.nick, true);
      return;
    }
    board.seen = table;
    this.persist();
    this.ui.updateLeaderboard(headHtml(board, table, ''), table.rows, board.nick, true);
  }

  /** The server confirmed attempts: the save forgets them, and an open leaderboard shows the new points. */
  private onBoardSent(): void {
    this.persist();
    if (this.mode === Mode.Leaderboard) void this.loadTable();
  }

  /**
   * A win card that had more than one track almost there to name, or ran past the screen: how often several are due
   * at once and whether up to three plates fit (plans/22). `near`: the tracks due, shown or not; `spare`: px left.
   */
  private reportWinCard(near: number, tiers: number): void {
    const spare = Math.round(this.ui.cardSpare());
    if (near > 1 || spare < 0) track('wincard', { near, tiers, spare, viewport: [innerWidth, innerHeight], level: this.save.level });
  }

  /** Every tier reached goes to telemetry: when they come is what the ladders are tuned by. */
  private reportTier(r: Reached): void {
    const { counts } = this.save.progress;
    track('progress', { track: r.track, tier: r.tier, value: r.value, rank: r.rank, level: this.save.level, days: counts.days, levels: counts.levels });
  }

  // ---------- misc ----------

  private applySettings(): void {
    for (const key of SETTING_KEYS) this.applySetting(key);
    this.audio.choose(this.save.settings.sounds);
    this.applyEffects();
  }

  /** Puts one setting to work where it lives. */
  private applySetting(key: SettingKey): void {
    const s = this.save.settings;
    switch (key) {
      case 'sound':
        this.audio.enabled = s.sound;
        break;
      case 'haptics':
        setHapticsEnabled(s.haptics);
        break;
      case 'fullscreen':
        setFullscreen(s.fullscreen);
        break;
      case 'cellSize':
        // Opened from the pause, the board behind the card shows its new size at once; the next level is cut for it.
        this.view.setCellSize(s.cellSize);
        perfContext({ cellSize: s.cellSize });
        break;
      case 'chainSpeedup':
        // A chain playing now picks the new pace up at its next step.
        this.chainPace = s.chainSpeedup ? ChainPaces.ramp : ChainPaces.steady;
        break;
      case 'difficulty':
        // Takes effect from the next attempt: the one in progress keeps its moves.
        break;
      default:
        key satisfies never;
    }
  }

  /** The board, the HUD and the bar follow the effects menu. */
  private applyEffects(): void {
    const effects = this.save.settings.effects;
    this.view.fx.set(effects);
    this.ui.setEffects(effects);
    this.boosters.setGlow(effects[Fx.BoosterGlow] !== false);
  }

  /** Viewport changes (system bars sliding in, rotation) glide instead of jumping. */
  private resize(stage: HTMLElement): void {
    const { width, height } = stage.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const { offsetLeft, offsetTop } = stage;
    this.view.resize(width, height, this.stageAt.x - offsetLeft, this.stageAt.y - offsetTop);
    this.stageAt = { x: offsetLeft, y: offsetTop };
    this.scene.resize(width, height);
    this.ui.relayout();
    this.boosters.relayout();
  }

  private persist(): void {
    persist(this.save);
  }

  private showDebug(): void {
    const current = this.save.current;
    const d = current?.attempt?.game.level;
    if (!this.debugEl || !current || !d) return;
    const { player, settings } = this.save;
    const built = current.draft.request.style;
    const now = twinOf(player.model);
    this.debugEl.textContent = [
      `L${d.number} ${d.kind}${d.intro ? ` +${d.intro}` : ''} v${current.draft.variant}`,
      `p=${d.targetWinRate.toFixed(2)} ${settings.difficulty} colors=${d.colors} moves=${d.moves}`,
      `fails=${current.fails} pace=${paceFactor(player.pace)} (built ${current.draft.request.pace}) 3★q=${player.threeStars.toFixed(2)}`,
      `built strength=${built.strength} craft=${built.craft}`,
      `now strength=${now.strength} craft=${now.craft} (${player.model.moves} moves)`,
      `taste ${now.weights.map((w) => w.toFixed(1)).join(' ')}`,
      `stars=${d.stars.join('/')}`,
    ].join('\n');
  }
}

function createDebugEl(): HTMLElement {
  const el = document.createElement('pre');
  el.style.cssText =
    'position:fixed;left:4px;bottom:4px;margin:0;padding:4px 6px;font:11px monospace;color:#0f0;background:rgba(0,0,0,.6);pointer-events:none;z-index:9';
  document.body.appendChild(el);
  return el;
}
