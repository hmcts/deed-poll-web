/**
 * A session write the guarded store refused, after the page has already been sent (Birch's review, finding 1).
 *
 * `express-session` saves at the end of a request, after the response has started, and hands a failed save to
 * `next`. With the guarded store that failure means the session was ended elsewhere while this request ran: signed
 * out, timed out, or regenerated at sign-in or on starting again. There is nothing left to tell the browser, and passing the error on
 * would reach a response that has already ended, where the final handler can reset the connection. So it is dropped,
 * with a fixed line, as deed-poll-admin's `endedElsewhere` does. Mounted straight after the session middleware.
 */
import type { ErrorRequestHandler } from "express";
import { SessionWriteRefusedError } from "./guarded-session-store.js";

export function sessionWriteRefusals(): ErrorRequestHandler {
  return (error, _req, res, next) => {
    if (!(error instanceof SessionWriteRefusedError) || !res.headersSent) return next(error);
    console.warn(`A session write was refused after the response (${error.reason}): the session had ended elsewhere`);
  };
}
