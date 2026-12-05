/**
 * Sign out: end the session here first, then IDAM's (ADR-0012), then the public `/signed-out` page.
 *
 * A GET only shows a button that posts, as deed-poll-admin's does: a GET that signed people out could be fired by an
 * `<img>` on another site. The POST carries the CSRF token like every other form.
 */
import type { Request, Response } from "express";
import { endSession } from "../../auth/citizen-session.js";
import { endSessionUrl } from "../../auth/idam.js";
import { readIdamSettings } from "../../auth/idam-settings.js";
import { assertMirroredCopy } from "../../journey/page-copy.js";

const SIGNED_OUT_PATH = "/signed-out";

const en = {
  title: "Sign out",
  body: "Your answers are not saved when you sign out.",
  button: "Sign out"
};
// Mirrors en pending translation, as elsewhere.
const cy = { ...en };
assertMirroredCopy("logout", { en, cy });

export const GET = (_req: Request, res: Response) => {
  res.render("logout", { en, cy });
};

export const POST = async (req: Request, res: Response) => {
  const idToken = await endSession(req);
  // The browser's cache only: the cookie manager owns the cookies, and a cookie choice outlives a sign-out.
  res.set("Clear-Site-Data", '"cache"');
  const address = await endSessionUrl(readIdamSettings(), idToken, SIGNED_OUT_PATH);
  res.redirect(303, address ?? SIGNED_OUT_PATH);
};
