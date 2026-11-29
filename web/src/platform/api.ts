import { Capacitor } from '@capacitor/core';

/**
 * The game's own server (glimmerfall-server, plans/23): telemetry and the leaderboard. Relative on the web: the game
 * lives under its own path (games.vslav.dev/glimmerfall/), and so does its API. The native shells serve the files
 * themselves and reach it by its full address.
 * Asked of Capacitor here, not taken from platform: telemetry imports this, and platform must not be imported by it.
 */
export const API = Capacitor.isNativePlatform() ? 'https://games.vslav.dev/glimmerfall/api/' : './api/';

/** Only these answers say the data itself is bad: sent again, it would be refused again. Anything else is worth a retry. */
export function isFinalRefusal(status: number): boolean {
  return status === 400 || status === 413 || status === 422;
}
