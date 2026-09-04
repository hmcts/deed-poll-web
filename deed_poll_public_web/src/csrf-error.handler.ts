/**
 * Express error-handling middleware that renders a GOV.UK page when a CSRF check fails.
 *
 * Why Express middleware and not a Nest `@Catch` filter: `doubleCsrfProtection` is plain
 * Express middleware mounted with `app.use()`, so it throws BEFORE any request reaches
 * Nest's routing layer. Its error is an `http-errors` `ForbiddenError`, not a Nest
 * `ForbiddenException` — verified: `'getStatus' in error === false`. A
 * `@Catch(ForbiddenException)` filter therefore never matches it, and the response falls
 * through to Express's default handler as raw JSON. My first attempt at this fix used a Nest
 * filter and silently did nothing.
 *
 * The path this covers is routine, not exceptional: the service has a designed 24-minute
 * rolling session timeout (DECISIONS.md D3e). When it fires, the applicant's next submission
 * fails CSRF validation. Previously they saw:
 *
 *   {"statusCode":403,"message":"invalid csrf token"}
 *
 * with no `<html>`, `lang`, `<title>` or `<h1>` — WCAG 2.2 AA failures on 3.3.1, 2.4.2 and
 * 3.1.1, plus a leak of the framework's error shape. Found in adversarial review of Phase 0,
 * which correctly noted the CSRF fix was a security gain and a UX regression.
 *
 * A genuine forgery gets the same page. That is deliberate — the server cannot tell the two
 * apart, the honest applicant is far more likely, and the page discloses nothing useful.
 */
import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';

interface CsrfLikeError {
  code?: string;
  message?: string;
  statusCode?: number;
}

/**
 * Is this the CSRF middleware's rejection, rather than some other error?
 *
 * Matches on `code` ALONE, deliberately. An earlier version also treated any 403 whose
 * message mentioned "csrf" as a session expiry, which meant a genuine *configuration* fault
 * ("csrf secret misconfigured") would render "your session timed out" to a user whose
 * session was fine — hiding a server misconfiguration behind reassuring copy, and
 * contradicting the no-try/catch decision in main.ts that exists so misconfiguration
 * surfaces loudly. `csrf-csrf` always sets this code on a token rejection, so the message
 * fallback had no known trigger anyway.
 */
function isCsrfError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  return (err as CsrfLikeError).code === 'EBADCSRFTOKEN';
}

export function csrfErrorHandler(): ErrorRequestHandler {
  return (
    err: unknown,
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!isCsrfError(err)) {
      // Anything else keeps its normal handling, so this cannot mask an unrelated fault.
      next(err);
      return;
    }
    if (res.headersSent) {
      next(err);
      return;
    }

    res.status(403).render('session-expired', {
      pageTitle: 'There is a problem with your session',
      backLink: null,
      errors: [],
      cspNonce: (req as Request & { cspNonce?: string }).cspNonce ?? '',
      csrfToken: '',
    });
  };
}
