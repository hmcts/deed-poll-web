/**
 * Derives the British Nationality Act 1981 section from facts the applicant can actually answer.
 *
 * Ported from the NestJS prototype's `src/journey/citizenship-derivation.service.ts`, which replaced
 * the captured `/ajnationalityact` section picker. Asking a member of the public to self-classify
 * under the Act is the highest-risk comprehension point in the service
 * (`.business_context/MoJ_forms/journey-map.md` §6), and the redesign acceptance criteria NAT-1..NAT-8
 * require the service to derive the section instead of offering it as a choice.
 *
 * ---
 *
 * THE DATE/PLACE → SECTION MAPPING BELOW IS NOT VALIDATED AND MUST NOT BE TREATED AS CORRECT.
 *
 * It is the prototype's mapping, carried across unchanged and gated on the legal review recorded in
 * `nationality-act-screen-redesign.md` §3, which states the mapping is unreviewed. It is ported so
 * the STRUCTURE — derive, show, explain, record provenance, allow "I don't know" — can be built and
 * tested; the rules themselves change when the review lands. Nothing here asserts the legal
 * outcome, and no test in this repo asserts that a given date and place yields the legally right
 * section. See `docs/plans/01-walking-skeleton.md` task 5.
 *
 * ---
 *
 * The result carries reason CODES rather than sentences: `/citizenshipsection`'s `en`/`cy` copy turns
 * them into the "how we worked this out" explanation, so a derived answer is explained in the
 * applicant's language. The prototype returned HTML strings from the service, which put
 * citizen-facing English inside a lib.
 *
 * <p>The prototype was `deed_poll_public_web/` in this repo until it was removed as served; it is in git
 * history, and `docs/plans/01-walking-skeleton.md` records what was ported from it and why.
 */
import type { Answers, JourneyState } from "./answer-store.js";
import { type CountryCategory, categoriseCountry } from "./countries.js";
import { isMinorJourney, minorDateOfBirth } from "./minor-journey.js";

/** "I don't know" — the answer that must never block an applicant (NAT-6, NAT-8). */
export const DONT_KNOW = "I don't know";

/** The Act commencement date: birth in the UK on or after this is the section 1(1) UK limb. */
const ACT_COMMENCEMENT = new Date(1983, 0, 1);

/** Birth in a territory or Commonwealth country on or after this is the other section 1(1) limb. */
const TERRITORY_THRESHOLD = new Date(2002, 4, 21);

/** Birth on or before this is the section 11(1) limb. */
const PRE_ACT_CUTOFF = new Date(1982, 11, 31);

/**
 * Derive the section, or report that it cannot be determined.
 *
 * Reads the whole answer set rather than a narrowed argument object so a page's `next()` can call it
 * without knowing which fields feed it — the minor journey supplies the date of birth from a
 * different field, which `subjectDateOfBirth` chooses.
 */
export function deriveCitizenshipSection(answers: Answers): DerivedSection {
  const place = single(answers, "placeofbirth_select_1");
  const category = categoriseCountry(place);

  // A naturalisation certificate settles it on its own, so it is asked first and short-circuits.
  if (single(answers, "naturalisation_radios_1") === "Yes") {
    return { section: "Section 6 (1)", provenance: "derived", category, basis: [{ code: "naturalisation" }] };
  }

  const dateOfBirth = subjectDateOfBirth(answers);
  if (!dateOfBirth) {
    return { section: null, provenance: "awaiting-caseworker", category, basis: [{ code: "no-date-of-birth" }] };
  }

  const sectionOne = deriveSectionOne(answers, category, place, dateOfBirth);
  if (sectionOne) return sectionOne;

  if (dateOfBirth <= PRE_ACT_CUTOFF && category !== "elsewhere") {
    const isBritishCitizen = single(answers, "britishcitizen_radios_1");
    if (isBritishCitizen === "Yes") {
      return {
        section: "Section 11 (1)",
        provenance: "derived",
        category,
        basis: [{ code: "place-of-birth", place }, { code: "date-of-birth", date: dateOfBirth }, { code: "is-british-citizen" }]
      };
    }
    if (isBritishCitizen === DONT_KNOW) {
      return { section: null, provenance: "awaiting-caseworker", category, basis: [{ code: "british-citizen-unknown" }] };
    }
  }

  if (category === "territory" || category === "commonwealth") {
    return {
      section: "Section 37 (1)",
      provenance: "derived",
      category,
      basis: [{ code: category === "territory" ? "born-in-territory" : "born-in-commonwealth", place }]
    };
  }

  // Nothing applied. WHY nothing applied is not one fact but three, and `/citizenshipsection` renders
  // the reason as the "how we worked this out" explanation (NAT-3), so a single catch-all code puts a
  // wrong explanation under a correct answer: `born-elsewhere` told an applicant born in England that
  // England "is not the UK, a British overseas territory or a Commonwealth country". Only a genuine
  // `elsewhere` birth reaches that sentence; a UK birth reaches this point because the limb for its
  // date answered "No", and which limb was asked is decided by the same two thresholds as above.
  if (category === "elsewhere") {
    return { section: null, provenance: "awaiting-caseworker", category, basis: [{ code: "born-elsewhere", place }] };
  }

  const failedLimb: DerivationReason = dateOfBirth >= ACT_COMMENCEMENT ? { code: "parent-was-not-british" } : { code: "is-not-british-citizen" };

  return { section: null, provenance: "awaiting-caseworker", category, basis: [failedLimb] };
}

