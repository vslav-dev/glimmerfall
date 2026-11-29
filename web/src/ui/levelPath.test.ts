import { describe, expect, it } from 'vitest';
import { levelHue, levelPathHtml } from '@/ui/levelPath';

describe('levelHue', () => {
  it.each([
    { level: 1, hue: 120 },
    { level: 6, hue: 120 },
    { level: 5, hue: 0 },
    { level: 317, hue: 0 },
  ])('level $level is hue $hue', ({ level, hue }) => {
    expect(levelHue(level)).toBe(hue);
  });
});

describe('levelPathHtml', () => {
  it.each([
    { level: 1, dots: 4, past: 0 },
    { level: 2, dots: 5, past: 1 },
    { level: 17, dots: 7, past: 3 },
  ])('level $level shows $dots dots, $past passed', ({ level, dots, past }) => {
    const html = levelPathHtml(level);
    expect(html.match(/class="dot"/g)).toHaveLength(dots);
    expect(html.match(/class="past"/g) ?? []).toHaveLength(past);
    expect(html).toContain(`>${level}</text>`);
  });

  it('colors the current and coming levels only', () => {
    const html = levelPathHtml(17);
    expect(html.match(/<g [^>]*--hue:/g)).toHaveLength(4);
    expect(html).toContain(`<g class="now" style="--hue:${levelHue(17)}">`);
  });

  it('rings the level played next, in its color', () => {
    const html = levelPathHtml(17);
    expect(html.match(/class="pulse"/g)).toHaveLength(1);
    expect(html).toContain(`<div class="level-path" style="--hue:${levelHue(17)}"`);
  });
});
