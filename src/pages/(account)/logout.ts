/**
 * Sign out. The header's "Sign out" is a form that posts here; the GET is only a button that posts, for a citizen who
 * typed the address. The POST carries the CSRF token like every other form.
 */
import type { Request, Response } from "express";
import { signOut } from "../../auth/sign-out.js";
import { assertMirroredCopy } from "../../journey/page-copy.js";

const en = {
  title: "Sign out",
  body: "Your answers are saved. To continue your application, sign in again.",
  button: "Sign out"
};
// Mirrors en pending translation, as elsewhere.
const cy = { ...en };
assertMirroredCopy("logout", { en, cy });

export const GET = (_req: Request, res: Response) => {
  res.render("logout", { en, cy });
};

export const POST = signOut;
