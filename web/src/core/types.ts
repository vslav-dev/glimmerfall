export const Special = {
  None: 0,
  LineH: 1,
  LineV: 2,
  Bomb: 3,
  Prism: 4,
} as const;
export type Special = (typeof Special)[keyof typeof Special];

/** Prism pieces have no color: they match nothing and take the color of what they are swapped with. */
export const NO_COLOR = -1;
export const MAX_COLORS = 6;

export interface Piece {
  id: number;
  color: number;
  special: Special;
  /** a pearl: no color, matches nothing, nothing breaks it; it leaves through the bottom of its column */
  pearl?: boolean;
}

export interface Cell {
  /** false = hole in the board shape */
  exists: boolean;
  piece: Piece | null;
  /** ice layers under the piece */
  ice: number;
  /** crate durability; a cell with a crate holds no piece */
  crate: number;
  /** chain layers; a chained piece cannot move */
  chain: number;
}

export interface Pos {
  r: number;
  c: number;
}

/** Plain, JSON-serializable board. Owns its RNG state and id counter so a saved board resumes exactly. */
export interface Board {
  rows: number;
  cols: number;
  colors: number;
  cells: Cell[];
  nextId: number;
  rng: number;
  /** pearls still to drop in (absent in saves made before pearls existed) */
  pearls?: number;
}

export const ObjectiveKind = {
  Score: 'score',
  Collect: 'collect',
  Ice: 'ice',
  Crate: 'crate',
  /** bring pearls down to the bottom */
  Pearl: 'pearl',
} as const;
export type ObjectiveKind = (typeof ObjectiveKind)[keyof typeof ObjectiveKind];

export interface Objective {
  kind: ObjectiveKind;
  target: number;
  /** only for Collect */
  color: number;
}

export const LevelKind = {
  Normal: 'normal',
  Hard: 'hard',
  Relief: 'relief',
  Intro: 'intro',
} as const;
export type LevelKind = (typeof LevelKind)[keyof typeof LevelKind];

export const Mechanic = {
  Ice: 'ice',
  Crate: 'crate',
  Chain: 'chain',
  DoubleGoal: 'double-goal',
  Pearl: 'pearl',
} as const;
export type Mechanic = (typeof Mechanic)[keyof typeof Mechanic];

export interface LevelDef {
  number: number;
  rows: number;
  cols: number;
  /** per cell, row-major: 1 = cell exists */
  mask: number[];
  ice: number[];
  crate: number[];
  chain: number[];
  colors: number;
  moves: number;
  objectives: Objective[];
  /** score thresholds for 1, 2, 3 stars */
  stars: [number, number, number];
  kind: LevelKind;
  intro: Mechanic | null;
  /** the twin bot's win rate at these moves: what the level was calibrated for, and the prediction the player is measured against */
  targetWinRate: number;
}

export const BlastKind = {
  Row: 'row',
  Col: 'col',
  Bomb: 'bomb',
  Prism: 'prism',
  /** a falling star the player aimed: the cell and the four around it, every layer at once */
  Star: 'star',
  /** a meteor the player aimed: every layer in its crater breaks at once */
  Meteor: 'meteor',
  /** a supernova the player set off: every layer of the whole board breaks at once, in a wave from where it was aimed */
  Supernova: 'supernova',
} as const;
export type BlastKind = (typeof BlastKind)[keyof typeof BlastKind];

/** A player's combo by the two kinds swapped, in alphabetical order; a prism with a plain piece wipes its color. */
export const ComboKind = {
  LineLine: 'line+line',
  BombLine: 'bomb+line',
  BombBomb: 'bomb+bomb',
  PrismPlain: 'plain+prism',
  PrismLine: 'line+prism',
  PrismBomb: 'bomb+prism',
  PrismPrism: 'prism+prism',
} as const;
export type ComboKind = (typeof ComboKind)[keyof typeof ComboKind];

export interface Blast {
  kind: BlastKind;
  origin: Pos;
  cells: Pos[];
  /** playback order inside a clear step */
  order: number;
  /** prism: color it wipes */
  color: number;
}

export interface RemovedPiece {
  id: number;
  pos: Pos;
  color: number;
  order: number;
  /** id of the special piece this one merged into, or -1 */
  mergeInto: number;
}

/** A pearl that reached the bottom of its column and leaves the board. */
export interface SunkPearl {
  id: number;
  pos: Pos;
}

