import { describe, expect, it } from 'vitest';
import { DEFAULTS, DEFAULTS_ID, keptPicks } from '@/audio/sounds';
import { Sfx } from '@/audio/synth';

describe('sound picks', () => {
  it('keeps a pick while its sound keeps its default, a new sound included', () => {
    const { [Sfx.Supernova]: _new, ...before } = DEFAULTS;
    const choice = { [Sfx.Bomb]: 'synth', [Sfx.Line]: 'off' };
    expect(keptPicks(choice, JSON.stringify(before))).toEqual(choice);
    expect(keptPicks(choice, DEFAULTS_ID)).toEqual(choice);
  });

  it('drops a pick whose default changed, and every pick of a save that did not keep its defaults', () => {
    const choice = { [Sfx.Bomb]: 'synth', [Sfx.Line]: 'off' };
    expect(keptPicks(choice, JSON.stringify({ ...DEFAULTS, [Sfx.Bomb]: 'other' }))).toEqual({ [Sfx.Line]: 'off' });
    expect(keptPicks(choice, undefined)).toEqual({});
    expect(keptPicks(choice, 'v1')).toEqual({});
  });
});
