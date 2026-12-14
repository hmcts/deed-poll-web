# Plan: the citizen minor journey, web half (phase 2)

## Overview

Status: built (Tasks 0–9); waiting on the api plan's deploy to AAT and demo before merge. **Do not merge until deed-poll-api's minor-journey plan (written in parallel, see
"Dependencies") is deployed to AAT and demo.**

`/journeytype` → **Minor** already routes to `/parentsdetails`, which does not exist, so the minor journey ends on page
not found. Phase 1 (`docs/plans/completed/20261213-representative-branches.md`) built the two adult representative
branches; this plan is phase 2 and builds the minor journey (`.business_context/MoJ_forms/journey-map.md` §5) end to
end. The route it builds:

```
/journeytype (Minor)
  → /parentsdetails
  → [/additionalparentdetails]              only when parentsdetails_radios_1 = Yes
  → /minorsnewname → /minorsoldname
  → /minorsmaritalstatus                    Yes → /apply-as-an-adult (exit, new page)
  → /minorsdateofbirthandstatus             date of birth only
  → [/minorsconsentletter]                  only when the minor is 16 or 17 today, derived from the date
  → /ajnationality → /naturalisation → (/placeofbirth → [/parentstatusatbirth | /cannot-use-this-service])
  → /citizenshipsection                     (already routes Minor onward)
  → /onbehalfofminordeclaration
  → /supporting-documents-if-applying-to-change-the-name-of-a-minor
  → /ajuploadsupporting → /ajconsent → /submittersemailaddress → /contacttelephonenumber → /check-answers
```

The minor never sees `/ajyourself`, `/consentlettertolodgeonbehalfofanadult`, `/legalrepresentative`, `/ajnewname`,
`/ajoldname`, `/applicantsaddress`, `/ajcurrentstatus`, `/dateofbirth`, `/britishcitizen` or `/ajuploadsupportinginfo`.

Groundwork already on master, which this plan builds on rather than redoes:

- `libs/deed-poll-journey/src/journey/pages/journeytype.ts` routes Minor to `/parentsdetails`.
- `libs/deed-poll-journey/src/journey/citizenship-derivation.ts` reads `minorsdateofbirthandstatus_date_1 ??
  dateofbirth_date_1` (three places). Task 1 replaces that with a choice by journey type (see decision 6).
- `libs/deed-poll-journey/src/journey/pages/citizenshipsection.ts` routes Minor to `/onbehalfofminordeclaration`.
- `src/pages/(journey)/check-answers.ts` already labels `onbehalfofminordeclaration_checkboxes_1` (D9).

**The upload evidence gate stays exactly as it is** (`docs/plans/completed/20261213-upload-evidence-gate.md`;
`submissionBlocker`, `unstoredEvidencePage`, `onRouteUploads` in `libs/deed-poll-journey/src/journey/check-answers.ts`).
All three walk `journeyRoute`, so `/minorsconsentletter` is on the route, and its files are on-route evidence, exactly
when the date of birth makes the minor 16 or 17. Routing is the only place that rule lives. Do not special-case the
field in the gate, and do not weaken or bypass the gate. Files stored before evidence uploads (5b) still work as they
do on the adult route: each file goes to the api as it is attached.

## Context

| What | Where |
|---|---|
| The spec | `.business_context/MoJ_forms/journey-map.md` §5 (Journey B, page specs §5.1), §6 (shared pages, the minor supporting-documents page, "Full CYA row order — minor journey"), §7 (defects D2, D4, D6, D8, D9; open questions 2–5); `.business_context/MoJ_forms/minor-journey-nationality-redesign.md` (§3 subject is the minor, §4.1 relabel copy, §4.3 evidence line, §8 derive 16-or-17); captured pages under `.business_context/MoJ_forms/minor-journey/` (`Step_2_…`, `Step_2a_…`, `Step_3_…` … `Step_15_CYA.html`) |
| Rules | `CLAUDE.md`; `.claude/rules/frontend.md` ("Journey Pages"); `.claude/rules/testing.md`; `.claude/rules/e2e-testing.md` |
| Template plans | `docs/plans/completed/20261213-representative-branches.md` (phase 1), `docs/plans/completed/20261214-citizen-5b-web-evidence-uploads.md`, `docs/plans/completed/20261213-upload-evidence-gate.md` |
| Page pattern | definition `libs/deed-poll-journey/src/journey/pages/<id>.ts`, registry `page-registry.ts` (`DEFINITIONS`, spec order) and `page-registry.test.ts`, route `src/pages/(journey)/<id>.ts` (en/cy + `createJourneyPage`), template `<id>.njk`, co-located tests; `src/journey/journey-templates.test.ts` lists every compiled template |
| Examples to copy | multi-field page with h1 and intro: `legalrepresentative.ts`/`.njk`; address field: `applicantsaddress.ts` and the `legalrepresentative_address_1` copy (Welsh part labels and errors already exist); name pages: `ajnewname.ts`, `ajoldname.ts`; date field: `dateofbirth.ts`; declaration checkbox: `ajconsent.ts` (`AJCONSENT_DECLARATION`); content page: `ajuploadsupportinginfo.ts`/`.njk`; upload page: `consentlettertolodgeonbehalfofanadult.ts`/`.njk` with `uploadPage(FIELD)` from `src/journey/upload-page.ts` and `upload-file-list.njk`/`upload-button.njk`; controller-pattern page with a POST to `/start-again`: `src/pages/(errors)/session-expired.njk`, `src/pages/(payment)/confirmation.ts` |
| Citizenship chain | `pages/ajnationality.ts` → `naturalisation.ts` → `placeofbirth.ts` → `dateofbirth.ts` (`nextFrom`) → `parentstatusatbirth.ts` / `britishcitizen.ts` / `cannot-use-this-service.ts` → `citizenshipsection.ts`; `citizenship-derivation.ts` (`deriveCitizenshipSection`, `isSectionOneCandidate`, `isSectionElevenCandidate`, `refreshCitizenshipRecord`); route copy in `src/pages/(journey)/{ajnationality,naturalisation,placeofbirth,parentstatusatbirth,cannot-use-this-service,citizenshipsection}.ts` |
| Copy mechanism | `src/journey/page-copy.ts` (`assertMirroredCopy`, `localeCopy`), `src/journey/journey-page.ts` (`createJourneyPage`, `localiseFor`, `JourneyPageOptions`), `libs/deed-poll-journey/src/journey/page-definition.ts` (`localisePage`, `PageCopy`, `FieldErrorCopy`, `DateErrorCopy`) |
| Validation | `libs/deed-poll-journey/src/journey/page-validation.ts` (`dateSchema`, `dateProblem`, `DERIVED_DATE_MESSAGES`) |
| Back links | `libs/deed-poll-journey/src/journey/engine.ts` `getPreviousPage` / `routePredecessor` (route walk first, then trail, then `backLink`) |
| Summary, gate, payment | `libs/deed-poll-journey/src/journey/check-answers.ts` (`journeyRoute`, `answerGroups`, `onRouteAnswers`, `onRouteUploads`, `submissionBlocker`, `unstoredEvidencePage`); `src/pages/(journey)/check-answers.ts` (`rows`, `sections`, `blockers`); `src/payment/pay-for-application.ts` (`dropOffRouteAnswers`, `dropOffRouteFiles`: abandoned-branch answers and files are cleared at the api before payment start) |
| Resume | `libs/deed-poll-journey/src/journey/resume.ts` (`nextUnansweredPath`) |
| Start again | `src/pages/(journey)/start-again.ts`, `src/dashboard/dashboard-paths.ts` (`KEEP_OPEN_DRAFT`, `HOLDS_PAYMENT_PATH`), `src/auth/citizen-session.ts` (`startAfresh`), `libs/deed-poll-journey/src/journey/journey-paths.ts` |
| Adapter, spec, mock | `libs/deed-poll-api-client/openapi.yaml` (upload `field` enum, ~line 368), `src/api/contract.test.ts` (asserts that enum, ~line 133), `src/mock/server.ts` (`DOCUMENT_FIELDS`, `titleOf`, `NEW_NAME_FIELDS`), `src/mock/fixtures.ts`, `src/mock/server.test.ts` |
| e2e | `e2e-tests/tests/deed-poll/walk-journey.ts`, `adult-on-behalf.spec.ts`, `adult-legal-rep.spec.ts`, `mock-api.ts`, `accessibility.ts` |
| Conformance | `docs/conformance.md` ("Deliberate divergences from the spec"); `test/conformance/` (do **not** edit the harness); rows this plan moves: `P-9`..`P-15`, `P-18`, `P-20` and their `h`/`F-`/`C-` rows, `E6`, `E7`, `E8`, `E9`, `E10`, `E11`, `J-minor`, `D2`, `D4`, `D6`, `D9`, `MIN-1`..`MIN-9`, `I-4`, `I-5` |
| Welsh placeholders | `// TODO(welsh)` with the English text (convention since #132, e.g. `src/pages/(journey)/consentlettertolodgeonbehalfofanadult.ts`), listed in `docs/external-dependencies.md` under a "Welsh strings awaiting translation" table (5b's is the model) |

Read `CLAUDE.md` and `.claude/rules/frontend.md` first.

## Dependencies

**deed-poll-api's minor-journey plan, written in parallel** (`.context/deed-poll-plans/api-20261214-citizen-minor-journey.md`; phase 1's twin
was `.context/deed-poll-plans/api-20261213-citizen-representative-branches.md`). Today
`CitizenAnswerMapping.java` says "Minor is refused: the minor journey is not built", and `EvidenceField` holds only
`ajuploadsupporting_multiupload_1` and `consentlettertolodgeonbehalfofanadult_multiupload_1`. That plan makes submit
and payment start accept a Minor draft, derives the minor's age from the date of birth, requires
`minorsconsentletter_multiupload_1` for a 16- or 17-year-old, refuses a married minor, and adds
`minorsconsentletter_multiupload_1` to `EvidenceField` so the upload route accepts it.

