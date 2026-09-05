/**
 * `/check-answers` — the summary the applicant confirms before the application is sent
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * A page with no fields: what it shows is every answer already given, assembled by
 * `../check-answers.ts`, and what its POST does is submit rather than store an answer. It is
 * registered here anyway so it resolves its title, its back link and its Welsh through the same path
 * as every other page, and so `next()` names where a submitted application goes.
 *
 * The captured page POSTs to `/reserved/submissions` rather than to its own slug — the only page in
 * the service that does. That is a MoJ Forms runner detail, not a requirement: posting to its own path
 * keeps the route table honest and the harness reads the response, not the action attribute.
 */
import { FEE_PATH } from "../journey-paths.js";
import type { PageDefinition } from "../page-definition.js";

export const checkAnswers: PageDefinition = {
  id: "check-answers",
  path: "/check-answers",
  backLink: "/contacttelephonenumber",
  fields: [],
  // A submitted application is unpaid, so the fee page is next. Nothing routes past it until the
  // API reports the payment succeeded — see plan 01 tasks 8 and 9.
  next: () => FEE_PATH
};
