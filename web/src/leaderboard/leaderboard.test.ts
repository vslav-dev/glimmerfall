import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BoardState, BoardSync, daysLeft, enqueue, newBoard, previousMonth, settle } from '@/leaderboard/leaderboard';
import { Difficulty } from '@/player/difficulty';

vi.mock('@/telemetry/telemetry', () => ({ track: vi.fn() }));

// The server's own patterns (server/internal/leaderboard/service.go).
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;
const ATTEMPT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function boardWith(n: number): BoardState {
  const board = newBoard();
  for (let k = 0; k < n; k++) enqueue(board, Difficulty.Normal, { levels: 1 });
  return board;
}

/** A server that accepts every attempt it is sent. */
function accepting(calls: string[][]): (body: string) => Promise<Response> {
  return (body) => {
    const ids = (JSON.parse(body) as { attempts: { id: string }[] }).attempts.map((a) => a.id);
    calls.push(ids);
    return Promise.resolve(Response.json({ nick: 'Ленивый волк', month: '2026-11', points: 100, accepted: ids }));
  };
}

describe('board state', () => {
  it('makes a token the server takes, different each time', () => {
    const a = newBoard();
    expect(a.token).toMatch(TOKEN);
    expect(newBoard().token).not.toBe(a.token);
    expect(a).toMatchObject({ nick: null, outbox: [] });
  });

  it('keeps whole positive gains only and skips an attempt that added nothing', () => {
    const board = newBoard();
    enqueue(board, Difficulty.Hard, { levels: 1, stars: 0, red: 12, edge: -1, ice: 1.5 });
    enqueue(board, Difficulty.Easy, { stars: 0 });
    expect(board.outbox).toHaveLength(1);
    expect(board.outbox[0]).toMatchObject({ difficulty: Difficulty.Hard, gains: { levels: 1, red: 12 } });
    expect(board.outbox[0].id).toMatch(ATTEMPT_ID);
  });

  it('drops the oldest attempts past the cap', () => {
    const board = boardWith(1000);
    const second = board.outbox[1].id;
    enqueue(board, Difficulty.Normal, { levels: 1 });
    expect(board.outbox).toHaveLength(1000);
    expect(board.outbox[0].id).toBe(second);
  });

  it('forgets exactly the confirmed attempts and learns the name', () => {
    const board = boardWith(3);
    const [a, b, c] = board.outbox.map((x) => x.id);
    settle(board, { nick: 'Розовая лиса', month: '2026-11', points: 50, accepted: [a, c, 'unknown'] });
    expect(board.outbox.map((x) => x.id)).toEqual([b]);
    expect(board.nick).toBe('Розовая лиса');
  });
});

describe('months', () => {
  it('steps back across a year', () => {
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(previousMonth('2026-11')).toBe('2026-10');
  });

  it('counts the days left, the day under way included', () => {
    expect(daysLeft('2026-11', new Date('2026-11-01T00:00:00Z'))).toBe(30);
    expect(daysLeft('2026-11', new Date('2026-11-30T00:00:01Z'))).toBe(1);
    expect(daysLeft('2026-11', new Date('2026-11-30T23:59:59Z'))).toBe(1);
  });
});

describe('BoardSync', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the outbox in batches of 100 until it is empty', async () => {
    const board = boardWith(150);
    const calls: string[][] = [];
    const changed = vi.fn();
    await new BoardSync(() => board, changed, accepting(calls), true).send();
    expect(calls.map((c) => c.length)).toEqual([100, 50]);
    expect(board.outbox).toHaveLength(0);
    expect(board.nick).toBe('Ленивый волк');
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('drops a batch the server calls bad, and goes on with the rest', async () => {
    const board = boardWith(101);
    const statuses = [400, 200];
    const post = vi.fn((body: string) => {
      const status = statuses.shift()!;
      const ids = (JSON.parse(body) as { attempts: { id: string }[] }).attempts.map((a) => a.id);
      return Promise.resolve(status === 200 ? Response.json({ nick: 'x', month: '2026-11', points: 0, accepted: ids }) : new Response('', { status }));
    });
    await new BoardSync(() => board, vi.fn(), post, true).send();
    expect(post).toHaveBeenCalledTimes(2);
    expect(board.outbox).toHaveLength(0);
  });

  it.each([
    ['a server error', () => Promise.resolve(new Response('', { status: 503 }))],
    ['a missing route', () => Promise.resolve(new Response('', { status: 404 }))],
    ['too many requests', () => Promise.resolve(new Response('', { status: 429 }))],
    ['no network', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('keeps the outbox on %s and retries later, waiting longer each time', async (_name, fail) => {
    vi.useFakeTimers();
    const board = boardWith(2);
    const changed = vi.fn();
    const post = vi.fn(fail);
    await new BoardSync(() => board, changed, post, true).send();
    expect(board.outbox).toHaveLength(2);
    expect(changed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(post).toHaveBeenCalledTimes(2);
    // The second wait is twice the first.
    await vi.advanceTimersByTimeAsync(59_000);
    expect(post).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('ignores an answer to an outbox that is gone (progress reset)', async () => {
    let board = boardWith(1);
    const changed = vi.fn();
    const sync = new BoardSync(
      () => board,
      changed,
      (body) => {
        board = newBoard();
        return accepting([])(body);
      },
      true,
    );
    await sync.send();
    expect(board.nick).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it('sends nothing in dev builds', async () => {
    const post = vi.fn(accepting([]));
    await new BoardSync(() => boardWith(1), vi.fn(), post, false).send();
    expect(post).not.toHaveBeenCalled();
  });
});