**This web PR must not merge until that api change is deployed to AAT and demo** (as phase 1 waited). Without it a minor would
be refused at upload ("not available") on `/minorsconsentletter`, or pass every page and be refused at payment start.

The field names the api must expect for a Minor draft (all from `journey-map.md` §5.1/§6; the web sends exactly these,
and `dropOffRouteAnswers` clears anything off the route before payment starts):

| Page | Field | Shape / values | Required |
|---|---|---|---|
| `/journeytype` | `journeytype_radios_1` | `"Minor"` | yes |
| `/parentsdetails` | `parentsdetails_text_5` (forenames), `parentsdetails_text_6` (middle names), `parentsdetails_text_4` (surname), `parentsdetails_text_2` (relationship to the minor, free text) | strings, ≤100 | 5, 4, 2 yes; 6 optional |
| | `parentsdetails_address_1` | address parts `address_line_one`, `address_line_two`, `city`, `county`, `postcode`, `country` (the `ADDRESS_PARTS` rule: line one, city, postcode, country required; UK postcode shape) | yes |
| | `parentsdetails_radios_1` | `"Yes"` / `"No"` (more than one person with parental responsibility) | yes |
| `/additionalparentdetails` | `additionalparentdetails_text_1` (forenames), `_text_2` (middle names), `_text_3` (surname), `_text_4` (relationship) | strings, ≤100 | only when `parentsdetails_radios_1` = `"Yes"`; 1, 3, 4 required, 2 optional; absent otherwise |
| `/minorsnewname` | `minorsnewname_text_1`, `_text_2`, `_text_3` | strings, ≤100 | 1, 3 yes; 2 optional |
| `/minorsoldname` | `minorsoldname_text_1`, `_text_2`, `_text_3` | strings, ≤100 | 1, 3 yes; 2 optional |
| `/minorsmaritalstatus` | `minorsmaritalstatus_radios_1` | `"No"` on any submitted draft; `"Yes"` must be refused | yes |
| `/minorsdateofbirthandstatus` | `minorsdateofbirthandstatus_date_1` | `{ day, month, year }` strings; a real past date; the minor under 18 today | yes |
| | ~~`minorsdateofbirthandstatus_number_1`~~, ~~`minorsdateofbirthandstatus_radios_1`~~ | **never sent** (decision 5) | — |
| `/minorsconsentletter` | `minorsconsentletter_multiupload_1` | an upload field: the draft's own documents under this field, as for the other two | at least one file when the minor is 16 or 17 today; none otherwise (the web deletes off-route files before payment) |
| citizenship | `ajnationality_radios_1`, `naturalisation_radios_1`, `placeofbirth_select_1`, `parentstatusatbirth_radios_1` (only for a section 1(1) candidate), and the draft's `citizenship` record | as on the adult route | as on the adult route |
| | ~~`dateofbirth_date_1`~~, ~~`britishcitizen_radios_1`~~ | never on the minor route (decision 6) | — |
| `/onbehalfofminordeclaration` | `onbehalfofminordeclaration_checkboxes_1` | a **list** holding exactly `"By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements."` (stored as a list by `listCheckboxes`, as `ajconsent_checkboxes_1` is) | yes |
| shared tail | `ajuploadsupporting_multiupload_1` (files), `ajconsent_checkboxes_1`, `submittersemailaddress_email_1`, `contacttelephonenumber_number_1` | as on the adult route | yes |

Fields the api should refuse on a Minor draft (adult-only): `ajyourself_radios_1`, `legalrepresentative_*`,
`ajnewname_*`, `ajoldname_*`, `applicantsaddress_address_1`, `ajcurrentstatus_radios_1`, and files under
`consentlettertolodgeonbehalfofanadult_multiupload_1`.

The age rule must be the same on both sides: age on today's **Europe/London** calendar date, a birthday reached on the
day itself, a 29 February birthday reached on 1 March in a non-leap year (decision 5).

## Decisions (implement these, do not revisit)

Steve settled 1–4 on 2026-12-14, and the defaults in 7–10 (one additional parent, the submitter, the shared tail, the
consent letter as an api upload). The rest follow from those and from the code.

