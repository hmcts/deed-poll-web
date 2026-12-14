/**
 * Options for the session store's Redis client, chosen to fail fast (OWASP plan D5, decision 3).
 *
 * With `redis`'s defaults a command issued during an outage waits in an unbounded offline queue, so every request
 * hangs instead of reaching the error page. Here a command while disconnected is refused at once, one on a connected
 * but unresponsive server times out, and reconnection backs off rather than spinning. A refused session read is passed
 * on by `GuardedSessionStore`, so it ends in the error handler, never in an unauthenticated pass.
 */
import type { RedisClientOptions } from "redis";

const CONNECT_TIMEOUT_MS = 5_000;
const COMMAND_TIMEOUT_MS = 5_000;
const RECONNECT_BASE_MS = 100;
const RECONNECT_CAP_MS = 5_000;

export function redisClientOptions(url: string) {
  return {
    url,
    disableOfflineQueue: true,
    commandOptions: { timeout: COMMAND_TIMEOUT_MS },
    socket: { connectTimeout: CONNECT_TIMEOUT_MS, reconnectStrategy: reconnectDelay }
  } satisfies RedisClientOptions;
}

function reconnectDelay(retries: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** retries, RECONNECT_CAP_MS);
}
