import '@/ui/styles.css';
import { AudioBus } from '@/audio/audio';
import { playClear, playLayerHit } from '@/audio/cues';
import { Sfx } from '@/audio/synth';
import { indexOf } from '@/core/board';
import { advance, boardMiddle, createGame, makeMove, strike } from '@/core/game';
import { Booster, type GameEvent, type GameState, type LevelDef, LevelKind, ObjectiveKind, type Pos, Special } from '@/core/types';
import { BoardView } from '@/view/boardView';
import { ChainPaces } from '@/view/fx/timeline';
import { Scene } from '@/view/scene';
import { type Knob, knobsOf } from './knobs';

/**
 * Blast lab (dev only, not in the game build): one full board of the biggest plain size, every cell under one kind
 * of blocker, and a blast, a combo or the supernova set off in its middle at a tap. It plays on the game's own core, view and
 * sounds, so a change to a wave's timing or a layer's sound is heard here as in a level. Its knobs turn the game's
 * own timing and pitch live; the values stay in this browser and copy out as text, for the code.
 */

const ROWS = 9;
const COLS = 8;
const SEED = 7;
/** the board is seen as set up this long before it goes off */
const SETTLE_MS = 400;

const Field = { Plain: 'plain', Crate: 'crate', Ice: 'ice', Chain: 'chain' } as const;
type Field = (typeof Field)[keyof typeof Field];
const FIELDS: [Field, string][] = [
  [Field.Plain, 'Фишки'],
  [Field.Crate, 'Ящики'],
  [Field.Ice, 'Лёд'],
  [Field.Chain, 'Цепи'],
];

/**
 * The specials set at the middle cells: one goes off alone, two are swapped into a combo (from the first onto the second).
 * Or none and a booster, struck as the game does it.
 */
interface Shot {
  label: string;
  specials: Special[];
  booster?: Booster;
}
const SHOTS: Shot[] = [
  { label: 'Бомба', specials: [Special.Bomb] },
  { label: 'Линия', specials: [Special.LineH] },
  { label: 'Линия + линия', specials: [Special.LineH, Special.LineV] },
  { label: 'Линия + бомба', specials: [Special.Bomb, Special.LineH] },
  { label: 'Бомба + бомба', specials: [Special.Bomb, Special.Bomb] },
  { label: 'Сверхновая', specials: [], booster: Booster.Supernova },
];
const AT: Pos[] = [
  { r: 4, c: 3 },
  { r: 4, c: 4 },
];

/** Every cell under the field's blocker, but those of the specials: they stay free to go off and to be swapped. */
function levelOf(field: Field, specials: number): LevelDef {
  const size = ROWS * COLS;
  const free = new Set(AT.slice(0, specials).map((p) => p.r * COLS + p.c));
  const layer = (kind: Field): number[] =>
    Array.from({ length: size }, (_, i) => (field === kind && (kind === Field.Ice || !free.has(i)) ? 1 : 0));
  return {
    number: 1,
    rows: ROWS,
    cols: COLS,
    mask: new Array<number>(size).fill(1),
    ice: layer(Field.Ice),
    crate: layer(Field.Crate),
    chain: layer(Field.Chain),
    colors: 5,
    moves: 1,
    // Never reached: the board plays on until it rests.
    objectives: [{ kind: ObjectiveKind.Score, target: 1e9, color: 0 }],
    stars: [1e9, 1e9, 1e9],
    kind: LevelKind.Normal,
    intro: null,
    targetWinRate: 0.5,
  };
}

/** The board set up: the shot's specials in place, with no moves left after it, so its cascades make no new ones. */
function gameOf(field: Field, shot: Shot): GameState {
  const game = createGame(levelOf(field, shot.specials.length), SEED);
  shot.specials.forEach((special, k) => {
    game.board.cells[indexOf(game.board, AT[k].r, AT[k].c)].piece!.special = special;
  });
  return game;
}

const root = document.getElementById('app')!;
const stage = root.querySelector<HTMLElement>('#stage')!;
const canvas = stage.querySelector<HTMLCanvasElement>('#board')!;
const scene = await Scene.create(canvas);
const audio = new AudioBus();
const view = new BoardView(scene, canvas, {
  onSwap: () => {},
  onStrike: () => {},
  onLayerHit: (layer, far) => playLayerHit(audio, layer, far),
  onHold: () => {},
});
const tile = getComputedStyle(document.documentElement).getPropertyValue('--tile').trim();
view.setTileTint(parseInt(tile.slice(1), 16));
document.addEventListener('pointerdown', () => audio.unlock(), { capture: true });

function resize(): void {
  const { width, height } = stage.getBoundingClientRect();
  if (width === 0 || height === 0) return;
  view.resize(width, height, 0, 0);
  scene.resize(width, height);
}
new ResizeObserver(resize).observe(stage);
resize();

function feedback(ev: GameEvent): void {
  if (ev.type === 'swap') audio.play(Sfx.Swap);
  if (ev.type === 'clear') playClear(audio, ev);
}

/** bumped by every tap: a run still playing stops at its next step */
let run = 0;

