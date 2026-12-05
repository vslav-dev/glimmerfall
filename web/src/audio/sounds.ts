import { Sfx } from '@/audio/synth';

/** Recorded variants, built by tools/sfx.sh: sfx/<sound>/<NN-name>.m4a. Only URLs here; a file loads when picked. */
const FILES = import.meta.glob<string>('./sfx/*/*.m4a', { eager: true, query: '?url', import: 'default' });

/** The synthesized placeholder and silence are variants too: recordings compare against both. */
export const Variant = { Synth: 'synth', Off: 'off' } as const;

/** The variant picked for each sound; a sound missing here plays its default. */
export type SoundChoice = Partial<Record<Sfx, string>>;

/** Variants of each sound in menu order: recordings by number, then the synth, then silence. */
export const VARIANTS = Object.fromEntries(
  Object.values(Sfx).map((id) => [id, [...recordings(id), Variant.Synth, Variant.Off]]),
) as Record<Sfx, string[]>;

function recordings(id: Sfx): string[] {
  const dir = `./sfx/${id}/`;
  return Object.keys(FILES)
    .filter((path) => path.startsWith(dir))
    .map((path) => path.slice(dir.length, -'.m4a'.length))
    .sort();
}

export function fileUrl(id: Sfx, variant: string): string | undefined {
  return FILES[`./sfx/${id}/${variant}.m4a`];
}

/** Picked by ear on the phone (20.11.2026): what plays until the sound menu picks otherwise. */
export const DEFAULTS: Record<Sfx, string> = {
  [Sfx.Button]: '07-tap',
  [Sfx.Light]: '01-pluck',
  [Sfx.Swap]: Variant.Off,
  [Sfx.SwapFail]: Variant.Synth,
  [Sfx.Match]: '01-chips',
  [Sfx.Create]: Variant.Off,
  [Sfx.Transform]: '05-three-tone',
  [Sfx.LastChance]: '07-low-tone',
  [Sfx.Line]: '05-laser',
  [Sfx.Bomb]: '01-punch',
  [Sfx.Prism]: '04-glass-ring',
  [Sfx.FallingStar]: Variant.Synth,
  [Sfx.Meteor]: Variant.Synth,
  [Sfx.Supernova]: Variant.Synth,
  [Sfx.Charged]: Variant.Synth,
  [Sfx.Ice]: Variant.Synth,
  [Sfx.Crate]: '01-wood-light',
  [Sfx.Chain]: '04-metal-heavy',
  [Sfx.Shuffle]: '01-card-fan',
  [Sfx.Star]: '02-glass',
  [Sfx.Win]: '11-tadaa',
  // Silent for now (03.12.2026); was '11-trombone'.
  [Sfx.Lose]: Variant.Off,
};

/** The defaults as a save keeps them: a pick made over another default than today's starts over (see `keptPicks`). */
export const DEFAULTS_ID = JSON.stringify(DEFAULTS);

/**
 * The picks that still stand over today's defaults: a sound whose default changed since `madeOver` (the save's
 * DEFAULTS_ID) starts over from the new one; the others keep their pick. A new sound changes no one's pick.
 */
export function keptPicks(choice: SoundChoice, madeOver: string | undefined): SoundChoice {
  let old: Partial<Record<Sfx, string>> = {};
  try {
    old = madeOver ? (JSON.parse(madeOver) as Partial<Record<Sfx, string>>) : {};
  } catch {
    // Saves from before the defaults were kept as JSON: every pick starts over.
  }
  return Object.fromEntries(Object.entries(choice).filter(([id]) => old[id as Sfx] === DEFAULTS[id as Sfx]));
}

/** The variant a sound plays: the picked one, else the default; the first one when that is gone too. */
export function chosen(choice: SoundChoice, id: Sfx): string {
  return [choice[id], DEFAULTS[id]].find((v) => v !== undefined && VARIANTS[id].includes(v)) ?? VARIANTS[id][0];
}
