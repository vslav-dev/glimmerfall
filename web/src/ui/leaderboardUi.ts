import { type BoardState, daysLeft, type Row, type Table } from '@/leaderboard/leaderboard';
import { S } from '@/ui/strings';

/** A cup on a stem: the leaderboard's sign on the title and on its screen. */
const TROPHY =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4.5v1.5A3.5 3.5 0 0 0 8 10M17 5h2.5v1.5A3.5 3.5 0 0 1 16 10" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="11" y="12" width="2" height="5"/><rect x="7.5" y="17" width="9" height="3" rx="1"/></svg>';
/** the past month shows its top this deep, and the player's own place under it if lower */
const PREVIOUS_TOP = 10;

/** The title's way in, beside the achievements' medal. */
export function trophyHtml(action: string): string {
  return `<button class="btn icon corner left trophy" data-action="${action}" aria-label="${S.leaderboard.title}">${TROPHY}</button>`;
}

/**
 * The leaderboard as it opens: `content` fills in as the tables come. At the bottom, Back (`back`) and beside it
 * a round "?" (`info`) that opens how the points are made.
 */
export function leaderboardHtml(content: string, back: string, info: string): string {
  return `<div class="card help leaderboard">
    <h2>${S.leaderboard.title}</h2>
    <div class="lb-content">${content}</div>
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
    <p>${t.month}</p>
    <p>${t.every}</p>
    <ul>${part(t.play)}${part(t.skill)}</ul>
    <p>${t.rare}</p>
    <p>${t.fair}</p>
    <p>${t.name}</p>
    <button class="btn primary big" data-action="${close}">${S.gotIt}</button>
  </div></div>`;
}

/** Before the tables come: the month, the player's name if known, and a note that they are on their way. */
export function loadingHtml(board: BoardState, month: string, now: Date): string {
  return `${monthHtml(month, now)}${meHtml(board, null)}<p class="lb-note">${S.leaderboard.loading}</p>`;
}

/**
 * The month under way, the player's place in it, the table with the player's row lit, then the past month's top.
 * `current` null: the server could not be reached.
 */
export function tablesHtml(board: BoardState, month: string, now: Date, current: Table | null, previous: Table | null): string {
  if (!current) return `${monthHtml(month, now)}${meHtml(board, null)}${pendingHtml(board)}<p class="lb-note">${S.leaderboard.offline}</p>`;
  const mine = current.rows.find((r) => r.nick === board.nick) ?? null;
  const table = current.rows.length > 0 ? `<div class="lb-table">${current.rows.map((r) => rowHtml(r, board.nick)).join('')}</div>` : `<p class="lb-note">${S.leaderboard.empty}</p>`;
  return `${monthHtml(current.month, now)}${meHtml(board, mine)}${pendingHtml(board)}${table}${previousHtml(previous, board.nick)}`;
}

function monthHtml(month: string, now: Date): string {
  return `<p class="lb-month">${monthName(month)} · ${S.leaderboard.daysLeft(daysLeft(month, now))}</p>`;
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

/** The past month's top, and the player's own row under a gap when it is lower. Nothing for an empty month. */
function previousHtml(previous: Table | null, nick: string | null): string {
  if (!previous || previous.rows.length === 0) return '';
  const top = previous.rows.slice(0, PREVIOUS_TOP);
  const mine = previous.rows.find((r) => r.nick === nick);
  const below = mine && !top.includes(mine) ? `<div class="lb-gap">…</div>${rowHtml(mine, nick)}` : '';
  return `<h3>${S.leaderboard.previous(monthName(previous.month))}</h3><div class="lb-table">${top.map((r) => rowHtml(r, nick)).join('')}${below}</div>`;
}

/** A place: the first three in medal colors, the player's own row lit. */
function rowHtml(row: Row, nick: string | null): string {
  const medal = row.rank <= 3 ? ` r${row.rank}` : '';
  const me = row.nick === nick ? ' me' : '';
  return `<div class="lb-row${medal}${me}"><span class="lb-rank">${row.rank}</span><span class="lb-nick">${escapeHtml(row.nick)}</span><b>${row.points.toLocaleString('ru-RU')}</b></div>`;
}

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${S.leaderboard.months[m - 1]} ${y}`;
}

/** The server picks names from its own lists; escaped anyway, since they come over the network. */
function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
