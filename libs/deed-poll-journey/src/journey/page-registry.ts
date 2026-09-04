/**
 * Every page of the journey, in spec order (`.business_context/MoJ_forms/journey-map.md` §3).
 *
 * One list, so a page file resolves its definition by id and nothing else has to know how pages are
 * stored. An unknown id THROWS by name rather than rendering an empty page — a typo in a page file
 * must fail on the first request, not produce a form with no fields.
 *
 * Pages are transcribed into `./pages/` across plan 01 tasks 3–5, journey by journey. The registry
 * is deliberately allowed to be incomplete while that happens: `PageDefinition.next` returns a URL
 * path, not an id, so a branch may point at a page that does not exist yet and the redirect 404s
 * instead of throwing mid-submission.
 */
import { type PageDefinition, withDerivedFields } from "./page-definition.js";
import { ajcurrentstatus } from "./pages/ajcurrentstatus.js";
import { ajnewname } from "./pages/ajnewname.js";
import { ajoldname } from "./pages/ajoldname.js";
import { ajyourself } from "./pages/ajyourself.js";
import { applicantsaddress } from "./pages/applicantsaddress.js";
import { journeytype } from "./pages/journeytype.js";

const DEFINITIONS: readonly PageDefinition[] = [journeytype, ajyourself, ajnewname, ajoldname, applicantsaddress, ajcurrentstatus];

export const PAGES: readonly PageDefinition[] = DEFINITIONS.map(withDerivedFields);

const BY_ID = new Map(PAGES.map((page) => [page.id, page]));

/** The page with this id. Throws when there is none. */
export function pageForId(id: string): PageDefinition {
  const page = BY_ID.get(id);
  if (!page) {
    throw new Error(`Unknown journey page id "${id}". Known ids: ${[...BY_ID.keys()].join(", ") || "(none registered)"}`);
  }
  return page;
}
