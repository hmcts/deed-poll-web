/**
 * Every page of the journey, in spec order (`.business_context/MoJ_forms/journey-map.md` §3).
 *
 * One list, so a page file resolves its definition by id and nothing else has to know how pages are
 * stored. An unknown id THROWS by name rather than rendering an empty page — a typo in a page file
 * must fail on the first request, not produce a form with no fields.
 *
 * Every journey of the spec is registered, the minor journey last
 * (`docs/plans/20261214-citizen-minor-journey.md`): 33 pages. `PageDefinition.next` returns a URL
 * path, not an id, so a branch may point at a page that is not a journey page: `/minorsmaritalstatus`
 * = Yes goes to `/apply-as-an-adult`, a controller page, and `journeyRoute` stops there, so that
 * journey can never reach payment.
 *
 * Seven pages here are NOT in the spec's §3 inventory — `/naturalisation`, `/placeofbirth`,
 * `/dateofbirth`, `/parentstatusatbirth`, `/britishcitizen`, `/citizenshipsection` and
 * `/cannot-use-this-service`. They replace the captured `/ajnationalityact`, which asked the
 * applicant to classify themselves under the British Nationality Act 1981 unaided. NAT-1 forbids
 * that, so `/ajnationalityact` is consciously not served and its parity row stays red; the
 * improvements suite owns what replaced it. See `docs/conformance.md`.
 *
 * Two more are not in the spec: `/courtconsideration` and `/courtconsiderationdocuments`, asked after
 * `/ajuploadsupporting` on both routes at the business's request
 * (`docs/plans/completed/20261218-citizen-court-consideration.md`).
 */
import { type PageDefinition, withDerivedFields } from "./page-definition.js";
import { additionalparentdetails } from "./pages/additionalparentdetails.js";
import { ajconsent } from "./pages/ajconsent.js";
import { ajcurrentstatus } from "./pages/ajcurrentstatus.js";
import { ajnationality } from "./pages/ajnationality.js";
import { ajnewname } from "./pages/ajnewname.js";
import { ajoldname } from "./pages/ajoldname.js";
import { ajuploadsupporting } from "./pages/ajuploadsupporting.js";
import { ajuploadsupportinginfo } from "./pages/ajuploadsupportinginfo.js";
import { ajyourself } from "./pages/ajyourself.js";
import { applicantsaddress } from "./pages/applicantsaddress.js";
import { britishcitizen } from "./pages/britishcitizen.js";
import { cannotusethisservice } from "./pages/cannot-use-this-service.js";
import { checkAnswers } from "./pages/check-answers.js";
import { citizenshipsection } from "./pages/citizenshipsection.js";
import { consentlettertolodgeonbehalfofanadult } from "./pages/consentlettertolodgeonbehalfofanadult.js";
import { contacttelephonenumber } from "./pages/contacttelephonenumber.js";
import { courtconsideration } from "./pages/courtconsideration.js";
import { courtconsiderationdocuments } from "./pages/courtconsiderationdocuments.js";
import { dateofbirth } from "./pages/dateofbirth.js";
import { journeytype } from "./pages/journeytype.js";
import { legalrepresentative } from "./pages/legalrepresentative.js";
import { minorsconsentletter } from "./pages/minorsconsentletter.js";
import { minorsdateofbirthandstatus } from "./pages/minorsdateofbirthandstatus.js";
import { minorsmaritalstatus } from "./pages/minorsmaritalstatus.js";
import { minorsnewname } from "./pages/minorsnewname.js";
import { minorsoldname } from "./pages/minorsoldname.js";
import { naturalisation } from "./pages/naturalisation.js";
import { onbehalfofminordeclaration } from "./pages/onbehalfofminordeclaration.js";
import { parentsdetails } from "./pages/parentsdetails.js";
import { parentstatusatbirth } from "./pages/parentstatusatbirth.js";
import { placeofbirth } from "./pages/placeofbirth.js";
import { submittersemailaddress } from "./pages/submittersemailaddress.js";
import { supportingDocumentsForMinor } from "./pages/supporting-documents-if-applying-to-change-the-name-of-a-minor.js";

const DEFINITIONS: readonly PageDefinition[] = [
  journeytype,
  ajyourself,
  consentlettertolodgeonbehalfofanadult,
  legalrepresentative,
  ajnewname,
  ajoldname,
  applicantsaddress,
  ajcurrentstatus,
  parentsdetails,
  additionalparentdetails,
  minorsnewname,
  minorsoldname,
  minorsmaritalstatus,
  minorsdateofbirthandstatus,
  minorsconsentletter,
  ajnationality,
  naturalisation,
  placeofbirth,
  dateofbirth,
  parentstatusatbirth,
  britishcitizen,
  citizenshipsection,
  cannotusethisservice,
  onbehalfofminordeclaration,
  ajuploadsupportinginfo,
  supportingDocumentsForMinor,
  ajuploadsupporting,
  courtconsideration,
  courtconsiderationdocuments,
  ajconsent,
  submittersemailaddress,
  contacttelephonenumber,
  checkAnswers
];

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

/** The page served at this URL path, or undefined when the registry has none (a branch may point at a page not yet built). */
export function pageForPath(path: string): PageDefinition | undefined {
  return PAGES.find((page) => page.path === path);
}
