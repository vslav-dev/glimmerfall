import { API, isFinalRefusal } from '@/platform/api';
import type { Difficulty } from '@/player/difficulty';
import type { Track } from '@/progress/progress';
import { track } from '@/telemetry/telemetry';

/**
 * The monthly leaderboard's client (plans/23). Every finished attempt goes into an outbox kept in the save, written
 * with the progress it added, and leaves it only when the server confirms its id: the server keeps an attempt once,
 * so a retry or a lost answer never counts twice. The server scores the attempts; the client only reports them.
 */

/** One attempt as the server takes it: a random id, the difficulty it was played on, what it added to each track. */
export interface BoardAttempt {
  id: string;
  difficulty: Difficulty;
  gains: Partial<Record<Track, number>>;
}

export interface BoardState {
  /** the player's secret: the server knows them by its hash, and it is never shown */
  token: string;
  /** the name the server gave on its first answer; null before it */
  nick: string | null;
  /** attempts the server has not confirmed yet, oldest first */
  outbox: BoardAttempt[];
}

/** A place in a month's table. */
export interface Row {
  rank: number;
  nick: string;
  points: number;
}

export interface Table {
  /** `YYYY-MM`, UTC */
  month: string;
  rows: Row[];
}

interface SubmitResult {
  nick: string;
  month: string;
  points: number;
  accepted: string[];
}

/** A long offline stretch keeps this many attempts at most (~200 bytes each): the oldest go first. */
const MAX_OUTBOX = 1000;
/** the server's batch limit */
const MAX_BATCH = 100;
const RETRY_FIRST = 30_000;
const RETRY_MAX = 10 * 60_000;
const SENDING = import.meta.env.PROD;
/** 32 random bytes: 43 characters of base64url, within the server's 32–128 */
const TOKEN_BYTES = 32;
const ID_BYTES = 16;

export function newBoard(): BoardState {
  return { token: randomText(TOKEN_BYTES), nick: null, outbox: [] };
}

/** A finished attempt into the outbox: whole positive gains only; an attempt that added nothing is not sent. */
export function enqueue(state: BoardState, difficulty: Difficulty, gains: Partial<Record<Track, number>>): void {
  const kept = Object.entries(gains).filter(([, n]) => Number.isInteger(n) && n > 0);
  if (kept.length === 0) return;
  state.outbox.push({ id: randomText(ID_BYTES), difficulty, gains: Object.fromEntries(kept) });
  if (state.outbox.length > MAX_OUTBOX) state.outbox.splice(0, state.outbox.length - MAX_OUTBOX);
}

/** The server's answer to a batch: its confirmed attempts leave the outbox, and the player learns their name. */
export function settle(state: BoardState, result: SubmitResult): void {
  const accepted = new Set(result.accepted);
  state.outbox = state.outbox.filter((a) => !accepted.has(a.id));
  state.nick = result.nick;
}

/**
 * Sends the outbox, a batch at a time, until it is empty. The network, 5xx, 429 and the like retry later, each time
 * waiting longer; a batch the server calls bad (400, 413, 422) is dropped, since it would be refused forever.
 */
export class BoardSync {
  private inFlight = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryIn = RETRY_FIRST;

  public constructor(
    private readonly state: () => BoardState,
    /** the outbox changed: the save is written */
    private readonly changed: () => void,
    private readonly post: (body: string) => Promise<Response> = postAttempts,
    private readonly enabled = SENDING,
  ) {}

  /** Sends now, unless a batch is on its way; a retry waiting is brought forward. Resolves when this round is over. */
  public send(): Promise<void> {
    if (!this.enabled || this.inFlight) return Promise.resolve();
    clearTimeout(this.timer);
    return this.flush();
  }

  private async flush(): Promise<void> {
    const state = this.state();
    const batch = state.outbox.slice(0, MAX_BATCH);
    if (batch.length === 0) return;
    this.inFlight = true;
    let status = 0;
    let result: SubmitResult | null = null;
    try {
      // A string body is text/plain: a simple request without a CORS preflight (native shells post cross-origin).
      const response = await this.post(JSON.stringify({ token: state.token, attempts: batch }));
      status = response.status;
      if (response.ok) result = (await response.json()) as SubmitResult;
    } catch {
      result = null;
    }
    this.inFlight = false;
    // The save may have been replaced meanwhile (progress reset): the answer belongs to the outbox it was sent from.
    if (this.state() !== state) return;
    if (result) {
      settle(state, result);
      this.retryIn = RETRY_FIRST;
    } else if (isFinalRefusal(status)) {
      const ids = new Set(batch.map((a) => a.id));
      state.outbox = state.outbox.filter((a) => !ids.has(a.id));
      track('leaderboard', { refused: status, attempts: batch.length });
    } else {
      this.timer = setTimeout(() => void this.send(), this.retryIn);
      this.retryIn = Math.min(RETRY_MAX, this.retryIn * 2);
      return;
    }
    this.changed();
    if (state.outbox.length > 0) await this.flush();
  }
}

function postAttempts(body: string): Promise<Response> {
  return fetch(`${API}leaderboard/attempts`, { method: 'POST', body });
}

/** A month's table, `YYYY-MM`; the server's current month without it. Throws when the server cannot be reached. */
export async function fetchTable(month?: string): Promise<Table> {
  const response = await fetch(`${API}leaderboard${month ? `?month=${month}` : ''}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`leaderboard table: HTTP ${response.status}`);
  return (await response.json()) as Table;
}

/** The month as the server counts it: `YYYY-MM` in UTC. */
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** The month before a `YYYY-MM` one. */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return monthOf(new Date(Date.UTC(y, m - 2, 1)));
}

/** Days until the month ends at UTC midnight, the day under way counted: 1 on its last day. */
export function daysLeft(month: string, now: Date): number {
  const [y, m] = month.split('-').map(Number);
  return Math.max(1, Math.ceil((Date.UTC(y, m, 1) - now.getTime()) / 86_400_000));
}

function randomText(bytes: number): string {
  const raw = String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)));
  return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
