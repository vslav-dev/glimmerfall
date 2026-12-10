import { DEFAULTS_ID, type SoundChoice } from '@/audio/sounds';
import { DIFFICULTIES, Difficulty } from '@/player/difficulty';
import type { FxChoice } from '@/view/fx/switches';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  /** hide the phone's status and navigation bars */
  fullscreen: boolean;
  /** each step of a chain of bonuses plays faster than the one before; off, they all play at normal speed */
  chainSpeedup: boolean;
  /**
   * piece size, CSS px (plans/25): the largest cell drawn, and the cell a board's rows are counted for.
   * A phone's CSS px is about 1/160″, so it is close to a size in millimeters.
   */
  cellSize: number;
  difficulty: Difficulty;
  /** debug sound menu: the variant picked for each sound */
  sounds: SoundChoice;
  /** the sound defaults those picks were made over */
  soundDefaults: string;
  /** debug effects menu: effects switched off */
  effects: FxChoice;
}

/**
 * Piece size steps, CSS px. A phone 360 px wide gives a seven-column board about 49 px, so the default changes
 * nothing there; a tablet's cell stops at it instead of filling the screen with huge pieces.
 */
export const CellSize = { Min: 40, Max: 84, Step: 4, Default: 60 } as const;

export function defaultSettings(): Settings {
  return {
    sound: true,
    haptics: true,
    fullscreen: true,
    chainSpeedup: true,
    cellSize: CellSize.Default,
    difficulty: Difficulty.Normal,
    sounds: {},
    soundDefaults: DEFAULTS_ID,
    effects: {},
  };
}

/**
 * The settings the menu changes in one tap. Two shapes cover them all: a switch flips a boolean,
 * a stepper walks an ordered list of values. A new setting of either shape needs a line here and a row
 * in the menu's layout (ui/settingsMenu), nothing in the game flow.
 */
export type SwitchKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
export type StepperKey = 'cellSize' | 'difficulty';
export type SettingKey = SwitchKey | StepperKey;

/** Each stepper's values, in the order − and + walk them. */
const STEPS: { readonly [K in StepperKey]: readonly Settings[K][] } = {
  cellSize: range(CellSize.Min, CellSize.Max, CellSize.Step),
  difficulty: DIFFICULTIES,
};

/** A record, not a list: a boolean added to Settings fails to compile until it is listed here. */
const SWITCHES: { readonly [K in SwitchKey]: true } = { sound: true, haptics: true, fullscreen: true, chainSpeedup: true };

export const SETTING_KEYS: readonly SettingKey[] = [...Object.keys(SWITCHES), ...Object.keys(STEPS)] as SettingKey[];

export function isSwitch(key: SettingKey): key is SwitchKey {
  return Object.hasOwn(SWITCHES, key);
}

/** Narrows a key that came through the DOM: anything else is not a setting. */
export function isSettingKey(key: string | undefined): key is SettingKey {
  return (SETTING_KEYS as readonly (string | undefined)[]).includes(key);
}

export type Step = -1 | 1;

/** Whether the stepper's − (`-1`) or + (`1`) still leads somewhere. */
export function canStep(settings: Settings, key: StepperKey, step: Step): boolean {
  const values = STEPS[key];
  const k = indexOf(values, settings[key]);
  return step < 0 ? k > 0 : k < values.length - 1;
}

/** Flips a switch or moves a stepper one value. Returns whether anything changed: the ends of a stepper stay put. */
export function changeSetting(settings: Settings, key: SettingKey, step: Step = 1): boolean {
  if (isSwitch(key)) {
    settings[key] = !settings[key];
    return true;
  }
  if (!canStep(settings, key, step)) return false;
  const values: readonly Settings[typeof key][] = STEPS[key];
  // Both steppers' values share one slot here; the cast only spans the union the key already narrowed.
  (settings as Record<StepperKey, unknown>)[key] = values[indexOf(values, settings[key]) + step];
  return true;
}

/**
 * Where a value stands in its list. A value off the list (a piece size from before its steps changed)
 * counts as the nearest one, so the stepper moves on from there instead of jumping to an end.
 */
function indexOf<T>(values: readonly T[], value: T): number {
  const k = values.indexOf(value);
  if (k !== -1 || typeof value !== 'number') return Math.max(k, 0);
  let best = 0;
  values.forEach((v, i) => {
    if (Math.abs((v as number) - value) < Math.abs((values[best] as number) - value)) best = i;
  });
  return best;
}

function range(from: number, to: number, step: number): number[] {
  const out: number[] = [];
  for (let v = from; v <= to; v += step) out.push(v);
  return out;
}
