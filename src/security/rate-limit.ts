/**
 * Rate limiting for the requests that change something.
 *
 * The service is anonymous, so there is no account to lock and nothing to throttle a login on. What is
 * worth limiting is the cost of a POST: every one of them writes to the session store, the check-answers
 * POST calls `deed-poll-api` twice, and the payment POST asks it to create a payment. A script pointed at
 * `/check-answers` costs this app very little and costs the API a great deal.
 *
 * GETs are limited too, far more loosely, because a page view is NOT free: `csrf.ts` mints a token on the
 * first sight of every session, including a GET, which makes `saveUninitialized: false` ineffective and
 * writes a `sess:*` record with a 24-minute TTL for every visitor. An unthrottled GET is therefore an
 * unauthenticated request that costs a server-side write, and nothing bounded how many were live: a
 * script pointed at any path filled Redis, at which point `store.set` fails and express-session answers
 * every applicant — including those mid-journey — with a 500.
 *
 * The two limits are separate rather than one number because they are protecting different things: the
 * POST limit protects `deed-poll-api`, the GET limit protects the shared session store. Both counters are
 * per pod (see the handler note), so the real ceiling is the limit times the replica count.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { assertMirroredCopy, localeCopy } from "../journey/page-copy.js";
import { recordSecurityEvent } from "./security-event.js";

/**
 * 300 posts per quarter of an hour, per address.
 *
 * Set from the shape of the real journey rather than from a round number: the whole 25-page application
 * is about 25 POSTs, so this is roughly ten applications from one address in fifteen minutes. High enough
 * that a family, an advice centre or a solicitor's office filing several deed polls in a sitting is never
 * refused; low enough that it is not a useful way to hammer the API.
 */
export const POST_LIMIT = 300;
export const POST_WINDOW_MINUTES = 15;

/**
 * 2,000 page views per quarter of an hour, per address.
 *
 * Deliberately far above anything a human does — the whole application is about 25 pages, so this is
 * roughly eighty walkings-through of the journey from one address in fifteen minutes, which covers an
 * advice centre, a library or a solicitor's office behind one NAT with room to spare. It is not a
 * behavioural limit; it exists only to put a CEILING on how many session records one address can cause,
 * which before this was unbounded.
 *
 * Static assets are not counted: `configureGovuk` is mounted before this middleware, so a page view is
 * one request here however many files it pulls.
 */
export const GET_LIMIT = 2000;

/** Methods that change nothing. Counted by `rateLimitPageViews`, not by `rateLimitPosts`. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const en = {
  title: "You have tried to do this too many times",
  body: "Wait 15 minutes and then try again.",
  action: "Your answers have been saved and you can carry on from where you left off."
};

const cy: typeof en = {
  title: "Rydych wedi ceisio gwneud hyn gormod o weithiau",
  body: "Arhoswch 15 munud ac yna ceisiwch eto.",
  action: "Mae eich atebion wedi'u cadw a gallwch barhau o'r man y gwnaethoch adael."
};

export function rateLimitPosts(limit = POST_LIMIT): RequestHandler {
  return limiter(limit, "posts", (req) => SAFE_METHODS.has(req.method));
}

/** Cap the page views one address can cause, and so the session records it can leave in Redis. */
export function rateLimitPageViews(limit = GET_LIMIT): RequestHandler {
  return limiter(limit, "page-views", (req) => !SAFE_METHODS.has(req.method));
}

function limiter(limit: number, counted: "posts" | "page-views", skip: (req: Request) => boolean): RequestHandler {
  assertMirroredCopy("too-many-requests", { en, cy });

  return rateLimit({
    windowMs: POST_WINDOW_MINUTES * 60 * 1000,
    limit,
    skip,
    // `RateLimit-*` rather than the older `X-RateLimit-*`: the standard headers say the same thing and a
    // client that means well can back off politely.
    standardHeaders: true,
    legacyHeaders: false,
    /**
     * A refusal is a page, in the applicant's language, not the library's plain-text sentence. Someone
     * who reaches this on a slow connection that retried is a citizen mid-application, not an attacker,
     * and a bare `Too many requests` gives them nothing to do next.
     *
     * The counter is in this process's memory: it is per pod, so the real ceiling is the limit times the
     * replica count. That is the honest trade against putting a Redis round trip in front of every POST,
     * and it is recorded rather than hidden — a service under real abuse needs the shared store.
     */
    handler: (req: Request, res: Response, _next: NextFunction) => {
      recordSecurityEvent({ name: "rate-limited", reason: counted }, req.route?.path);
      const copy = localeCopy({ en, cy }, res);
      res.status(429).render("too-many-requests", copy);
    }
  });
}
