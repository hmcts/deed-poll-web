/**
 * Sign out: end the session here first, then IDAM's (ADR-0012), then the public `/signed-out` page.
 *
 * Shared by `/logout` and a journey page's "Save and sign out", which saves the page first. Only ever a POST's
 * response: a GET that signed people out could be fired by an `<img>` on another site.
 */
import type { Request, Response } from "express";
import { recordSecurityEvent } from "../security/security-event.js";
import { endSession } from "./citizen-session.js";
import { endSessionUrl } from "./idam.js";
import { readIdamSettings } from "./idam-settings.js";

const SIGNED_OUT_PATH = "/signed-out";

export async function signOut(req: Request, res: Response): Promise<void> {
  const idToken = await endSession(req);
  recordSecurityEvent({ name: "sign-out", reason: "requested" }, req.route?.path);
  // The browser's cache only: the cookie manager owns the cookies, and a cookie choice outlives a sign-out.
  res.set("Clear-Site-Data", '"cache"');
  const address = await endSessionUrl(readIdamSettings(), idToken, SIGNED_OUT_PATH);
  res.redirect(303, address ?? SIGNED_OUT_PATH);
}