1. **A married minor exits to a new page, `/apply-as-an-adult`.** `/minorsmaritalstatus` = Yes routes there (constant
   `APPLY_AS_ADULT_PATH` in `journey-paths.ts`). The page says the application has to be made as an adult application,
   that starting one deletes the answers given so far, and offers one action, **"Start an adult application"**: a
   `<form method="post" action="/start-again">` carrying `{% include "csrf-token.njk" %}` and **no** `_keepDraft` field.
   `/start-again`'s existing signed-in branch then **deletes the open draft at the api** (its answers and, by the api's
   draft delete, its stored files), gives the citizen a fresh session id that carries only the sign-in (`startAfresh`),
   and redirects 303 to `/journeytype`. Nothing from the minor answers carries over: there is no prefill and no copy of
   any answer. The existing edge cases stay as `start-again.ts` has them: a draft holding a payment is kept and the
   citizen lands on `/applications?notDeleted=holds-payment`; any other failed delete shows the draft-failure page and
   keeps the journey. The page is not a captured page, so its copy is new; `en` is written here, `cy` mirrors it with
   English placeholders marked `// TODO(welsh)` (the #132 convention).
   - It is a **one-off controller page**, not a journey page: `src/pages/(journey)/apply-as-an-adult.ts` (GET only;
     `en`/`cy` checked by `assertMirroredCopy` at load, picked by `localeCopy`) and `apply-as-an-adult.njk`. Its Back
     link is the constant `/minorsmaritalstatus`. It is not in `page-registry.ts`, so `journeyRoute` treats it as an
     unregistered path: a journey whose answers lead there is **incomplete at `/apply-as-an-adult`** and can never
     reach payment, which is the intended outcome. It is gated by `require-citizen` by default (not on the allowlist).
   - `resume.ts`: a resumed draft whose route reaches `/apply-as-an-adult` lands there rather than on `/journeytype`
     (`nextUnansweredPath` returns the path when it is `APPLY_AS_ADULT_PATH`).
2. **The minor's age is the date of birth only.** `/minorsdateofbirthandstatus` has one field,
   `minorsdateofbirthandstatus_date_1` (`date`, required, `mustBePast: true`, new `youngerThanYears: 18`). The captured
   age-in-years number (`_number_1`) and "Is the minor aged 16 or 17?" radio (`_radios_1`) are **not built**. Whether
   the minor is 16 or 17 is derived from the date (today, decision 5) and decides `/minorsconsentletter`. This is a
   fixed spec defect, recorded in `docs/conformance.md` (Task 9): the captured page asks three overlapping age
   questions, self-declares the one that gates a legal step, and enforces only `maximum: 17` on the age field
   (`journey-map.md` §5.1 and §7 open question 4; `minor-journey-nationality-redesign.md` §8).
3. **Nationality uses the adult derivation pages, fed by the minor's date of birth, with minor copy** (spec defect D6).
   `/ajnationality`, `/naturalisation`, `/placeofbirth`, `/parentstatusatbirth`, `/cannot-use-this-service`,
   `/citizenshipsection` and `/check-answers` each carry a **minor copy override** chosen when
   `journeytype_radios_1` is `"Minor"`. No page is forked and no slug is added (`/minorsnationality` is not built).
   The mechanism, the simplest that keeps `assertMirroredCopy`'s guarantee:
   - `JourneyPageOptions` gains `minorCopy?: LocalisedCopy<CopyOverride<C>>`, a deep-partial of the page's own copy
     (`CopyOverride<T>`: functions and arrays replace whole; objects are partial per key).
   - `createJourneyPage` checks it at module load: `assertMirroredCopy(\`${id} (minor)\`, minorCopy)`, plus a new
     `assertOverridesBase(id, copy.en, minorCopy.en)` in `page-copy.ts` that throws when an override names a path the
     base copy does not have (so a typo or a renamed field fails on boot, not by silently showing adult copy).
   - A new `withOverride(base, override)` in `page-copy.ts` deep-merges plain objects and replaces leaves.
   - `createJourneyPage` resolves the copy **after `openDraft`** (the answers are only in the journey state once the
     draft is read): `copyFor(copy, options, state)` returns the merged `{ en, cy }` when
     `isMinorJourney(state.answers)`, else the base; `localiseFor` then runs on that. In the POST, the early
     `openDraft`-failure path keeps the base copy (there are no answers to choose by); everything after a successful
     `openDraft`, including `options.post` and `options.view`, gets the chosen copy. Option `text` overrides keep the
     option **values** unchanged (they are spec values).
   - `/britishcitizen` gets no minor copy: a minor's date of birth can never be on or before 31 December 1982, so it is
     unreachable on the minor route (Task 5 proves that with a test).
4. **The court order for a non-consenting parent and the Gazette non-publication request stay guidance lines** on the
   minor supporting-documents page only, as captured. No new question (D8 stays as it is).
5. **Age rules.** In a new `libs/deed-poll-journey/src/journey/minor-journey.ts`: `isMinorJourney(answers)`,
   `minorDateOfBirth(answers)`, `ageOn(dateOfBirth, today)` (completed years; a birthday counts on the day; built with
   `new Date(y, m, d)` arithmetic so 29 February rolls to 1 March) and `isSixteenOrSeventeen(answers, today)`. "Today"
   is the **Europe/London** calendar date (`londonToday()`, via `Intl.DateTimeFormat("en-GB", { timeZone:
   "Europe/London" })`), not the pod's UTC clock, so a birthday does not flip an hour late in summer. The same `today`
   drives the `youngerThanYears` rule. The rule is evaluated whenever the route is walked, so a minor who turns 16
   between answering and check your answers is shown `/minorsconsentletter` as the question still owed.
6. **The citizenship chain for a minor skips `/dateofbirth`.** `placeofbirth.next`: Minor → `afterBirthDetails(answers)`,
   adult → `/dateofbirth`. `afterBirthDetails` is `dateofbirth.ts`'s current `nextFrom`, moved to
   `citizenship-derivation.ts` and exported; `dateofbirth.next` calls it, so the adult route is unchanged. Every read of
   the date of birth in the derivation goes through one `subjectDateOfBirth(answers)`: the minor's field when
   `isMinorJourney`, otherwise `dateofbirth_date_1`. The `??` fallback goes, because answers are kept when a branch is
   abandoned: a citizen who started a minor application and switched `/journeytype` to Adult would otherwise have the
   minor's date of birth derive the adult's section.
7. **One additional parent, no add-another loop** (`journey-map.md` §5.1). `/additionalparentdetails` takes no address.
   Labels are the captured ones with the double space after "Additional" removed (D4).
8. **The person with parental responsibility is the submitter.** No submitter-role question; the confirmation email
   still goes to `submittersemailaddress_email_1`. One fee for every application.
9. **The shared tail is reused unchanged**: `/ajuploadsupporting`, `/ajconsent`, `/submittersemailaddress`,
   `/contacttelephonenumber`, `/check-answers`. `/ajuploadsupporting`'s Back link comes from the route walk
   (`routePredecessor`): the minor supporting-documents page on the minor route, `/ajuploadsupportinginfo` on the
   adult. Only its comment and a test change.
10. **`/minorsconsentletter` is an upload page**: `minorsconsentletter_multiupload_1`, `multiupload`, required,
    `uploadPage("minorsconsentletter_multiupload_1")`, uploading to the api like the other two fields. Its accepted types
    are the api's five (5b decision 4), **not** the spec's extra `text/rtf`. Body copy transcribed from the spec and the
    captured `Step_7a_over-16-minors-consent.html`, with `/consentlettertolodgeonbehalfofanadult`'s label, limits,
    refusals and format line (and their Welsh). The upload `field` enum in `openapi.yaml`, the contract test and the
    mock's `DOCUMENT_FIELDS` add it.
11. **`/onbehalfofminordeclaration`**: one `checkboxes` field, one option whose value is the captured sentence
    (exported as `ONBEHALFOFMINOR_DECLARATION`, as `AJCONSENT_DECLARATION` is). Heading "Make a declaration on behalf of
    the minor"; the four statements above the checkbox verbatim (they are the legal substance); legend "Declaration".
    `backLink: "/citizenshipsection"` (the fallback; the spec's `/ajnationalityact` is not served).
12. **The minor supporting-documents page** is a content page, id and slug
    `supporting-documents-if-applying-to-change-the-name-of-a-minor`, `next: () => "/ajuploadsupporting"`,
    `backLink: "/onbehalfofminordeclaration"`. Copy as captured (`Step_10_supporting-documentation.html`, `journey-map.md`
    §6), two h2 sections, translations and privacy lines, with two changes: the intro says "the minor's supporting
    documents" rather than "the applicant's" (D6), and the Supporting documents list gains the redesign's citizenship
    evidence item (`minor-journey-nationality-redesign.md` §4.3, MIN-5), verbatim from there.
13. **Check your answers.** Rows follow the route, so the order is the spec's "Full CYA row order — minor journey" by
    construction: journey type, the six `/parentsdetails` rows, the four `/additionalparentdetails` rows when on route,
    minor's new name (3), old name (3), marital status (1), date of birth (1, not 3: decision 2), the consent letter (1)
    when on route, nationality (1), the derivation rows (certificate, country of birth, parent's status when on route,
    the derived section, which replace `/ajnationalityact`'s two), the minor's declaration, supporting documents, the
    truth declaration, email, contact number. Labels are the captured summary's (`Step_15_CYA.html`): "Forenames",
    "Middle names (optional)", "Surname", "What is your relationship to the minor?", "Address", "Is there more than one
    person with parental responsibility?", "Minor's new forenames" … "Minor's marital status", "Minor's date of birth";
    new: "Additional parent or guardian's forenames"/"…middle names (optional)"/"…surname", "What is their relationship
    to the minor?", "Minor's letter of consent". Section headings as captured: `parentsdetails` "Name of person with
    parental responsibility", `minorsnewname` "Minor's new name in full", `minorsoldname` "Minor's old name in full",
    `minorsdateofbirthandstatus` "Minor's date of birth", `onbehalfofminordeclaration` "Make a declaration on behalf of
    the minor"; plus `additionalparentdetails` "Additional parent or guardian" (the capture has no such rows). The
    shared rows that name the applicant get minor overrides (decision 3): `ajnationality_radios_1` "Minor's
    nationality", `naturalisation_radios_1` "Minor's certificate of naturalisation or registration",
    `placeofbirth_select_1` "Minor's country of birth", `parentstatusatbirth_radios_1` "Parent's status when the minor
    was born", `sections.ajnationality` "Minor's nationality", and `blockers["no-citizenship-section"]` saying "applies
    to the minor". Change links work as today (`?change=1`).
14. **Branch-irrelevant answers are not deleted, exactly as phase 1 left them.** `journeyRoute` decides what is on the
    summary, `onRouteAnswers`/`onRouteUploads` what is sent, and `dropOffRouteAnswers`/`dropOffRouteFiles`
    (`pay-for-application.ts`) clear the rest at the api before payment starts. Switching `/journeytype`, answering
    `parentsdetails_radios_1` No after Yes, or a date of birth that stops being 16/17 changes the route and nothing else.
    No new clearing code.
15. **Welsh.** Every new `cy` mirrors `en`. Strings reused verbatim from an existing page carry that page's Welsh
    (address part labels and errors from `/legalrepresentative`, the upload strings from
    `/consentlettertolodgeonbehalfofanadult`, Yes/No, "Declaration", the date part labels). Every new string is the
    English text marked `// TODO(welsh)`, including every minor copy override, and is listed in a new
    `docs/external-dependencies.md` table "Welsh strings awaiting translation (minor journey)".
16. **The api's refusals need no new page.** A 400 at payment start (a married minor, a minor now 18, a missing consent
    letter the web somehow allowed) renders check your answers' existing `failures.validation` copy and does not
    redirect, as phase 1 decision 10 set up. The api's upload refusals map as 5b decision 5 does.
17. **The harness is not edited.** Departures are recorded in `docs/conformance.md`, as `/ajnationalityact` and D9/D10
    are.

## Out of scope

Forking the nationality pages (`/minorsnationality`), `nationalitySubject` (MIN-6) and a case-state endpoint;
an add-another loop for parents; a consent question for the second parent; a Gazette question; the submitter's marital
status (D8); translating the Welsh; any change to the adult routes beyond decision 6's date choice and the copy
mechanism; the api half; the dashboard beyond what the mock shows.

## Development Approach

- One task at a time, in order. Commit after each, with a message naming the task.
- **Builds and tests run in the foreground only**, one at a time. Never start a build or test in the background and
  never run two at once: overlapping turbo builds have broken earlier runs.
- **Do not run `yarn dev` or `docker compose`** in the shared devcontainer (`yarn dev` starts docker compose, which
  collides with the sister repo's Redis on 6379). Start no long-running server except as Task 8 describes, and stop only
  the servers you started.
- Run `yarn` commands from the repository root; Biome runs at the root and over the whole tree.
- Never log an answer, a token, a `uid`, an email address, a name, a date of birth or a filename.
- Test names: `should [behaviour] when [condition]`; Arrange-Act-Assert; mock `@hmcts/deed-poll-api-client` by its bare
  specifier and test both arms (`.claude/rules/testing.md`). Time-dependent tests fix the clock with
  `vi.useFakeTimers()`/`vi.setSystemTime()`.
- After each task, add a **`Done as:`** note under it recording what differed from the plan, every `// TODO(welsh)`
  placeholder added, and any test count change.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn install --immutable
yarn lint
yarn build
yarn test
yarn test:conformance:spec
git diff --check
```

`yarn test` transpiles without type-checking, so `yarn build` is the type check. `yarn test:conformance:spec` must
report 13/13 (this plan does not edit `.business_context/`). If `yarn test` fails in a file this plan did not touch,
re-run once with `yarn test:force` before treating it as real, and record it if it persists. Test counts must not drop:
record before (Task 0) and after in the Done-as notes. `yarn test:e2e` and the other conformance suites need running
servers; they are run by hand at Task 8 and Task 9, not as validation commands.

## Implementation Steps

### Task 0: Baseline
- [x] On a fresh worktree of `origin/master`, run every validation command and record that each is green and the
  `yarn test` counts. If any is red, stop and report it: a plan must not start from red.

Done as: run on this worktree (`plan/citizen-minor-journey-web`, `origin/master` 7f942d5 plus the plan commit only, so
the code is `origin/master`'s). All six validation commands green: `yarn install --immutable`, `yarn lint`, `yarn build`,
`yarn test`, `yarn test:conformance:spec` (13/13), `git diff --check`. Baseline `yarn test` counts: web 1174 (91 files),
deed-poll-journey 352 (32), deed-poll-api-client 249 (3), express-govuk-starter 145 (13), cloud-native-platform 143 (12),
simple-router 43 (4), express-session-postgres 40 (2), express-session-redis 7 (1) — 2153 in all.

### Task 1: Minor helpers, the under-18 rule, and the derivation's date of birth
- [x] `libs/deed-poll-journey/src/journey/minor-journey.ts` (decision 5): `MINOR_JOURNEY` (`"Minor"`),
  `isMinorJourney`, `minorDateOfBirth`, `ageOn`, `londonToday`, `isSixteenOrSeventeen`. Export from `src/index.ts`.
  `journeytype.ts` and `citizenshipsection.ts` use `isMinorJourney` instead of their literal comparison.
- [x] `page-definition.ts`: `FieldDefinition.youngerThanYears?: number`; `DateErrorCopy.tooOld?: string`.
- [x] `page-validation.ts`: `dateProblem` returns `"too-old"` when `youngerThanYears` is set and `ageOn(date,
  londonToday()) >= youngerThanYears`; `DateProblem` gains it; `DERIVED_DATE_MESSAGES.tooOld` is the English fallback;
  `dateSchema` passes the field. Rewrite the "Deliberately does NOT cross-check against a separate age field" comment:
  there is no age field now (decision 2).
- [x] `citizenship-derivation.ts` (decision 6): `subjectDateOfBirth(answers)` replaces the three
  `minorsdateofbirthandstatus_date_1 ?? dateofbirth_date_1` reads; `afterBirthDetails(answers)` (moved from
  `dateofbirth.ts`'s `nextFrom`, exported); `dateofbirth.ts` uses it.
- [x] Tests: `minor-journey.test.ts` (age the day before, on and after a birthday; 29 February in a non-leap year;
  16 and 17 true, 15 and 18 false; London date vs UTC across midnight in summer); `page-validation.test.ts` (a date
  making the subject 18 today is refused with the copy's `tooOld`, 17 years 364 days is accepted, a field without
  `youngerThanYears` is unaffected); `citizenship-derivation.test.ts`: replace "should read the minor's date of birth
  field in preference to the adult one" with "uses the minor's date on a Minor journey" and "uses `dateofbirth_date_1`
  on an Adult journey even when a minor's date is left over"; `dateofbirth.test.ts` unchanged and green.

Done as: as planned, with three small choices. `DateProblem` gains `"too-old"` and a `dateMessage` helper maps it to the
copy's `tooOld` key (the other problems keep their names); `DERIVED_DATE_MESSAGES` is now typed `Required<DateErrorCopy>`.
`minor-journey.ts` imports `parseDateParts` from `citizenship-derivation.ts`, which imports `isMinorJourney` back: a
cycle of call-time function references only, safe under ESM. `journeytype.ts` also uses `MINOR_JOURNEY` for its option
value. `afterBirthDetails` keeps `nextFrom`'s comment; `subjectDateOfBirth` is exported beside it. No `// TODO(welsh)`
added (no copy in this task). Test counts: deed-poll-journey 352 → 370 (new `minor-journey.test.ts` 15, four in
`page-validation.test.ts`, one net in `citizenship-derivation.test.ts`); every other package unchanged, 2153 → 2171.

### Task 2: The parent and minor details pages
- [x] `pages/parentsdetails.ts`: fields in rendered order `parentsdetails_text_5` (required), `_text_6` (optional),
  `_text_4` (required), `_text_2` (required), `parentsdetails_address_1` (`address`, required: the shared
  `ADDRESS_PARTS`), `parentsdetails_radios_1` (radios `Yes`/`No`, required); `backLink: "/journeytype"`; `next`: Yes →
  `/additionalparentdetails`, else `/minorsnewname`. Comment the non-sequential ids (spec says preserve them).
- [x] `pages/additionalparentdetails.ts`: `_text_1` (required), `_text_2` (optional), `_text_3` (required), `_text_4`
  (required); `backLink: "/parentsdetails"`; `next: () => "/minorsnewname"`.
- [x] `pages/minorsnewname.ts` (`backLink: "/parentsdetails"`, the trail gives `/additionalparentdetails` when taken;
  no `autocomplete`, as `ajnewname.ts` explains) and `pages/minorsoldname.ts` (`backLink: "/minorsnewname"`), each three
  text fields, 1 and 3 required.
- [x] Register all four after `ajcurrentstatus` in spec order (decision: `parentsdetails`, `additionalparentdetails`,
  `minorsnewname`, `minorsoldname`, then Task 3's and Task 4's pages); `page-registry.test.ts` asserts the order.
- [x] Route files `src/pages/(journey)/{parentsdetails,additionalparentdetails,minorsnewname,minorsoldname}.ts` with copy
  transcribed from §5.1 and the captures (title as h1 plus the intro "Enter the name of the person submitting the
  application." on `/parentsdetails`, passed through `view` as `legalrepresentative.ts` does; field labels and hints as
  §5.1; specific `errorMessage`s, e.g. "Enter your forenames", "Enter your relationship to the minor", "Select whether
  there is more than one person with parental responsibility", "Enter the minor's new forenames"; `errors.tooLong` on
  every text field; the address copy and its Welsh from `legalrepresentative.ts`). `.njk` templates: `page_heading` with
  the h1 (and the intro on `/parentsdetails`), as `ajnewname.njk` and `legalrepresentative.njk`.
- [x] Tests (definition and route, per page): renders the copy; refuses each required field empty and an over-long
  text; `/parentsdetails` refuses an address missing a part or with a bad UK postcode, and continues to
  `/additionalparentdetails` on Yes and `/minorsnewname` on No; `/minorsnewname`'s back link is `/parentsdetails` or
  `/additionalparentdetails` by route; an optional middle name left blank is stored as absent. Add the four templates to
  `src/journey/journey-templates.test.ts`. `journeytype.test.ts`'s redirect to `/parentsdetails` now lands on a page
  (add a GET of it to the route test).

Done as: as planned, with these choices. `/parentsdetails`'s three name fields carry the names pattern's `autocomplete`
tokens (`given-name`, `additional-name`, `family-name`), as `/ajoldname`'s do, because the name is the submitter's own;
the minor's name pages carry none. The captured intro paragraphs on `/additionalparentdetails` (the court-order line),
`/minorsnewname` and `/minorsoldname` are not rendered, as `/ajnewname` omits its own; only `/parentsdetails` has an intro.
`/minorsoldname` continues to `/minorsmaritalstatus`, which 404s until Task 3. The middle-names-absent test is in the lib
tests (`submitPage` over a fake session), since that is where answers are stored. `// TODO(welsh)` placeholders added:
`/parentsdetails` title, intro, every text field's label, hint, errorMessage and tooLong, the address legend and
errorMessage, the radios legend and errorMessage (the address parts and errors carry `/legalrepresentative`'s Welsh,
Yes/No `/naturalisation`'s "Oes"/"Nac oes"); every string on `/additionalparentdetails` and `/minorsoldname`; every
string on `/minorsnewname` except the titles hint (`/ajnewname`'s Welsh). Test counts: deed-poll-journey 370 → 408
(four page tests, one registry test), web 1174 → 1223 (four route tests, one journeytype test, template coverage);
2171 → 2258.

### Task 3: Marital status and the married-minor exit
- [x] `journey-paths.ts`: `APPLY_AS_ADULT_PATH = "/apply-as-an-adult"`, exported.
- [x] `pages/minorsmaritalstatus.ts`: `minorsmaritalstatus_radios_1`, radios `Yes`/`No`, required;
  `backLink: "/minorsoldname"`; `next`: Yes → `APPLY_AS_ADULT_PATH`, No → `/minorsdateofbirthandstatus`. Register after
  `minorsoldname`. Route copy: legend "Minor's marital status" as h1, the captured hint, option hint on Yes "You will be
  directed to complete an adult application", error "Select whether the minor is or has been married or in a civil
  partnership".
- [x] `src/pages/(journey)/apply-as-an-adult.ts` and `.njk` (decision 1). Proposed `en` copy (settled point 1):
  - title / h1: "You need to make an adult application"
  - "Because the minor is, or has been, married or in a civil partnership, their name cannot be changed with a minor
    application. You need to make an adult application instead."
  - "Starting an adult application deletes the answers you have given so far. You will need to answer the questions
    again."
  - button: "Start an adult application"
  The form posts to `START_AGAIN_PATH` with the CSRF include; the Back link is `/minorsmaritalstatus`.
  `src/security/csrf-forms.test.ts` must pass with it.
- [x] `resume.ts`: return `APPLY_AS_ADULT_PATH` when the route reaches it (decision 1). Update `journeyRoute`'s
  "A page the registry does not hold yet — a branch belonging to plan 02" comment: the one unregistered destination is
  now this exit, deliberately incomplete.
- [x] Tests: the definition routes both answers; `apply-as-an-adult.test.ts` renders en and cy, carries the CSRF
  field, posts to `/start-again` without `_keepDraft`, and its Back link; `start-again.test.ts` (existing behaviour, one
  new case): a signed-in citizen posting from this form has the open draft deleted, a new session and a 303 to
  `/journeytype`, and the new journey holds no answers; `check-answers.ts` lib test: a married-minor journey is incomplete
  at `/apply-as-an-adult` and `submissionBlocker` returns `incomplete`; `resume.test.ts`: such a draft resumes on the
  exit page. Add both templates to `journey-templates.test.ts` if it covers non-journey templates (else note it).

Done as: as planned, with these choices. `/apply-as-an-adult` renders `title`, `reason`, `warning` and `action` with
the constant Back link and `START_AGAIN_PATH`; its template extends `layouts/default.njk` and keeps the layout's Back
link. `journey-templates.test.ts` covers registered journey pages only (it reads `pageForId`), so `minorsmaritalstatus`
is added there and the exit page's template is compiled by its own `apply-as-an-adult.test.ts` (one posting form, the
CSRF field, no `_keepDraft`, the Back link, one h1); `csrf-forms.test.ts` passes over it unchanged. The start-again case
runs the real `startAfresh` over a session double whose `regenerate` hands back an empty record. The marital-status
error message is new (the capture records none). `// TODO(welsh)` placeholders added: `/minorsmaritalstatus` title,
legend, hint, errorMessage and the Yes option's hint (Yes/No carry "Oes"/"Nac oes"); every string on
`/apply-as-an-adult` (title, reason, warning, action). Test counts: deed-poll-journey 408 → 417 (new
`minorsmaritalstatus.test.ts` 7, one in `check-answers.test.ts`, one in `resume.test.ts`), web 1223 → 1239 (new
`minorsmaritalstatus.test.ts` 7, `apply-as-an-adult.test.ts` 4, one in `start-again.test.ts`, template coverage 4);
2258 → 2283.

For decision (settled point 5): a married 16- or 17-year-old whose parent picks Adult at `/journeytype` is not stopped.
The adult hint stays, and neither this app nor the api adds an adult age check.

### Task 4: Date of birth and the minor's consent letter
- [x] `pages/minorsdateofbirthandstatus.ts`: one field (decision 2); `backLink: "/minorsmaritalstatus"`; `next`:
  `isSixteenOrSeventeen(answers, londonToday())` → `/minorsconsentletter`, else `/ajnationality`. Register after
  `minorsmaritalstatus`. Route copy: title and legend "Minor's date of birth" (the legend is the h1, so title and h1
  agree: D2), hint "For example, 27 3 2015", `errorMessage` "Enter the minor's date of birth", per-problem `errors.date`
  ("Minor's date of birth must include a real day", …, `future`: "…must be in the past", `tooOld`: "The minor must be 17
  or under. If they are 18 or over, go back and choose Adult"), date part labels with their Welsh from `dateofbirth.ts`.
  The template is `{% extends "journey-question.njk" %}`.
- [x] `pages/minorsconsentletter.ts`: decision 10; `backLink: "/minorsdateofbirthandstatus"`, `next: () =>
  "/ajnationality"`. Register after `minorsdateofbirthandstatus`. Route file with `uploadPage(FIELD)`; template modelled
  on `consentlettertolodgeonbehalfofanadult.njk`. Body copy: the four §5.1 paragraphs (the captured double spaces made
  single), the "clear images" line, and naming "Include 'Minor consent letter' in the name of the documents."
- [x] `ajnationality.ts` comment and `backLink` note: reached from `/minorsdateofbirthandstatus` or
  `/minorsconsentletter` on the minor route; the route walk resolves it.
- [x] Contract and mock: `openapi.yaml`'s upload `field` enum gains `minorsconsentletter_multiupload_1` (matching the
  api plan's published spec; if that plan pins a contract JSON, pin it here as
  `docs/plans/20261214-citizen-minor-api-contract.json` as 5b did); `contract.test.ts`'s enum expectation;
  `src/mock/server.ts` `DOCUMENT_FIELDS`; a `server.test.ts` case that the mock stores a file under the new field.
- [x] Tests: the date page refuses empty, impossible, future and 18th-birthday-today dates and continues to
  `/minorsconsentletter` for a 16- and a 17-year-old and to `/ajnationality` for a 15-year-old (fixed clock);
  `/minorsconsentletter` attaches through the mocked adapter with the new field name, removes, refuses Continue with
  nothing held, continues to `/ajnationality` with a stored file, and its Back link; the lib's `check-answers.test.ts`:
  a 16-year-old's route holds `/minorsconsentletter` and an unstored consent letter makes `submissionBlocker` return
  `unstored-evidence` naming it (with stored supporting documents), while a 15-year-old holding a consent letter left
  over from an earlier date of birth is not blocked by it and `onRouteUploads` omits it. Templates in
  `journey-templates.test.ts`.

Done as: as planned, with these choices. The api plan pins no contract JSON (its Task 5 only widens the published
enum), so none is pinned here; `openapi.yaml`'s enum gains the third name and nothing else. `/minorsconsentletter`'s
route copy is `/consentlettertolodgeonbehalfofanadult`'s with a `witness` body key for the second §5.1 paragraph (the
template renders it after the intro). The lib's gate test cannot yet go through `submissionBlocker`: the minor route
stops, incomplete, at `/onbehalfofminordeclaration` until Task 6 registers it, so the 16-year-old and leftover-letter
cases assert `unstoredEvidencePage` and `onRouteUploads` directly (the two halves `submissionBlocker` and payment use),
plus `journeyStatus` for a 17-year-old holding no letter; Task 7's complete minor journeys cover `submissionBlocker`.
`// TODO(welsh)` placeholders added: `/minorsdateofbirthandstatus` title, legend, hint, errorMessage and the six
`errors.date` sentences (part labels carry `/dateofbirth`'s Welsh); `/minorsconsentletter` title, intro, witness,
wholeLetter, naming, formats and the placeholders it shares with the adult consent page (label, hint, limits, the
other refusals and the format heading carry that page's Welsh). Test counts: deed-poll-journey 417 → 436 (new
`minorsdateofbirthandstatus.test.ts` 10, `minorsconsentletter.test.ts` 5, four in `check-answers.test.ts`), web
1239 → 1267 (two route tests, 10 and 9, and template coverage), deed-poll-api-client 249 → 250 (one mock case);
2283 → 2331.

### Task 5: The minor through the citizenship chain, with minor copy
- [x] `page-copy.ts`: `CopyOverride<T>`, `withOverride`, `assertOverridesBase` (decision 3). `journey-page.ts`:
  `JourneyPageOptions.minorCopy`, the load-time checks, `copyFor`, and the GET/POST resolving copy after `openDraft`.
  Tests in `journey-page.test.ts` and a new `page-copy.test.ts`: a Minor journey renders the override and an Adult one
  the base; the override reaches `view` and `post`; a `minorCopy.cy` that does not mirror its `en` throws at
  `createJourneyPage`; an override path absent from the base throws; option values are unchanged by an override; the
  failed-`openDraft` POST path still renders with the base copy.
- [x] `placeofbirth.ts` `next` (decision 6). Back links need no change (`parentstatusatbirth`, `cannot-use-this-service`
  and `citizenshipsection` resolve by route); update their fallback comments.
- [x] Minor overrides (all `cy` English placeholders, `// TODO(welsh)`), wording from `minor-journey-nationality-redesign.md` §4.1:
  - `ajnationality.ts`: title/legend "What is the minor's nationality?", error "Select the minor's nationality".
  - `naturalisation.ts`: "Does the minor have a certificate of naturalisation or registration?", hint "This is a
    document issued by the Home Office confirming the minor became a British citizen. You will need to upload a copy of
    it later in this application.", error to match.
  - `placeofbirth.ts`: "Which country was the minor born in?", hint "If the country's name has changed since the minor
    was born, choose the name it has now.", error "Select the country the minor was born in".
  - `parentstatusatbirth.ts`: "When the minor was born, was either of their parents a British citizen, or settled in
    the UK or in the country where the minor was born?" (MIN-8's wording), the hint's "your application can still
    continue" kept, error to match.
  - `cannot-use-this-service.ts`: body second line "From what you have told us about where and when the minor was born,
    the minor may not be in one of those groups."
  - `citizenshipsection.ts`: title "The minor's citizenship under the British Nationality Act 1981"; `determined` "Based
    on your answers, the application will record …"; `undetermined` "… applies to the minor."; every `basis` sentence
    in the third person ("The minor has a certificate…", "The minor was born in …", "The minor's date of birth is …",
    "When the minor was born, either of their parents was…", "We need the minor's date of birth…", …).
- [x] Tests: the lib's route for a Minor journey born in England in 2015 goes `/ajnationality` → `/naturalisation` →
  `/placeofbirth` → `/parentstatusatbirth` → `/citizenshipsection` → `/onbehalfofminordeclaration` and never
  `/dateofbirth` or `/britishcitizen` (also for a Gibraltar birth, an "elsewhere" birth reaching
  `/cannot-use-this-service`, a "Yes" naturalisation and "None of these"); the adult route is unchanged; each route page
  test renders its minor copy on a Minor journey and contains no "applicant"/"you were born" text there (D6, MIN-1,
  MIN-8); `citizenshipsection` derives Section 1 (1) from the minor's date and records it on POST.

Done as: as planned, with these choices. `minorCopy` is typed `LocalisedCopy<CopyOverride<NoInfer<C>>>`: without
`NoInfer` TypeScript inferred the page's copy type from the partial override and lost the base's keys. `withOverride`
treats arrays and functions as leaves, so `/cannot-use-this-service`'s `body` is replaced whole (its first line is
restated in the override, with the page's own Welsh); `assertOverridesBase` reports every unknown path and a nested
object laid over a leaf. The POST resolves the base copy only on the failed-`openDraft` path; `showWithMessage` now takes
the localised copy it renders with. `/parentstatusatbirth`'s hint names no one's birth, so it has no override; the
citizenship page's `continueAnyway`, `detailsSummary`, `detailsIntro` and `months` address the person answering and are
not overridden. The lib's chain tests walk each page's `next` from `/ajnationality` (the route still ends unregistered at
`/onbehalfofminordeclaration` until Task 6), over England, Gibraltar, Jamaica, France, a "Yes" naturalisation and "None
of these". `// TODO(welsh)` placeholders added (all English): the minor copy on `/ajnationality` (title, legend,
errorMessage), `/naturalisation` (title, legend, hint, errorMessage), `/placeofbirth` (title, label, hint,
errorMessage), `/parentstatusatbirth` (title, legend, errorMessage), `/cannot-use-this-service` (`body[1]`) and
`/citizenshipsection` (title, determined, undetermined, the thirteen `basis` sentences). Test counts: deed-poll-journey
436 → 445 (seven chain tests in `check-answers.test.ts`, two in `placeofbirth.test.ts`), web 1267 → 1304 (new
`page-copy.test.ts` 9, nine in `journey-page.test.ts`, 19 across the six route tests); 2331 → 2377.

### Task 6: The minor's declaration and supporting documents
- [x] `pages/onbehalfofminordeclaration.ts` (decision 11), exported `ONBEHALFOFMINOR_DECLARATION` from the lib index;
  register after `cannot-use-this-service`. Route copy: title "Make a declaration on behalf of the minor", the four
  statements (verbatim, `view`), legend "Declaration", option text the sentence, error "You must tick the box to make the
  declaration on behalf of the minor". Template: h1, the statements as a list, then the fields.
- [x] `pages/supporting-documents-if-applying-to-change-the-name-of-a-minor.ts` (decision 12); register after
  `ajuploadsupportinginfo`. Route and template modelled on `ajuploadsupportinginfo.{ts,njk}` with the two h2 sections.
- [x] `ajuploadsupporting.ts` comment (decision 9).
- [x] Tests: the declaration refuses Continue unticked, stores a list, continues to the supporting-documents page, Back
  is `/citizenshipsection`; the content page renders both sections, the citizenship evidence line and no "applicant",
  continues to `/ajuploadsupporting`; `/ajuploadsupporting`'s Back link is the minor page on a minor trail and
  `/ajuploadsupportinginfo` on an adult one. Templates in `journey-templates.test.ts`.

Done as: as planned, with these choices. The declaration's legend is not the page heading (the title is the h1, above
the statements), so the template overrides `page_heading` like `/ajuploadsupportinginfo` and both new pages are in
`OWN_HEADING`. The statements render as a bullet list; the capture shows the first as a paragraph and numbers the other
three, and the wording is kept verbatim with straight apostrophes. The citizenship evidence item sits second in the
Supporting documents list, after the birth certificate it refers to ("which you are asked for above"); the captured
double space after "responsibility" is dropped. The lib's `chainFrom` test helper now stops at
`/onbehalfofminordeclaration`, since the route no longer ends unregistered there, and the consent-letter describe's
comment is updated to match. `/ajuploadsupporting`'s Back tests put both content pages on the trail with the wrong one
visited last, so only the route walk passes them. `// TODO(welsh)` placeholders added (all English):
`/onbehalfofminordeclaration` title, the four statements, errorMessage and option text; the minor supporting-documents
page title, intro, documentsHeading, the five documents, statusHeading, statusIntro and the four status documents.
Reused Welsh: "Datganiad", the documents intro line, the Translations heading and copy, and the privacy line from
`/ajuploadsupportinginfo`. Test counts: deed-poll-journey 445 → 457 (seven in the declaration test, four in the
supporting-documents test, one registry order test), web 1304 → 1330 (seven and nine in the two new route tests, two
Back tests in `ajuploadsupporting.test.ts`, eight template tests); 2377 → 2415.

### Task 7: Check your answers and payment start
- [x] `src/pages/(journey)/check-answers.ts`: the new row labels and sections in `en` and `cy` (decision 13), the minor
  overrides through `minorCopy`, and the module comment that the minor journey is "not built yet" corrected.
- [x] Lib `check-answers.test.ts`: a complete under-16 minor journey with one parent completes to `/check-answers` with
  its pages in the spec's order and no adult page; `answerGroups` gives the decision-13 row order and headings; a
  journey with `parentsdetails_radios_1` Yes shows the four additional-parent rows after the parent's six, and after
  changing to No they leave both the summary and `onRouteAnswers`; a journey that switched `/journeytype` from Adult to
  Minor (and back) sends only the current route's answers.
- [x] Route `check-answers.test.ts`: "should label every row it shows" over an under-16 minor, a 16-year-old with a
  consent letter and a second parent; the minor rows read "Minor's nationality" etc. and the adult rows are unchanged;
  the D9 pair is distinguishable on a minor summary; change links point at the minor pages.
- [x] `src/payment/pay-for-application.test.ts`: a minor journey with stored-file fixtures (supporting documents, and
  the consent letter for a 16-year-old) starts a payment; the off-route consent letter of a 15-year-old is deleted at the
  api before payment start; a 400 at payment start renders `failures.validation` and does not redirect (decision 16).

Done as: as planned, with these choices. The minor rows and headings sit with the rows they precede in `en` and
`cy`; the module comment now says where the minor labels come from instead of saying the journey is not built. The
minor overrides through `minorCopy` are the four shared citizenship rows, `sections.ajnationality` and
`blockers["no-citizenship-section"]`. The derived section is its own summary group, so the lib's order test lists it on
its own. The route tests also cover the no-citizenship-section blocker's minor copy on POST, and the 400 at payment
start for a minor, which renders `failures.validation` and does not redirect (decision 16). The route already did that
for every journey, so no code changed for it. `// TODO(welsh)` placeholders added (all English): the 19 minor row labels in `cy.rows`
(`parentsdetails_*` to `minorsconsentletter_multiupload_1`), the six minor headings in `cy.sections`, and all of
`minorCy` (four rows, the nationality heading, the citizenship blocker). Test counts: deed-poll-journey 457 → 464 (seven
in a new "the complete minor journey" describe), web 1330 → 1343 (nine in `check-answers.test.ts`, four in
`pay-for-application.test.ts`); 2415 → 2435.

### Task 8: Mock and e2e
- [x] `src/mock/server.ts` `titleOf`: a Minor draft's title is its `minorsnewname_*` parts (settled point 4), with a
  `server.test.ts` case.
- [x] `walk-journey.ts`: split `SHARED_STEPS` into the citizenship steps and the tail so a minor walk reuses the tail
  (`/ajuploadsupporting` attach/remove/attach, `/ajconsent`, email, phone). Add `walkMinorToCheckAnswers(page,
  { age: "under-16" | "16-or-17", secondParent: boolean })`, asserting each page's URL, axe, and the back links that
  prove routing (`/minorsnewname` ← `/additionalparentdetails` when taken, `/ajnationality` ← `/minorsconsentletter` or
  `/minorsdateofbirthandstatus`, `/ajuploadsupporting` ← the minor supporting-documents page). Dates are relative to the
  test clock so they never age out: under-16 born 1 January of (this year − 10), 16-or-17 born 1 January of (this year −
  17). Place of birth England, parent status Yes. `expectReadyToSubmit` takes the names to look for.
- [x] `e2e-tests/tests/deed-poll/minor.spec.ts`, serial, `useMockScenario("happy-path")`:
  1. under-16, no second parent: walks to check your answers, sees "Name of person with parental responsibility" and
     the minor's names, no consent-letter row, and pays to the confirmation with a `KBDP…` reference;
  2. 16-or-17 with a second parent: attaches the consent letter on `/minorsconsentletter`, sees it listed, reaches check
     your answers with the consent letter and additional-parent rows, and is ready to submit;
  3. married minor (a different journey, so its own test): answers Yes on `/minorsmaritalstatus`, sees
     `/apply-as-an-adult` (axe, one Welsh check), presses "Start an adult application" and lands on `/journeytype` with
     no radio checked.
- [x] Run `yarn test:e2e --workers=1` by hand and record the result. First check ports 3000 and 3200 (another worktree's
  mock may hold 3200) and that Redis and the IDAM simulator (`deed-poll-idam`, :5556) are already running; **do not
  start containers** — if either is missing, record that e2e was not run and stop. If 3200 is taken: run this worktree's
  mock on 3201 (`DEED_POLL_API_MOCK_PORT=3201 yarn mock:api`), start the app with `DEED_POLL_API_URL=http://localhost:3201`
  (localhost, not 127.0.0.1, or `approvePaymentRedirect` refuses the mock's card page)
  `REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false` and `AZURE_CONFIG_DIR` pointed at an empty directory, run
  the suite with `DEED_POLL_API_MOCK_URL=http://127.0.0.1:3201`, and stop every server you started. The six existing
  journey specs must stay green.

Done as: as planned, with these choices. `titleOf` picks the `minorsnewname_*` parts when the journey type is Minor
(by `kindOf`, so the kind and the title agree), otherwise the `ajnewname_*` parts as before. `SHARED_STEPS` is now
`ADULT_DETAILS_STEPS`, `ADULT_CITIZENSHIP_STEPS` and `TAIL_STEPS`, and one `walk` loop drives every step list. The adult
walk now also asserts `/ajuploadsupporting`'s Back link (`/ajuploadsupportinginfo`). Two additions beyond the plan:
`walkMinorToMaritalStatus` (the married-minor test starts from it, so the walk is not copied) and
`/parentstatusatbirth` ← `/placeofbirth` on the minor walk, which shows that `/dateofbirth` is skipped. The minor
walk's names are exported as `MINOR_NAMES`, and `expectReadyToSubmit(page, names)` defaults to the adult names, so the
existing callers are unchanged. The Welsh check on `/apply-as-an-adult` uses the language toggle (URL `?lng=cy`, toggle
reads "English"), as `welsh-language.spec.ts` does. The layout always renders `<html lang="en">`, so a lang assertion
cannot be used. That predates this plan and is out of scope. No `// TODO(welsh)` placeholders added. e2e:
`yarn test:e2e --workers=1` with Redis and `deed-poll-idam` already running, ports 3000 and 3200 free, this worktree's
mock on 3200 and the app started by hand (`AZURE_CONFIG_DIR` empty, `REDIS_URL=redis://127.0.0.1:6379
VITE_MIDDLEWARE=false`), both stopped afterwards: **34 passed**, including the three new minor tests and the six
existing journey specs. Test counts: deed-poll-api-client 250 → 251 (the minor title case); 2435 → 2436.

### Task 9: Conformance notes and docs
- [x] Run `yarn test:conformance:parity`, `…:improvements` and `…:integrity` by hand against the Task 8 app, serially
  (`node --test --test-concurrency=1 …`, mock reset first), and record per-suite numbers and which rows changed. Never
  quote a blended score.
- [x] `docs/conformance.md`: a "Minor journey" section with the table, and under "Deliberate divergences":
  - **The minor's age is the date of birth only** (decision 2): the fixed defect, with its sources. `F-` rows for
    `minorsdateofbirthandstatus_number_1` and `_radios_1` stay red, and so do edges `E10`/`E11` (they drive a radio
    the page no longer has); `I-4` passes only because its post carries no date, while the real rule (under 18 from the
    date) is measured by `page-validation.test.ts` and the page test; `D2` turns green.
  - **A married minor exits to `/apply-as-an-adult`** rather than the inferred route to `/ajyourself` (`E8` red; the
    spec marks that edge as inferred, §7 open question 2).
  - **The nationality pages are shared with minor copy, not forked** (decision 3): `D6`, `MIN-1` and `MIN-8` cannot be
    measured by a fresh harness session, which has no Minor answer and so reads adult copy (the D9/D10 situation); the
    page tests measure them. `MIN-5` is the new evidence line. `/ajnationalityact` stays unserved on the minor path, so
    `J-minor` stays red.
  - **`/minorsconsentletter` takes the api's five types**, not the extra `text/rtf`.
- [x] `docs/external-dependencies.md`: a "Minor journey" row in the deed-poll-api table (blocking merge: the api plan,
  AAT) and the "Welsh strings awaiting translation (minor journey)" table (decision 15).
- [x] `.claude/rules/frontend.md` ("The 25 pages of the applicant journey") and the `page-registry.ts` header comment if
  their page counts or "not built" notes are now wrong.

Done as: as planned, with these findings. Run serially against this worktree's mock (reset first) and the app
restarted before each suite (Redis and `deed-poll-idam` already running, ports free; both servers stopped afterwards).
Parity went from 76/136 to **130/136**, improvements from 20/29 (18/29 expected) to **21/29**, and integrity stayed at
**31/31**. Two of the plan's expectations were wrong, and the docs record what was measured. First, `J-minor` is
**green**: the harness now skips the documented non-port `/ajnationalityact` (`P-17`, `F-38` and `F-39` report as
skipped), so the ordering walks its 14 ported pages. Second, `E10` is **green by coincidence**: `fillOtherFields`
fills the date with the year 2010, which makes the minor 16 today, so it routes to `/minorsconsentletter`. The same
date sends `E11`'s "No" there too, so `E11` is red, and `E10` will go red when a 2010 birth turns 18. The six red parity
rows are `C-25`, `E8`, `E11`, `F-32`, `F-34` and `O-/minorsdateofbirthandstatus`. Newly green improvements: `D2`, `D4`
and `MIN-5`. Still red: `D6`, `MIN-1` and `MIN-8` (a fresh session reads adult copy), `D9` and `D10` (guards), and
`D8`, `MIN-6` and `NAT-4` (out of scope). The `page-registry.ts` header said "Six pages" but listed seven, and still
called the registry incomplete. Both are fixed, and it now records the 31 pages and the `/apply-as-an-adult` stop.
`frontend.md`'s "25 pages" is now 31. The Welsh table groups the 98 markers by page rather than repeating every error
string. No `// TODO(welsh)` placeholders added; test counts unchanged (2436).

## Success criteria

- `/journeytype` → Minor walks to check your answers with correct back links on the under-16, 16/17, second-parent and
  married-minor routes; no adult-only page is reachable on the minor route and `/dateofbirth` is never asked.
- `/minorsconsentletter` appears, and its files are gated and sent, exactly when the date makes the minor 16 or 17.
- A married minor cannot reach payment, and "Start an adult application" deletes the draft and lands on `/journeytype`.
- The nationality pages and the summary name the minor on the minor route and are unchanged on the adult routes.
- Every validation command green; the e2e and conformance results recorded.

## Settled points (2026-12-14)

Settled by Steve, or by Aspen with the default below; implement as written.

1. **The exit draft is deleted** (Steve): "Start an adult application" posts to `/start-again` without `_keepDraft`, so
   the minor draft and its stored files go (the api's draft delete discards them: api plan 5a, decision 5). The slug
   `/apply-as-an-adult` and the copy in Task 3 stand; Welsh follows the repo's TODO-placeholder pattern.
2. **Merge gate: AAT and demo**, as phase 1 required: this PR merges only once the api change is deployed to both.
3. **Departures are recorded in `docs/conformance.md` only.** `.business_context/` is not edited and
   `spec-guard.test.js`'s `EXPECTED` does not change.
4. **The dashboard title for a minor draft comes from `minorsnewname_*`**: the api plan's decision 14 says so, and the
   mock follows it.
5. **A married minor in the adult journey**: no change in this plan. The adult hint stays, and neither side adds an
   adult age check; record it under "For decision" in the Done-as notes.
6. **A minor who turns 18 after answering** gets the existing generic copy for the api's 400. No new message.
7. **The age calendar matches the api plan** (Europe/London date, a birthday counts on the day, 29 February counts as
   1 March in a common year): both plans state the same rule.
8. **The additional parent's CYA heading** is "Additional parent or guardian", as proposed.
9. **The citizenship-evidence line (MIN-5) ships** on the minor supporting-documents page with this plan.
