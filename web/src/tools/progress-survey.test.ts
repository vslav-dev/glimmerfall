/**
 * Progress survey (plans/22): what an attempt adds to each in-play progress track, played by the twin across the
 * curve, so the ladders' scales give a first tier within a level or two where a track allows it. The finale is played
 * but counts for nothing, as in the game. Runs only with GF_PROGRESS=<file to write>; GF_PART=k/n takes every n-th
 * level from the k-th, so n processes split the work across the cores.
 */
import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { pickMove } from '@/bot/bot';
import { goalsOf, moveOptions } from '@/bot/features';
import { posOf } from '@/core/board';
import { advance, createGame, makeMove, startFinale } from '@/core/game';
import { draftLevel, finalizeLevel } from '@/gen/generator';
import { PHONE_ROWS } from '@/gen/shapes';
import { planLevel } from '@/gen/plan';
import { Difficulty, targetWinRate } from '@/player/difficulty';
import { newModel, type TwinStyle, twinOf } from '@/player/model';
import { newProgress, observe, TRACK_IDS, TRACKS } from '@/progress/progress';

const STYLES: Record<string, TwinStyle> = {
  average: { ...twinOf(newModel()), strength: 0.3 },
  strong: { ...twinOf(newModel()), strength: 1 },
};
const LEVELS = Array.from({ length: 60 }, (_, k) => 6 + k * 6 + (k % 6));
const RUNS = 6;

/** One attempt's gains per track: the board's events observed as the game does, the finale left out. */
function attempt(level: ReturnType<typeof finalizeLevel>, seed: number, style: TwinStyle): { gains: Record<string, number>; won: boolean } {
  const game = createGame(level, seed);
  const progress = newProgress();
  const rng = { rng: seed ^ 0x5bd1e995 };
  let last = -1;
  while (game.status === 'playing') {
    const options = moveOptions(game.board, goalsOf(game), last);
    if (options.moves.length === 0) break;
    const [i, j] = options.moves[pickMove(options, style, rng)];
    makeMove(game, posOf(game.board, i), posOf(game.board, j));
    for (let events = advance(game); events; events = advance(game)) for (const ev of events) observe(progress, ev);
    last = j;
  }
  const won = game.status === 'won';
  if (won) {
    startFinale(game);
    while (advance(game)) continue;
  }
  return { gains: { ...progress.attempt }, won };
}

describe.runIf(process.env.GF_PROGRESS)('progress survey', () => {
  it('reports what an attempt adds to each in-play track', () => {
    const [k, n] = (process.env.GF_PART ?? '0/1').split('/').map(Number);
    const rows: { n: number; style: string; won: boolean; gains: Record<string, number> }[] = [];
    LEVELS.filter((_, idx) => idx % n === k).forEach((num) => {
      const draft = draftLevel({ seed: 777 + num * 1009, number: num, style: STYLES.average, pace: 1, rows: PHONE_ROWS });
      const level = finalizeLevel(draft, targetWinRate(planLevel(num).baseWinRate, Difficulty.Normal, 0));
      for (const [name, style] of Object.entries(STYLES)) {
        for (let r = 0; r < RUNS; r++) rows.push({ n: num, style: name, ...attempt(level, 9000 + num * 131 + r, style) });
      }
    });
    writeFileSync(process.env.GF_PROGRESS!, JSON.stringify({ tracks: TRACK_IDS.filter((t) => TRACKS[t].inPlay), rows }));
  }, 600_000);
});
