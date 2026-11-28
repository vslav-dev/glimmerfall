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

/** Hue of a level's difficulty for its stage: 120 green for the easiest, through yellow, to 0 red for the hardest. */
export function levelHue(level: number): number {
  return Math.round(120 * (1 - tension(level)));
}

/**
 * The level path: a dashed gentle arc of dots, `level` in the middle, its neighbors on each side, a number under each.
 * Passed levels are gray; the current and coming ones take their difficulty's color, the current one larger.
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
      `<g class="${cls}"${hue}>${k === 0 ? `<circle class="ring" cx="${x}" cy="${y}" r="10"/>` : ''}` +
        `<circle class="dot" cx="${x}" cy="${y}" r="${k === 0 ? 7 : 5}"/>` +
        `<text x="${x}" y="${y + LABEL_GAP}">${n}</text></g>`,
    );
  }
  return `<svg class="level-path" viewBox="0 0 ${WIDTH} ${TOP + SAG + LABEL_GAP + 6}" aria-hidden="true"><polyline points="${line.join(' ')}"/>${dots.join('')}</svg>`;
}
