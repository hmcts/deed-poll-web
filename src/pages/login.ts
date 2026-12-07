/**
 * Send the browser to IDAM to sign in, remembering where it was heading.
 *
 * Public, as it has to be: requiring a session to reach the page that creates one is a loop.
 */
import type { Request, Response } from "express";
import { signedInCitizen, startFlow } from "../auth/citizen-session.js";
import { beginLogin } from "../auth/idam.js";
import { readIdamSettings } from "../auth/idam-settings.js";
import { safeReturnTo } from "../auth/return-to.js";

export const GET = async (req: Request, res: Response) => {
  const returnTo = safeReturnTo(req.query.returnTo);
  if (signedInCitizen(req.session)) return res.redirect(returnTo);

  // `retry=1` is the callback restarting a sign-in it had no flow for; see `RESTART_STATE_SUFFIX`.
  const { authorizationUrl, flow } = await beginLogin(readIdamSettings(), returnTo, res.locals.locale, req.query.retry === "1");
  startFlow(req.session, flow);

  // Saved before redirecting: the callback may reach another pod, and without the PKCE verifier in the store
  // the code exchange there fails.
  req.session.save((error) => {
    if (error) {
      console.error("Could not save the session before sign-in");
      return res.status(500).render("errors/500");
    }
    res.redirect(authorizationUrl);
  });
};
