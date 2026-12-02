/** Where a citizen lands after signing out, from IDAM or straight from `/logout`. Public. */
import type { Request, Response } from "express";
import { assertMirroredCopy } from "../../journey/page-copy.js";

const en = {
  title: "You have signed out",
  body: "You have signed out of the change your name by deed poll service.",
  link: "Sign in again"
};
// Mirrors en pending translation, as elsewhere.
const cy = { ...en };
assertMirroredCopy("signed-out", { en, cy });

export const GET = (_req: Request, res: Response) => {
  res.render("signed-out", { en, cy, loginPath: "/login" });
};
