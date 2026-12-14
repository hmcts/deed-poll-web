import type { Request } from "express";

/**
 * Write the session before answering, so the page the citizen is sent to reads what this request changed. Resolves
 * false rather than throwing when the store refuses it: the caller decides what the citizen is shown.
 */
export function saveSession(req: Request): Promise<boolean> {
  return new Promise((resolve) => req.session.save((error) => resolve(!error)));
}
