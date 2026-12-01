import type { AudioBus } from '@/audio/audio';
import { Sfx } from '@/audio/synth';
import { BlastKind, type GameEvent } from '@/core/types';
import type { Layer } from '@/view/fx/stage';

type ClearEvent = Extract<GameEvent, { type: 'clear' }>;

const LAYER_SFX: Record<Layer, Sfx> = { ice: Sfx.Ice, crate: Sfx.Crate, chain: Sfx.Chain };

/**
 * How sounds climb, semitones. A layer's hit sounds layerStep higher per cell from where its strike began, layerCap at
 * most: a wave rises as it runs, at layerGain of its volume. A match sounds matchStep higher per cascade step, matchCap at most.
 * The game only reads it; the blast lab (tools/lab) turns it live.
 */
export const Pitch = {
  layerStep: 2,
  layerCap: 24,
  layerGain: 1,
  matchStep: 2,
  matchCap: 16,
};

const rate = (semitones: number): number => 2 ** (semitones / 12);

/** A blocker layer visibly took a hit `far` cells from where its strike began. */
export function playLayerHit(audio: AudioBus, layer: Layer, far: number): void {
  audio.play(LAYER_SFX[layer], rate(Math.min(far * Pitch.layerStep, Pitch.layerCap)), Pitch.layerGain);
}

/** A clear step's sounds: its match, higher down a cascade, and each kind of blast in it once. */
export function playClear(audio: AudioBus, ev: ClearEvent): void {
  if (ev.removed.length > 0) audio.play(Sfx.Match, rate(Math.min(ev.cascade * Pitch.matchStep, Pitch.matchCap)));
  if (ev.created.length > 0) audio.play(Sfx.Create);
  // A pearl leaving the board rings like a star mark, a little lower.
  if (ev.sunk.length > 0) audio.play(Sfx.Star, 0.8);
  const kinds = new Set(ev.blasts.map((b) => b.kind));
  if (kinds.has(BlastKind.Row) || kinds.has(BlastKind.Col)) audio.play(Sfx.Line);
  if (kinds.has(BlastKind.Star)) audio.play(Sfx.FallingStar);
  if (kinds.has(BlastKind.Meteor)) audio.play(Sfx.Meteor);
  if (kinds.has(BlastKind.Supernova)) audio.play(Sfx.Supernova);
  if (kinds.has(BlastKind.Bomb)) audio.play(Sfx.Bomb);
  if (kinds.has(BlastKind.Prism)) audio.play(Sfx.Prism);
}
