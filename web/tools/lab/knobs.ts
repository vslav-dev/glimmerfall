import type { AudioBus } from '@/audio/audio';
import { Pitch } from '@/audio/cues';
import { Timing } from '@/view/fx/timeline';

/** One live value the lab turns: where it lives, its range, and what it does in plain words. */
export interface Knob {
  id: string;
  group: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get(): number;
  set(v: number): void;
}

type Range = [label: string, min: number, max: number, step: number];

/** A knob over a field of a plain object of numbers. */
function field<T extends Record<string, number>>(group: string, obj: T, key: keyof T & string, [label, min, max, step]: Range): Knob {
  return { id: key, group, label, min, max, step, get: () => obj[key], set: (v) => ((obj as Record<string, number>)[key] = v) };
}

/** Everything that sets how a wave sounds and moves, what matters most first. */
export function knobsOf(audio: AudioBus): Knob[] {
  const sound = 'Звук';
  const wave = 'Волна';
  const chain = 'Цепочка и падение';
  return [
    field(sound, Pitch, 'layerStep', ['Высота слоя: полутонов на клетку', 0, 3, 0.1]),
    field(sound, Pitch, 'layerCap', ['Высота слоя: потолок, полутонов', 0, 36, 1]),
    field(sound, Pitch, 'layerGain', ['Громкость удара по слою', 0, 2, 0.05]),
    {
      id: 'maxVoices',
      group: sound,
      label: 'Звуков одновременно, не больше',
      min: 1,
      max: 48,
      step: 1,
      get: () => audio.maxVoices,
      set: (v) => (audio.maxVoices = v),
    },
    field(sound, Pitch, 'matchStep', ['Высота сбора: полутонов на шаг каскада', 0, 4, 0.5]),
    field(sound, Pitch, 'matchCap', ['Высота сбора: потолок, полутонов', 0, 36, 1]),
    field(wave, Timing, 'line', ['Линия: мс на клетку (в среднем)', 2, 80, 1]),
    field(wave, Timing, 'lineAccel', ['Линия: разгон (0 — ровно)', 0, 0.95, 0.05]),
    field(wave, Timing, 'bomb', ['Бомба: мс на клетку (в среднем)', 5, 150, 1]),
    field(wave, Timing, 'bombAccel', ['Бомба: разгон (0 — ровно)', 0, 0.95, 0.05]),
    field(wave, Timing, 'fuse', ['Задетый бонус взрывается через, мс', 0, 300, 5]),
    field(wave, Timing, 'layerLag', ['Слой рядом с ударом трескается через, мс', 0, 200, 5]),
    field(sound, Timing, 'soundGap', ['Звуки слоёв: не чаще чем раз в, мс', 0, 60, 1]),
    field(sound, Timing, 'soundSpan', ['Звуки слоёв: трель не длиннее, мс', 0, 800, 10]),
    field(sound, Timing, 'soundJoin', ['Звуки слоёв: удары ближе — одна трель, мс', 0, 200, 5]),
    field(wave, Timing, 'comboCharge', ['Комбо: заряд перед взрывом, мс', 0, 500, 10]),
    field(wave, Timing, 'orderStep', ['Пауза между независимыми взрывами, мс', 0, 300, 5]),
    field(chain, Timing, 'chainRamp', ['Каждый шаг цепочки быстрее в, ×', 1, 1.5, 0.01]),
    field(chain, Timing, 'chainMax', ['Разгон цепочки: предел, ×', 1, 6, 0.1]),
    field(chain, Timing, 'fallBase', ['Падение: база, мс', 0, 300, 5]),
    field(chain, Timing, 'fallPerCell', ['Падение: мс на √клетку', 10, 250, 5]),
    field(chain, Timing, 'fallStart', ['Падение: стартовая скорость, доля', 0, 1, 0.05]),
    field(chain, Timing, 'fallOverlap', ['Падение начинается раньше конца, мс', 0, 200, 5]),
  ];
}