async function fire(field: Field, shot: Shot): Promise<void> {
  const token = ++run;
  const game = gameOf(field, shot);
  scene.tweens.speed = 1;
  view.setBoard(game.board, false);
  await scene.tweens.wait(SETTLE_MS);
  if (token !== run) return;
  const [a, b] = AT;
  if (shot.booster) {
    strike(game, shot.booster, boardMiddle(game.board));
    game.movesLeft = 0;
  } else if (shot.specials.length === 1) {
    game.movesLeft = 0;
    game.fuse = [game.board.cells[indexOf(game.board, a.r, a.c)].piece!.id];
  } else {
    await view.play([makeMove(game, a, b)!], feedback);
  }
  while (token === run) {
    const events = advance(game);
    if (!events) break;
    scene.tweens.speed = ChainPaces.ramp(game.cascade);
    await view.play(events, feedback);
  }
  if (token === run) scene.tweens.speed = 1;
}

/** the scene last set off: a knob's change plays it again */
let last: [Field, Shot] | null = null;

function play(field: Field, shot: Shot): void {
  last = [field, shot];
  void fire(field, shot);
}

const grid = root.querySelector<HTMLElement>('#lab')!;
grid.innerHTML = [
  '<span></span>',
  ...SHOTS.map((s) => `<b>${s.label}</b>`),
  ...FIELDS.flatMap(([, name], f) => [`<b>${name}</b>`, ...SHOTS.map((_, s) => `<button data-f="${f}" data-s="${s}">▶</button>`)]),
].join('');
grid.addEventListener('click', (e) => {
  const button = (e.target as HTMLElement).closest('button');
  if (!button) return;
  grid.querySelector('.on')?.classList.remove('on');
  button.classList.add('on');
  play(FIELDS[Number(button.dataset.f)][0], SHOTS[Number(button.dataset.s)]);
});

// ---------- knobs ----------

const STORE = 'glimmerfall-lab-knobs';
const knobs = knobsOf(audio);
const defaults = new Map(knobs.map((k) => [k.id, k.get()]));

function load(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, number>;
    for (const k of knobs) if (typeof saved[k.id] === 'number') k.set(saved[k.id]);
  } catch {
    // No storage here: the knobs start at the game's values.
  }
}

function save(): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(knobs.map((k) => [k.id, k.get()]))));
  } catch {
    // No storage here: the values last until the page closes.
  }
}

const changed = (k: Knob): boolean => k.get() !== defaults.get(k.id);
const shown = (v: number): string => String(Math.round(v * 1000) / 1000);

/** The values that differ from the game's, as lines to paste back. */
function changes(): string {
  const lines = knobs.filter(changed).map((k) => `${k.id}: ${shown(defaults.get(k.id)!)} → ${shown(k.get())}  (${k.label})`);
  return lines.length > 0 ? lines.join('\n') : 'Всё как в игре';
}

const panel = root.querySelector<HTMLElement>('#tune')!;
load();
const groups = [...new Set(knobs.map((k) => k.group))];
panel.innerHTML = `
  <div class="bar">
    <button id="again">↻ Ещё раз</button>
    <label><input id="auto" type="checkbox" checked> сразу играть</label>
    <button id="copy">Копировать</button>
    <button id="reset">Сбросить</button>
  </div>
  <pre id="out" hidden></pre>
  ${groups
    .map(
      (g) => `<h3>${g}</h3>${knobs
        .filter((k) => k.group === g)
        .map(
          (k) => `<label class="knob" data-id="${k.id}">
            <span>${k.label}</span><output></output><small></small>
            <input id="k-${k.id}" type="range" min="${k.min}" max="${k.max}" step="${k.step}">
          </label>`,
        )
        .join('')}`,
    )
    .join('')}`;

function render(k: Knob): void {
  const row = panel.querySelector<HTMLElement>(`.knob[data-id="${k.id}"]`)!;
  row.querySelector('input')!.value = String(k.get());
  row.querySelector('output')!.textContent = shown(k.get());
  row.querySelector('small')!.textContent = changed(k) ? `в игре ${shown(defaults.get(k.id)!)}` : '';
  row.classList.toggle('changed', changed(k));
}
knobs.forEach(render);

const auto = panel.querySelector<HTMLInputElement>('#auto')!;
const out = panel.querySelector<HTMLElement>('#out')!;
panel.addEventListener('input', (e) => {
  const input = e.target as HTMLInputElement;
  const k = knobs.find((x) => `k-${x.id}` === input.id);
  if (!k) return;
  k.set(Number(input.value));
  render(k);
  save();
});
// Played on release, not on every step of a drag.
panel.addEventListener('change', (e) => {
  if ((e.target as HTMLElement).id.startsWith('k-') && auto.checked && last) play(...last);
});
panel.querySelector('#again')!.addEventListener('click', () => last && play(...last));
panel.querySelector('#reset')!.addEventListener('click', () => {
  for (const k of knobs) k.set(defaults.get(k.id)!);
  knobs.forEach(render);
  save();
  out.hidden = true;
});
panel.querySelector('#copy')!.addEventListener('click', () => {
  const text = changes();
  out.textContent = text;
  out.hidden = false;
  navigator.clipboard?.writeText(text).catch(() => {
    // The clipboard is refused here: the text stays shown to select by hand.
  });
});
