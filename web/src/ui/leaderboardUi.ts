import type { BoardState, Row, Table } from '@/leaderboard/leaderboard';
import { S } from '@/ui/strings';

/** A cup on a stem: the leaderboard's sign on the title and on its screen. */
const TROPHY =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4.5v1.5A3.5 3.5 0 0 0 8 10M17 5h2.5v1.5A3.5 3.5 0 0 1 16 10" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="11" y="12" width="2" height="5"/><rect x="7.5" y="17" width="9" height="3" rx="1"/></svg>';

/** what the table counts, over it */
const WINDOW = `<p class="lb-window">${S.leaderboard.window}</p>`;

/** The title's way in, beside the achievements' medal. */
export function trophyHtml(action: string): string {
  return `<button class="btn icon corner left trophy" data-action="${action}" aria-label="${S.leaderboard.title}">${TROPHY}</button>`;
}

/**
 * The leaderboard's card, empty: its head and table are filled by `headHtml` and `syncRows`. At the bottom, Back
 * (`back`) and beside it a round "?" (`info`) that opens how the points are made.
 */
export function leaderboardHtml(back: string, info: string): string {
  return `<div class="card help leaderboard">
    <h2>${S.leaderboard.title}</h2>
    <div class="lb-head"></div>
    <div class="lb-table"></div>
    <div class="lb-actions">
      <button class="btn big lb-info-button" data-action="${info}" aria-label="${S.leaderboard.info.button}">?</button>
      <button class="btn primary big" data-action="${back}">${S.back}</button>
    </div>
  </div>`;
}

/** How the points are made, on a card of its own over the leaderboard; `close` takes it away. */
export function leaderboardInfoHtml(close: string): string {
  const t = S.leaderboard.info;
  const part = ([name, what]: readonly string[]): string => `<li><b>${name}</b> — ${what}</li>`;
  return `<div class="lb-layer"><div class="card lb-info">
    <h2>${t.button}</h2>
    <p>${t.window}</p>
    <p>${t.every}</p>
    <ul>${part(t.play)}${part(t.skill)}</ul>
    <p>${t.rare}</p>
    <p>${t.fair}</p>
    <p>${t.name}</p>
    <button class="btn primary big" data-action="${close}">${S.gotIt}</button>
  </div></div>`;
}

/** Over the table: the window, the player's place in `table` (the one shown, if any), attempts waiting, and `note`. */
export function headHtml(board: BoardState, table: Table | null, note: string): string {
  const mine = table?.rows.find((r) => r.nick === board.nick) ?? null;
  const empty = table?.rows.length === 0 ? S.leaderboard.empty : '';
  const notes = [note, empty].filter(Boolean).map((text) => `<p class="lb-note">${text}</p>`);
  return `${WINDOW}${meHtml(board, mine)}${pendingHtml(board)}${notes.join('')}`;
}

/**
 * Brings the table to `rows` without redrawing it: a player's row stays the same element, keyed by name, and slides
 * from its old place to the new one (FLIP); a new row fades in, a gone one leaves. With `gains`, a row that gained
 * points wears "+N" on its top right corner.
 */
export function syncRows(list: HTMLElement, rows: readonly Row[], nick: string | null, gains: boolean): void {
  const old = new Map<string, HTMLElement>();
  const tops = new Map<HTMLElement, number>();
  for (const el of list.children as HTMLCollectionOf<HTMLElement>) {
    old.set(el.dataset.nick ?? '', el);
    tops.set(el, el.getBoundingClientRect().top);
  }
  const els = rows.map((row) => {
    const el = old.get(row.nick) ?? newRow(row.nick);
    old.delete(row.nick);
    fillRow(el, row, nick, gains, tops.has(el));
    return el;
  });
  list.replaceChildren(...els);
  for (const el of els) {
    const top = tops.get(el);
    if (top === undefined) {
      if (tops.size > 0) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
      continue;
    }
    const dy = top - el.getBoundingClientRect().top;
    if (dy !== 0) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }
}

const MOVE_MS = 600;

function newRow(nick: string): HTMLElement {
  const el = document.createElement('div');
  el.dataset.nick = nick;
  el.innerHTML = '<span class="lb-rank"></span><span class="lb-nick"></span><b></b><span class="lb-gain" hidden></span>';
  el.querySelector('.lb-nick')!.textContent = nick;
  return el;
}

/** A place: the first three in medal colors, the player's own row lit; a changed number pops once the row has moved. */
function fillRow(el: HTMLElement, row: Row, nick: string | null, gains: boolean, shown: boolean): void {
  el.className = `lb-row${row.rank <= 3 ? ` r${row.rank}` : ''}${row.nick === nick ? ' me' : ''}`;
  el.querySelector('.lb-rank')!.textContent = String(row.rank);
  const points = el.querySelector('b')!;
  const text = row.points.toLocaleString('ru-RU');
  if (points.textContent !== text) {
    points.textContent = text;
    if (shown) pop(points);
  }
  const gain = el.querySelector<HTMLElement>('.lb-gain')!;
  const gained = gains && row.gained > 0 ? `+${row.gained.toLocaleString('ru-RU')}` : '';
  if (gain.textContent === gained) return;
  gain.textContent = gained;
  gain.hidden = gained === '';
  if (gained) pop(gain);
}

function pop(el: HTMLElement): void {
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 450, delay: MOVE_MS * 0.6, easing: 'ease-out', fill: 'backwards' });
}

/** Who the player is to the table: their name and place, or how to get one. */
function meHtml(board: BoardState, mine: Row | null): string {
  if (!board.nick) return `<div class="lb-me"><span>${S.leaderboard.noNick}</span></div>`;
  const where = mine ? `${S.leaderboard.place(mine.rank)} · ${S.leaderboard.points(mine.points)}` : S.leaderboard.notYet;
  return `<div class="lb-me"><small>${S.leaderboard.you}</small><b>${escapeHtml(board.nick)}</b><span>${where}</span></div>`;
}

function pendingHtml(board: BoardState): string {
  return board.outbox.length > 0 ? `<p class="lb-note">${S.leaderboard.pending(board.outbox.length)}</p>` : '';
}

/** The server picks names from its own lists; escaped anyway, since they come over the network. */
function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
