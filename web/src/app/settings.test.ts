import { describe, expect, it } from 'vitest';
import {
  canStep,
  CellSize,
  changeSetting,
  defaultSettings,
  isSettingKey,
  isSwitch,
  SETTING_KEYS,
} from '@/app/settings';
import { DIFFICULTIES, Difficulty } from '@/player/difficulty';

describe('settings', () => {
  it('flips a switch both ways', () => {
    const s = defaultSettings();
    expect(changeSetting(s, 'haptics')).toBe(true);
    expect(s.haptics).toBe(false);
    changeSetting(s, 'haptics');
    expect(s.haptics).toBe(true);
  });

  it('walks the piece size in steps and stops at its ends', () => {
    const s = defaultSettings();
    expect(s.cellSize).toBe(CellSize.Default);
    while (changeSetting(s, 'cellSize', 1));
    expect(s.cellSize).toBe(CellSize.Max);
    expect(canStep(s, 'cellSize', 1)).toBe(false);
    while (changeSetting(s, 'cellSize', -1));
    expect(s.cellSize).toBe(CellSize.Min);
    expect(canStep(s, 'cellSize', -1)).toBe(false);
    changeSetting(s, 'cellSize', 1);
    expect(s.cellSize).toBe(CellSize.Min + CellSize.Step);
  });

  it('walks the difficulties easiest first', () => {
    const s = defaultSettings();
    expect(s.difficulty).toBe(Difficulty.Normal);
    changeSetting(s, 'difficulty', 1);
    expect(s.difficulty).toBe(DIFFICULTIES.at(-1));
    expect(changeSetting(s, 'difficulty', 1)).toBe(false);
    changeSetting(s, 'difficulty', -1);
    changeSetting(s, 'difficulty', -1);
    expect(s.difficulty).toBe(DIFFICULTIES[0]);
  });

  it('steps on from the nearest value when a saved size is off the steps', () => {
    const s = { ...defaultSettings(), cellSize: 49 };
    changeSetting(s, 'cellSize', 1);
    expect(s.cellSize).toBe(52);
  });

  it('knows every setting key and nothing else', () => {
    expect(SETTING_KEYS).toEqual(['sound', 'haptics', 'fullscreen', 'chainSpeedup', 'cellSize', 'difficulty']);
    expect(SETTING_KEYS.filter(isSwitch)).toEqual(['sound', 'haptics', 'fullscreen', 'chainSpeedup']);
    expect(isSettingKey('sound')).toBe(true);
    expect(isSettingKey('effects')).toBe(false);
    expect(isSettingKey(undefined)).toBe(false);
  });
});