/**
 * Bring an already-recorded section back into line with the answers it was derived from.
 *
 * The record is written when `/citizenshipsection` is SHOWN, because being shown it and continuing is
 * the moment a derived answer becomes part of the application (NAT-2). A check-answers change link
 * returns to the summary WITHOUT passing through that page, so an applicant who goes back and says they
 * do hold a naturalisation certificate — or changes England to Jamaica — otherwise leaves the previous
 * section on the summary and in the submitted application, labelled `derived`. A record that says how it
 * was arrived at while disagreeing with the answers it names is worse than no record (NAT-5).
 *
 * Does NOT create a record where there is none: an application whose section nobody has been shown must
 * stay blocked at `/citizenshipsection` rather than acquiring a section silently.
 */
export function refreshCitizenshipRecord(state: JourneyState): void {
  const recorded = state.citizenship;
  if (!recorded) return;

  // An applicant's own assertion is not a derivation and must not be overwritten by one — that is the
  // whole point of the provenance vocabulary. Unreached until the NAT-4 challenge route (plan 03).
  if (recorded.provenance === "applicant-asserted") return;

  const derived = deriveCitizenshipSection(state.answers);
  state.citizenship = { section: derived.section, provenance: derived.provenance };
}

/**
 * Would this place and date make the applicant a section 1(1) candidate?
 *
 * Exported because `/dateofbirth` branches on it: the parental-status question is asked only of
 * section 1(1) candidates (MIN-8), and a question that cannot change the outcome should not be
 * asked at all.
 */
export function isSectionOneCandidate(answers: Answers): boolean {
  const date = subjectDateOfBirth(answers);
  if (!date) return false;
  const category = categoriseCountry(single(answers, "placeofbirth_select_1"));

  return (category === "uk" && date >= ACT_COMMENCEMENT) || ((category === "territory" || category === "commonwealth") && date >= TERRITORY_THRESHOLD);
}

/** Would this place and date make the applicant a section 11(1) candidate? */
export function isSectionElevenCandidate(answers: Answers): boolean {
  const date = subjectDateOfBirth(answers);
  if (!date) return false;

  return date <= PRE_ACT_CUTOFF && categoriseCountry(single(answers, "placeofbirth_select_1")) !== "elsewhere";
}

/**
 * Where the citizenship chain goes once the place and date of birth are known.
 *
 * Ask only the question that can change the outcome. The parental-status and British-citizen
 * questions each decide a single limb, so asking both of everybody would put an unanswerable
 * question in front of most applicants (MIN-8). An applicant born outside every recognised category
 * reaches an explicit eligibility outcome rather than being carried on to a derivation that cannot
 * produce anything (MIN-9). Exported because the adult route reaches it from `/dateofbirth` and the
 * minor route, which already has the date, from `/placeofbirth`.
 */
export function afterBirthDetails(answers: Answers): string {
  if (isSectionOneCandidate(answers)) return "/parentstatusatbirth";
  if (isSectionElevenCandidate(answers)) return "/britishcitizen";
  if (categoriseCountry(single(answers, "placeofbirth_select_1")) === "elsewhere") return "/cannot-use-this-service";

  return "/citizenshipsection";
}

/**
 * The date of birth of the person whose name changes: the minor's on a Minor journey, otherwise the
 * applicant's.
 *
 * Chosen by journey type rather than by which field is present, because answers are kept when a
 * branch is abandoned: an applicant who started a minor application and switched to Adult would
 * otherwise have the minor's date derive the adult's section.
 */
export function subjectDateOfBirth(answers: Answers): Date | null {
  return isMinorJourney(answers) ? minorDateOfBirth(answers) : parseDateParts(answers.dateofbirth_date_1);
}

