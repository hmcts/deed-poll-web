/**
 * `Cache-Control: no-store` on every page (Birch's review of the sign-in code, finding 4).
 *
 * Signing out is a promise that the machine is safe to leave, and pages here show a name, an address and a date of
 * birth. Without this, Back after sign-out shows the summary again from the browser's cache or its back-forward
 * cache. Assets and probes are left to their own caching. deed-poll-admin's `auth/no-store.ts` is the precedent.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";

const CACHEABLE_PREFIXES = ["/assets/", "/health/", "/@vite/", "/@fs/", "/src/", "/node_modules/"];
const CACHEABLE_PATHS = new Set(["/health", "/favicon.ico"]);

export function noStore(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!CACHEABLE_PATHS.has(req.path) && !CACHEABLE_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
      res.set("Cache-Control", "no-store");
    }
    next();
  };
}
