import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRACK_IDS } from '@/progress/progress';

/**
 * The leaderboard server scores each attempt's gains by its weights file (plans/23) and refuses a track it does not
 * know: a track added here without its weight would make every attempt of the new build bounce off the server.
 */
describe('leaderboard weights', () => {
  const file = JSON.parse(readFileSync(new URL('../../../server/internal/leaderboard/weights.json', import.meta.url), 'utf8')) as {
    tracks: Record<string, unknown>;
    excluded: string[];
  };

  it('weigh or exclude every progress track', () => {
    const known = new Set([...Object.keys(file.tracks), ...file.excluded]);
    expect(TRACK_IDS.filter((t) => !known.has(t))).toEqual([]);
  });

  it('know no track the game does not count', () => {
    const tracks: readonly string[] = TRACK_IDS;
    expect([...Object.keys(file.tracks), ...file.excluded].filter((t) => !tracks.includes(t))).toEqual([]);
  });
});
