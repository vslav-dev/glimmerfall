import { describe, expect, it } from 'vitest';
import {
  BoardSize,
  canStep,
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

  it('walks the board size in steps and stops at its ends', () => {
    const s = defaultSettings();
    expect(s.boardSize).toBe(BoardSize.Max);
    expect(canStep(s, 'boardSize', 1)).toBe(false);
    expect(changeSetting(s, 'boardSize', 1)).toBe(false);
    expect(s.boardSize).toBe(BoardSize.Max);
    while (changeSetting(s, 'boardSize', -1));
    expect(s.boardSize).toBe(BoardSize.Min);
    expect(canStep(s, 'boardSize', -1)).toBe(false);
    changeSetting(s, 'boardSize', 1);
    expect(s.boardSize).toBe(BoardSize.Min + BoardSize.Step);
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
    const s = { ...defaultSettings(), boardSize: 74 };
    changeSetting(s, 'boardSize', 1);
    expect(s.boardSize).toBe(80);
  });

  it('knows every setting key and nothing else', () => {
    expect(SETTING_KEYS).toEqual(['sound', 'haptics', 'fullscreen', 'chainSpeedup', 'boardSize', 'difficulty']);
    expect(SETTING_KEYS.filter(isSwitch)).toEqual(['sound', 'haptics', 'fullscreen', 'chainSpeedup']);
    expect(isSettingKey('sound')).toBe(true);
    expect(isSettingKey('effects')).toBe(false);
    expect(isSettingKey(undefined)).toBe(false);
  });
});