/**
 * A `date` composite as a Date, or null when it is absent or unusable.
 *
 * Round-trips the components so an impossible calendar date (31 February, which the Date
 * constructor rolls into March) is rejected rather than silently becoming a different date the
 * derivation would then read.
 */
export function parseDateParts(value: unknown): Date | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const parts = value as Record<string, unknown>;

  const day = datePart(parts.day);
  const month = datePart(parts.month);
  const year = datePart(parts.year);
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) return null;
  if (year < 1000) return null;

  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;

  return date;
}

function deriveSectionOne(answers: Answers, category: CountryCategory, place: string | undefined, dateOfBirth: Date): DerivedSection | undefined {
  const isSectionOneCandidate =
    (category === "uk" && dateOfBirth >= ACT_COMMENCEMENT) || ((category === "territory" || category === "commonwealth") && dateOfBirth >= TERRITORY_THRESHOLD);

  if (isSectionOneCandidate) {
    const parentStatus = single(answers, "parentstatusatbirth_radios_1");
    if (parentStatus === "Yes") {
      return {
        section: "Section 1 (1)",
        provenance: "derived",
        category,
        basis: [{ code: "place-of-birth", place }, { code: "date-of-birth", date: dateOfBirth }, { code: "parent-was-british" }]
      };
    }
    if (parentStatus === DONT_KNOW) {
      return { section: null, provenance: "awaiting-caseworker", category, basis: [{ code: "parent-status-unknown" }] };
    }
    // "No" falls through: an applicant who fails the section 1(1) parental test may still meet
    // another limb, so the caller continues with the remaining checks.
  }

  return undefined;
}

function datePart(value: unknown): number {
  if (typeof value !== "string" && typeof value !== "number") return Number.NaN;
  return Number(value);
}

function single(answers: Answers, field: string): string | undefined {
  const value = answers[field];
  return typeof value === "string" ? value : undefined;
}

/**
 * Where a recorded section came from. The fixed vocabulary agreed for NAT-5, which
 * `minor-journey-nationality-redesign.md` §"nationalitySectionProvenance" states in full — this type
 * must be exactly that list and nothing else, because a caseworker service on the other side reads
 * these strings.
 *
 * - `derived` — the service worked it out from the applicant's factual answers.
 * - `derived-confirmed` — derived, and the applicant then confirmed it. Declared, not yet produced:
 *   the confirmation step is plan 03's.
 * - `applicant-asserted` — the applicant supplied the section themselves. Reserved for the NAT-4
 *   challenge route ("this doesn't look right"), which is plan 03; nothing produces it yet, and it
 *   is declared here so the stored vocabulary does not change when that route arrives.
 * - `caseworker-determined` — a caseworker decided it. Never produced by this service; declared
 *   because the field is shared with the caseworker side, which does produce it.
 * - `awaiting-caseworker` — no section could be worked out. It must NOT block submission (NAT-6); a
 *   caseworker reviews the citizenship evidence instead.
 *
 * **This list previously carried `undetermined` in place of `awaiting-caseworker`**, which is what
 * NAT-5 was failing on: a term outside the agreed vocabulary is unreadable to whatever consumes it,
 * and `conformance-harness-plan.md` is explicit that an undetermined section is recorded as "an
 * explicit `awaiting-caseworker` marker ... never blank". Renamed rather than aliased, because two
 * spellings of one state is the ambiguity the fixed vocabulary exists to prevent.
 */
export type Provenance = "derived" | "derived-confirmed" | "applicant-asserted" | "caseworker-determined" | "awaiting-caseworker";

/**
 * One fact the derivation rests on, as a code the page's copy renders.
 *
 * `place` and `date` ride along on the codes that quote them back, so the explanation can name what
 * the applicant told us rather than only asserting a conclusion.
 */
export type DerivationReason =
  /** Quotes the country back. Carries NO date: a reason that carried both let the sentence for the
   * place render the date instead, which is a wrong explanation of a correct derivation. */
  | { code: "place-of-birth" | "born-in-territory" | "born-in-commonwealth" | "born-elsewhere"; place?: string }
  | { code: "date-of-birth"; date: Date }
  | {
      code:
        | "naturalisation"
        | "parent-was-british"
        | "parent-was-not-british"
        | "is-british-citizen"
        | "is-not-british-citizen"
        | "no-date-of-birth"
        | "parent-status-unknown"
        | "british-citizen-unknown";
    };

export interface DerivedSection {
  /** e.g. "Section 1 (1)", or null when undetermined. */
  section: string | null;
  provenance: Provenance;
  /** The category the place of birth fell into, so a page can branch on eligibility. */
  category: CountryCategory;
  basis: DerivationReason[];
}
