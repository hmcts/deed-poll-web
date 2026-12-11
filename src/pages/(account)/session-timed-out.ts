/**
 * Where a session past its idle or absolute limit lands, after being ended here and at IDAM (ADR-0012). Public.
 *
 * Registered with IDAM as a post-logout address (idam-access-config#1095), which IDAM requires before it will return
 * the browser here.
 */
import type { Request, Response } from "express";
import { assertMirroredCopy } from "../../journey/page-copy.js";
import { IDLE_TIMEOUT_MINUTES } from "../../security/session.js";

const en = {
  title: "You have been signed out",
  body: `You were signed out because you had not done anything for ${IDLE_TIMEOUT_MINUTES} minutes, or you had been signed in for a long time.`,
  saved: "Your answers are saved. Sign in again to continue your application from the next question you have not answered.",
  link: "Sign in again"
};
// Mirrors en pending translation, as elsewhere.
const cy = { ...en };
assertMirroredCopy("session-timed-out", { en, cy });

export const GET = (_req: Request, res: Response) => {
  res.render("signed-out", { en, cy, loginPath: "/login" });
};
