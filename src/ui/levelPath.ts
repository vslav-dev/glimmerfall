import { tension } from '@/gen/plan';

/** Levels shown on each side of the current one. */
const SIDE = 3;
const WIDTH = 300;
/** the arc's ends sit this much lower than its middle: a gentle bow */
const SAG = 8;
const TOP = 14;
const MARGIN = 18;
const STEP = (WIDTH - 2 * MARGIN) / (2 * SIDE);
const LABEL_GAP = 18;
const HEIGHT = TOP + SAG + LABEL_GAP + 6;

/** Hue of a level's difficulty for its stage: 120 green for the easiest, through yellow, to 0 red for the hardest. */
export function levelHue(level: number): number {
  return Math.round(120 * (1 - tension(level)));
}

/**
 * The level path: a dashed gentle arc of dots, `level` in the middle, its neighbors on each side, a number under each.
 * `level` is the one the player goes to next. Passed levels are gray; it and the coming ones take their difficulty's
 * color, it larger, in a breathing ring. The ring is a layer of its own over the arc's middle, so only its opacity and
 * transform animate, on the compositor.
 */
export function levelPathHtml(level: number): string {
  const dots: string[] = [];
  const line: string[] = [];
  for (let k = -SIDE; k <= SIDE; k++) {
    const n = level + k;
    if (n < 1) continue;
    const u = k / SIDE;
    const x = WIDTH / 2 + k * STEP;
    const y = TOP + SAG * u * u;
    line.push(`${x},${y}`);
    const cls = k < 0 ? 'past' : k === 0 ? 'now' : '';
    const hue = k < 0 ? '' : ` style="--hue:${levelHue(n)}"`;
    dots.push(
      `<g class="${cls}"${hue}><circle class="dot" cx="${x}" cy="${y}" r="${k === 0 ? 7 : 5}"/>` +
        `<text x="${x}" y="${y + LABEL_GAP}">${n}</text></g>`,
    );
  }
  return (
    `<div class="level-path" style="--hue:${levelHue(level)}" aria-hidden="true">` +
    `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}"><polyline points="${line.join(' ')}"/>${dots.join('')}</svg>` +
    `<i class="pulse" style="top:${((TOP / HEIGHT) * 100).toFixed(1)}%"></i></div>`
  );
}