export interface CreatedPiece {
  pos: Pos;
  piece: Piece;
}

/** A special that went off this step: its own blast, or its part in a combo. */
export interface FiredSpecial {
  pos: Pos;
  special: Special;
  color: number;
}

/** A special that was hit and now waits its turn to go off. */
export interface LitPiece {
  id: number;
  pos: Pos;
  order: number;
}

/** Layers of ice, crate and chain: what a cell has, or what a step broke in it. */
export interface Layers {
  ice: number;
  crate: number;
  chain: number;
}

/** A cell's layers after a step hit them, and how many of each the step broke. */
export interface LayerChange extends Layers {
  pos: Pos;
  order: number;
  broken: Layers;
}

export interface ScorePopup {
  /** fractional board coordinates of the popup center */
  r: number;
  c: number;
  value: number;
  order: number;
}

export interface FallMove {
  piece: Piece;
  /** first point is the start; spawned pieces start above the board (negative or virtual rows) */
  path: Pos[];
  spawned: boolean;
}

export type GameEvent =
  | { type: 'swap'; a: Pos; b: Pos; valid: boolean }
  | {
      type: 'clear';
      cascade: number;
      removed: RemovedPiece[];
      created: CreatedPiece[];
      blasts: Blast[];
      layers: LayerChange[];
      popups: ScorePopup[];
      /** specials this step lit: they stay on the board and go off one per step from the next one on */
      lit: LitPiece[];
      /** specials that went off this step, each once: lit ones on their turn, the two of a combo */
      fired: FiredSpecial[];
      /** where the player's two swapped specials met and went off together, or null */
      combo: Pos | null;
      /** what went off there: the two kinds of the swapped pieces; null with no combo */
      comboKind: ComboKind | null;
      /** pearls that left through the bottom: they go first, before anything else in the step */
      sunk: SunkPearl[];
    }
  /** pieces turn into specials: the finale's remaining moves, or a prism spreading its partner (`from`: the prism) */
  | { type: 'transform'; pieces: CreatedPiece[]; from: Pos | null }
  | { type: 'fall'; moves: FallMove[] }
  | { type: 'shuffle'; pieces: CreatedPiece[] }
  /** finale and last chance: every special left on the calm board is lit */
  | { type: 'light'; pieces: LitPiece[] }
  /** out of moves with goals left: the specials still on the board are about to fire once */
  | { type: 'lastChance' };

export type SwapEvent = Extract<GameEvent, { type: 'swap' }>;

export type GameStatus = 'playing' | 'won' | 'lost';

/** A valid swap already made on the board, waiting for the next step to clear it. Cell indices. */
export interface PendingSwap {
  /** the cell the player touched first; a combo centers here */
  from: number;
  /** where the moved piece now is; a special created by the swap's match appears here */
  to: number;
}

/** Rare strikes the player saves up across levels and aims at a cell. */
export const Booster = {
  Star: 'star',
  Meteor: 'meteor',
  Supernova: 'supernova',
} as const;
export type Booster = (typeof Booster)[keyof typeof Booster];

/** The boosters aimed at a cell; the supernova takes the whole board and goes off at a tap. */
export type AimedBooster = Exclude<Booster, typeof Booster.Supernova>;

/** A booster aimed at a cell (index), waiting for the next step like a swap. */
export interface Strike {
  booster: Booster;
  at: number;
}

/** What the player did that the next step plays: a swap or a strike. */
export type PendingMove = PendingSwap | Strike;

export function isStrike(move: PendingMove): move is Strike {
  return 'booster' in move;
}

/** Everything that changes during a level. JSON-serializable for save/resume. */
export interface GameState {
  level: LevelDef;
  board: Board;
  movesLeft: number;
  movesMade: number;
  score: number;
  /** progress per objective, same order as level.objectives */
  progress: number[];
  extraMovesUsed: boolean;
  status: GameStatus;
  pending: PendingMove | null;
  /** boosters the player used in this attempt: a win with them is an easier win */
  strikes: number;
  /** cascade depth of the next step: drives the score multiplier and praise */
  cascade: number;
  /** finale lighting rounds left; 0 outside the finale and the last chance */
  finale: number;
  /**
   * Ids of lit specials, in firing order: a hit special does not go off at once but one per step,
   * with the board refilling in between (absent in saves made before it existed).
   */
  fuse?: number[];
  /** the one last-chance detonation is spent (absent in saves made before it existed) */
  lastChance?: boolean;
}
