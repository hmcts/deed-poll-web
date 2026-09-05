/**
 * Rate limiting for the requests that change something.
 *
 * The service is anonymous, so there is no account to lock and nothing to throttle a login on. What is
 * worth limiting is the cost of a POST: every one of them writes to the session store, the check-answers
 * POST calls `deed-poll-api` twice, and the payment POST asks it to create a payment. A script pointed at
 * `/check-answers` costs this app very little and costs the API a great deal.
 *
 * GETs are deliberately NOT limited. They are cheap, they are what a page of the journey is, and a limit
 * on them is a limit on someone re-reading a question — a legitimate applicant behind a shared or
 * corporate NAT already shares an address with everybody else in the building.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { assertMirroredCopy, localeCopy } from "../journey/page-copy.js";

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

/** Methods that change nothing, and so are not counted. */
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
  assertMirroredCopy("too-many-requests", { en, cy });

  return rateLimit({
    windowMs: POST_WINDOW_MINUTES * 60 * 1000,
    limit,
    skip: (req: Request) => SAFE_METHODS.has(req.method),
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
    handler: (_req: Request, res: Response, _next: NextFunction) => {
      const copy = localeCopy({ en, cy }, res);
      res.status(429).render("too-many-requests", copy);
    }
  });
}
