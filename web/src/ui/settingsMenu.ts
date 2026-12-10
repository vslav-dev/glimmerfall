import { canStep, isSwitch, type SettingKey, type Settings, type StepperKey, type SwitchKey } from '@/app/settings';
import { Action } from '@/ui/actions';
import { S } from '@/ui/strings';

/** The settings card's pages: the root lists the sections, each section opens as a page of its own. */
export const SettingsPage = {
  Root: 'root',
  Game: 'game',
  Screen: 'screen',
  Sound: 'audio',
} as const;
export type SettingsPage = (typeof SettingsPage)[keyof typeof SettingsPage];

type Row =
  /** a switch or a stepper of the settings model */
  | { kind: 'setting'; key: SettingKey }
  /** opens another page of the settings */
  | { kind: 'page'; page: SettingsPage }
  /** opens a card of its own (the sound and effects pickers); Back from it returns to the page it was opened from */
  | { kind: 'link'; action: Action; label: string }
  /** an action that cannot be undone: it asks twice (Ui.confirmReset) */
  | { kind: 'danger'; action: Action; label: string };

interface Page {
  title: string;
  /** where Back goes; the root's Back leaves the settings */
  parent: SettingsPage | null;
  rows: readonly Row[];
}

const setting = (key: SettingKey): Row => ({ kind: 'setting', key });
const page = (target: SettingsPage): Row => ({ kind: 'page', page: target });

/**
 * The settings as a tree of pages, like a game's options menu. Moving a setting to another page,
 * or adding a page, is an edit here; the rendering and the game flow follow on their own.
 * The reset lives a page deep, among the game's settings, so it is never one stray tap away.
 */
const PAGES: Readonly<Record<SettingsPage, Page>> = {
  root: { title: S.settings, parent: null, rows: [page('game'), page('screen'), page('audio')] },
  game: {
    title: S.settingPages.game,
    parent: 'root',
    rows: [setting('difficulty'), setting('chainSpeedup'), { kind: 'danger', action: Action.Reset, label: S.reset }],
  },
  screen: {
    title: S.settingPages.screen,
    parent: 'root',
    rows: [setting('cellSize'), setting('fullscreen'), { kind: 'link', action: Action.Effects, label: S.effects }],
  },
  audio: {
    title: S.settingPages.sound,
    parent: 'root',
    rows: [setting('sound'), setting('haptics'), { kind: 'link', action: Action.Sounds, label: S.sounds }],
  },
};

/** Narrows a page id that came through the DOM. */
export function isSettingsPage(id: string | undefined): id is SettingsPage {
  return id !== undefined && Object.hasOwn(PAGES, id);
}

export function parentPage(id: SettingsPage): SettingsPage | null {
  return PAGES[id].parent;
}

const SWITCH_LABELS: Readonly<Record<SwitchKey, string>> = {
  sound: S.sound,
  haptics: S.haptics,
  fullscreen: S.fullscreen,
  chainSpeedup: S.chainSpeedup,
};

interface StepperView {
  label: string;
  /** the − and + buttons, for screen readers */
  less: string;
  more: string;
  value: (settings: Settings) => string;
}

const STEPPER_VIEWS: Readonly<Record<StepperKey, StepperView>> = {
  cellSize: { label: S.cellSize, less: S.smaller, more: S.bigger, value: (s) => S.millimeters(s.cellSize) },
  difficulty: { label: S.difficulty, less: S.easier, more: S.harder, value: (s) => S.difficulties[s.difficulty] },
};

export function settingsHtml(id: SettingsPage, settings: Settings): string {
  const { title, rows } = PAGES[id];
  return `<div class="card settings" data-page="${id}">
    <h2>${title}</h2>
    ${rows.map((row) => rowHtml(row, settings)).join('')}
    <button class="btn primary" data-action="${Action.Back}">${S.back}</button>
  </div>`;
}

/** Brings a setting's row in line with the settings, without redrawing it: a focused button keeps its focus. */
export function updateSettingRow(root: ParentNode, key: SettingKey, settings: Settings): void {
  const row = root.querySelector<HTMLElement>(`.settings [data-item="${key}"]`);
  if (!row) return;
  const value = row.querySelector('i');
  if (isSwitch(key)) {
    const on = settings[key];
    row.classList.toggle('on', on);
    row.setAttribute('aria-checked', String(on));
    if (value) value.textContent = on ? S.on : S.off;
    return;
  }
  if (value) value.textContent = STEPPER_VIEWS[key].value(settings);
  row.querySelector<HTMLButtonElement>(`[data-action="${Action.SettingDown}"]`)!.disabled = !canStep(settings, key, -1);
  row.querySelector<HTMLButtonElement>(`[data-action="${Action.SettingUp}"]`)!.disabled = !canStep(settings, key, 1);
}

function rowHtml(row: Row, settings: Settings): string {
  switch (row.kind) {
    case 'setting':
      return isSwitch(row.key) ? switchHtml(row.key, settings) : stepperHtml(row.key, settings);
    case 'page':
      return linkHtml(Action.SettingsPage, PAGES[row.page].title, row.page);
    case 'link':
      return linkHtml(row.action, row.label);
    case 'danger':
      return `<button class="btn danger" data-action="${row.action}">${row.label}</button>`;
  }
}

/** A row that opens a card: a chevron in place of a value. */
function linkHtml(action: Action, label: string, item?: string): string {
  const data = item ? ` data-item="${item}"` : '';
  return `<button class="toggle page" data-action="${action}"${data}><span>${label}</span><i aria-hidden="true">›</i></button>`;
}

function switchHtml(key: SwitchKey, settings: Settings): string {
  const on = settings[key];
  return `<button class="toggle ${on ? 'on' : ''}" role="switch" aria-checked="${on}" data-action="${Action.SettingSwitch}" data-item="${key}">
    <span>${SWITCH_LABELS[key]}</span><i>${on ? S.on : S.off}</i>
  </button>`;
}

function stepperHtml(key: StepperKey, settings: Settings): string {
  const view = STEPPER_VIEWS[key];
  const disabled = (step: -1 | 1): string => (canStep(settings, key, step) ? '' : 'disabled');
  return `<div class="toggle stepper" data-item="${key}">
    <span>${view.label}</span>
    <button data-action="${Action.SettingDown}" aria-label="${view.less}" ${disabled(-1)}>−</button>
    <i aria-live="polite">${view.value(settings)}</i>
    <button data-action="${Action.SettingUp}" aria-label="${view.more}" ${disabled(1)}>+</button>
  </div>`;
}
