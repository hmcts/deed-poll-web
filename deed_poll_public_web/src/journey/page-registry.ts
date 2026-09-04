/**
 * The journey's 25 pages, in spec order (journey-map.md §3).
 *
 * The controller registers routes from this list, so adding a page is a matter of
 * transcribing its spec row. `page-registry.spec.ts` asserts the list matches the spec
 * inventory exactly — a page in the spec but missing here fails BY NAME rather than silently
 * shrinking what the conformance harness measures.
 */
import { PageDefinition, withDerivedFlags } from './page-definition';

import { JOURNEYTYPE_PAGE } from './pages/journeytype.page';
import {
  AJYOURSELF_PAGE,
  CONSENT_LETTER_PAGE,
  LEGAL_REPRESENTATIVE_PAGE,
} from './pages/adult-entry.pages';
import {
  AJCURRENTSTATUS_PAGE,
  AJNEWNAME_PAGE,
  AJOLDNAME_PAGE,
  APPLICANTS_ADDRESS_PAGE,
} from './pages/adult-details.pages';
import {
  ADDITIONALPARENTDETAILS_PAGE,
  PARENTSDETAILS_PAGE,
} from './pages/minor-parents.pages';
import {
  MINORSCONSENTLETTER_PAGE,
  MINORSDOB_PAGE,
  MINORSMARITALSTATUS_PAGE,
  MINORSNEWNAME_PAGE,
  MINORSOLDNAME_PAGE,
} from './pages/minor-details.pages';
import {
  AJNATIONALITY_PAGE,
  MINORSNATIONALITY_PAGE,
  AJNATIONALITYACT_PAGE,
  MINORSNATIONALITYACT_PAGE,
} from './pages/shared-nationality.pages';
import {
  NATURALISATION_PAGE,
  MINORSNATURALISATION_PAGE,
  PLACEOFBIRTH_PAGE,
  MINORSPLACEOFBIRTH_PAGE,
  DATEOFBIRTH_PAGE,
  PARENTSTATUSATBIRTH_PAGE,
  BRITISHCITIZEN_PAGE,
  CITIZENSHIPSECTION_PAGE,
  CANNOT_USE_SERVICE_PAGE,
} from './pages/citizenship-questions.pages';
import {
  ADULT_SUPPORTING_INFO_PAGE,
  AJCONSENT_PAGE,
  CHECK_ANSWERS_PAGE,
  CONTACT_NUMBER_PAGE,
  MINOR_SUPPORTING_INFO_PAGE,
  ONBEHALFOFMINORDECLARATION_PAGE,
  SUBMITTERS_EMAIL_PAGE,
  UPLOAD_SUPPORTING_PAGE,
} from './pages/shared-tail.pages';

export const PAGES: readonly PageDefinition[] = [
  // Entry
  JOURNEYTYPE_PAGE,
  AJYOURSELF_PAGE,
  // Adult — inserts for the on-behalf and legal-rep sub-branches
  CONSENT_LETTER_PAGE,
  LEGAL_REPRESENTATIVE_PAGE,
  // Adult — applicant details, shared by all three sub-branches
  AJNEWNAME_PAGE,
  AJOLDNAME_PAGE,
  APPLICANTS_ADDRESS_PAGE,
  AJCURRENTSTATUS_PAGE,
  // Minor
  PARENTSDETAILS_PAGE,
  ADDITIONALPARENTDETAILS_PAGE,
  MINORSNEWNAME_PAGE,
  MINORSOLDNAME_PAGE,
  MINORSMARITALSTATUS_PAGE,
  MINORSDOB_PAGE,
  MINORSCONSENTLETTER_PAGE,
  // Shared tail
  AJNATIONALITY_PAGE,
  MINORSNATIONALITY_PAGE,
  AJNATIONALITYACT_PAGE,
  MINORSNATIONALITYACT_PAGE,
  // Phase 5 redesign: derived citizenship questions
  NATURALISATION_PAGE,
  MINORSNATURALISATION_PAGE,
  PLACEOFBIRTH_PAGE,
  MINORSPLACEOFBIRTH_PAGE,
  DATEOFBIRTH_PAGE,
  PARENTSTATUSATBIRTH_PAGE,
  BRITISHCITIZEN_PAGE,
  CITIZENSHIPSECTION_PAGE,
  CANNOT_USE_SERVICE_PAGE,
  ONBEHALFOFMINORDECLARATION_PAGE,
  ADULT_SUPPORTING_INFO_PAGE,
  MINOR_SUPPORTING_INFO_PAGE,
  UPLOAD_SUPPORTING_PAGE,
  AJCONSENT_PAGE,
  SUBMITTERS_EMAIL_PAGE,
  CONTACT_NUMBER_PAGE,
  CHECK_ANSWERS_PAGE,
].map(withDerivedFlags);

const BY_SLUG = new Map(PAGES.map((p) => [p.slug, p]));

export function pageForSlug(slug: string): PageDefinition | undefined {
  return BY_SLUG.get(slug);
}
