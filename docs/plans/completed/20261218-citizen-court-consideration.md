# Plan: the citizen tells the court what it should consider (web half)

## Overview

Business feedback: an online applicant needs a way to tell the court about something that would make a caseworker refer
the application to a Master, chiefly a request that the change of name is not published in The Gazette. Today the only
route is a line in the supporting-documents guidance (`ajuploadsupportinginfo.ts`, and the minor's
`supporting-documents-if-applying-to-change-the-name-of-a-minor.ts`): "you should include a request for your details
not to be published". **Steve replaced that on 2026-12-17**: the journey asks a question.

This plan adds two pages to both routes (adult and minor), after `/ajuploadsupporting` and before `/ajconsent`:

```
/ajuploadsupporting
  → /courtconsideration              "Is there anything you want the court to consider?" (checkboxes + "Tell us more")
  → [/courtconsiderationdocuments]   optional upload, only when a reason is ticked
  → /ajconsent → …
```

Nothing is decided for the citizen or the caseworker. The answers are saved to the draft like any other, and the api
stores them on the case for staff to read (admin shows them in its own later plan). No referral is raised.

Every decision below was settled by Steve on 2026-12-17, except where a decision says it is this plan's own choice.

## Context

| What | Where |
|---|---|
| Rules | `CLAUDE.md`; `.claude/rules/frontend.md` ("Journey Pages"); `.claude/rules/testing.md`; `.claude/rules/e2e-testing.md` |
| Template plan | `docs/plans/completed/20261214-citizen-minor-journey.md` (new pages on both routes, an upload page, check your answers, mock, e2e, conformance notes, Welsh placeholders) |
| Page pattern | definition `libs/deed-poll-journey/src/journey/pages/<id>.ts`, registry `page-registry.ts` (`DEFINITIONS`) and `page-registry.test.ts`, route `src/pages/(journey)/<id>.ts` (en/cy + `createJourneyPage`), template `<id>.njk`, co-located tests; `src/journey/journey-templates.test.ts` lists every compiled template |
| Neighbours | `pages/ajuploadsupporting.ts` (`next` → `/ajconsent` today), `pages/ajconsent.ts` (`backLink`) |
| Examples | upload page: `minorsconsentletter.ts`/`.njk` and `consentlettertolodgeonbehalfofanadult.ts` with `uploadPage(FIELD)` (`src/journey/upload-page.ts`), `upload-file-list.njk`, `upload-button.njk`; minor copy over a shared page: `{ minorCopy }` in `ajnationality.ts` (`withOverride`, `src/journey/page-copy.ts`) |
| Field model | `libs/deed-poll-journey/src/journey/page-definition.ts` (`FieldType`, `FieldDefinition`, `requiredWhen` (no page uses it today), `FIELD_BOUNDS`, `listCheckboxes`, `localisePage`, `FieldCopy`, `FieldErrorCopy`) |
| Validation | `libs/deed-poll-journey/src/journey/page-validation.ts` (`isEffectivelyRequired`, `normaliseField`, `checkboxesSchema`, `scalarSchema`) |
| Rendering | `src/pages/(journey)/journey-fields.njk` (one macro for every field type), `journey-question.njk`, `src/journey/journey-page.ts` (view model, `saveDraftPage` call), `src/assets/js/index.ts` (`initAll()` from govuk-frontend) |
| Route walk, summary, gate | `libs/deed-poll-journey/src/journey/check-answers.ts` (`journeyRoute`, `isAnswered`, `answerGroups`, `onRouteAnswers`, `onRouteUploads`, `submissionBlocker`, `unstoredEvidencePage`); `src/pages/(journey)/check-answers.ts` (row labels en/cy); `libs/deed-poll-journey/src/journey/resume.ts` |
| Payment start | `src/payment/pay-for-application.ts` (`dropOffRouteAnswers`, `dropOffRouteFiles`: abandoned-branch answers and files are cleared at the api before the payment starts) |
| Draft save | `src/journey/draft-session.ts` (`saveDraftPage`; a `null` answer removes the field from the draft) |
| Adapter, spec, mock | `libs/deed-poll-api-client/openapi.yaml` (upload `field` enum, ~line 368), `src/api/contract.test.ts`, `src/mock/server.ts` (`DOCUMENT_FIELDS`), `src/mock/server.test.ts` |
| e2e | `e2e-tests/tests/deed-poll/walk-journey.ts` (`TAIL_STEPS`), `minor.spec.ts`, `mock-api.ts`, `accessibility.ts` |
| Conformance | `docs/conformance.md` ("Deliberate divergences from the spec"); `test/conformance/` (do **not** edit the harness) |
| Welsh placeholders | `// TODO(welsh)` with the English text; listed in `docs/external-dependencies.md` under a "Welsh strings awaiting translation" table |
| The api half | deed-poll-api `docs/plans/completed/20261217-citizen-court-consideration.md` (api#319): field names, codes and refusals this plan must match |

Read `CLAUDE.md` and `.claude/rules/frontend.md` first.

## Dependencies

- **api#319 (deed-poll-api) must be deployed to AAT and demo before this PR merges.** Until it is, the api refuses an
  upload on `courtconsiderationdocuments_multiupload_1` ("not one of the fields") and, at payment start and submit,
  refuses `courtconsideration_textarea_1` as not part of the application. The api accepts a draft with no answer to the
  question, so today's web keeps working while the api is ahead.
- **web#149 (section captions) is not merged.** If it merges before this branch, rebase and give both new pages
  `section` 5 ("Supporting documents and declaration") like their neighbours. If this merges first, #149's branch adds
  it. Either way, the second to merge does it; record which in the Done-as notes.

## Decisions (implement these, do not revisit)

1. **Placement and routing, both routes.** `ajuploadsupporting.next` → `/courtconsideration`.
   `/courtconsideration` → `/courtconsiderationdocuments` when any reason is ticked, else `/ajconsent`.
   `/courtconsiderationdocuments` → `/ajconsent`. `ajconsent.backLink` → `/courtconsideration` (the route walk gives the
   real Back link; this is the deep-link fallback). Back links: `/courtconsideration` ← `/ajuploadsupporting`,
   `/courtconsiderationdocuments` ← `/courtconsideration`, `/ajconsent` ← whichever of the two the route passed last.

2. **Field names and values must match the api exactly.**

   | Page | Field | Type |
   |---|---|---|
   | `/courtconsideration` | `courtconsideration_checkboxes_1` | checkboxes, required |
   | `/courtconsideration` | `courtconsideration_textarea_1` | textarea (new type), required when any reason is ticked |
   | `/courtconsiderationdocuments` | `courtconsiderationdocuments_multiupload_1` | multiupload, **optional** |

   The checkbox values are codes, not sentences: `NonPublication`, `DomesticAbuse`, `SeparatedOrEstranged`,
   `DeclarantRequirementsNotMet`, `Other`, in that order, then `None`. The citizen sees the copy in decision 4; the
   value never changes with the language or the route.

3. **Rules, enforced server-side** (an `exclusive` attribute or a `maxlength` is only a hint):
   - Nothing ticked: "Select if there is anything you want the court to consider, or select 'No, there is nothing
     else'".
   - `None` with any reason: "Select 'No, there is nothing else' on its own, or untick it" (the JavaScript exclusive
     behaviour normally prevents this; a crafted post or no JavaScript can still send it).
   - A value that is not one of the six: the field's missing message, as every checkbox field does.
   - A reason ticked and "Tell us more" blank after trimming: "Tell us what you want the court to consider".
   - Over 1,000 characters: "Tell us more must be 1,000 characters or fewer". **Count as the api counts**: trimmed, with
     a CRLF or a lone CR counting as one character, so a browser's CRLF never makes web accept what the api refuses, or
     refuse what the api accepts. Store the text trimmed.
   - **`None` clears "Tell us more".** When the saved answer is `None`, the page saves `courtconsideration_textarea_1`
     as `null`, so a citizen who typed text and then chose "No" does not reach payment with text the api refuses ("not
     part of this application"). It is not an error: the citizen has answered the question.

4. **Copy (English; Welsh is `// TODO(welsh)` English placeholders, as the minor journey did).** These words are a first
   version for the business to review (Steve: "seems sensible to start with").
   - Title and legend (the page's h1): "Is there anything you want the court to consider?". Hint: "Select all that
     apply."
   - Options, adult route / minor route (`minorCopy`):
     - `NonPublication`: "The applicant does not want their change of name published in The Gazette" / "I do not want
       the minor's change of name published in The Gazette"
     - `DomesticAbuse`: "There are domestic abuse concerns" (both)
     - `SeparatedOrEstranged`: "The applicant is separated or estranged from their family" / "The minor's parents are
       separated or estranged"
     - `DeclarantRequirementsNotMet`: "The applicant has not known anyone for 10 years who can make the statutory
       declaration" / "I have not known anyone for 10 years who can make the statutory declaration"
     - `Other`: "Something else" (both)
     - divider "or", then `None`: "No, there is nothing else" (both)
   - "Tell us more": label "Tell us more", hint "Explain what you want the court to consider and why. You can upload
     evidence on the next page." With the GOV.UK **character count** (1,000).
   - `/courtconsiderationdocuments`: title "Upload evidence for your request to the court"; body "Upload anything that
     supports what you have told us, for example a court order, a police report or a letter from a support worker.";
     hint "This is optional. You can continue without uploading anything." Minor copy: the same with "the minor".
   - Check your answers rows: "Anything for the court to consider" (the ticked options' text, one per line), "What you
     want the court to consider" (the text), "Evidence for the court" (file names). Placed after the supporting
     documents row and before the declaration.

5. **"Tell us more" is always shown, below the checkboxes, not revealed by one of them.** This plan's own choice: the
   GOV.UK conditional reveal belongs to one checkbox, and this text area serves five. Revealing it from each box would
   need five text areas, or JavaScript that breaks the no-JavaScript rule. The hint tells the citizen when it is needed
   and the server requires it only then (decision 3). It is outside the checkbox fieldset, with its own label.

6. **The library gains what the page needs, generally and only that.**
   - A `textarea` `FieldType`, rendered by `journey-fields.njk` with `govukCharacterCount` (`maxlength`, the field's
     `maxLength`), with `FIELD_BOUNDS.textarea = 1000` and an option on the field for decision 3's line-break count (on by
     default for textarea). The summary and the draft save treat it as any text answer.
   - `FieldOption.exclusive?: boolean`, rendered as `behaviour: "exclusive"` with a `divider` ("or", from copy) before
     it, and validated: an exclusive value with any other is refused with the field's `errors.exclusive` copy.
   - `requiredWhen` accepts a checkboxes trigger: required when the trigger's list holds any of `hasValue` (today it
     reads only a string). Add `clearedWhen?: { field, hasValue }` (or an equivalent the code reads more naturally):
     when the trigger holds one of those values the field is saved as `null`. Tests in `page-validation.test.ts` and
     the page tests.
   - **An optional page counts as answered once the citizen has continued past it.** `journeyRoute`'s `isAnswered`
     today needs a value, so an upload page with no files would stop the route and the citizen could never reach check
     your answers. A page whose fields are all optional (and not required by `requiredWhen`) is answered when it is in
     `state.visited`. This also makes resume and the summary treat it correctly. Required pages are unchanged.

7. **The documents page is an ordinary upload page** (`uploadPage(FIELD)`, the shared file list and button), with the api's
   five types and limits, which count toward the draft's totals. It is optional, so the evidence gate covers its files
   exactly as it does every other upload page: only when the route reaches it. When the citizen changes the answer to
   `None`, the page drops off the route, and payment start already deletes its files at the api
   (`dropOffRouteFiles`) and clears off-route answers (`dropOffRouteAnswers`). Do not add a second removal path.

8. **The supporting-documents guidance stops asking for a written request.** Replace the "you should include a request
   for your details not to be published …" line on both info pages with: "if you think publishing your name change in
   The Gazette will put you in danger, you can tell us about it later in this application" (minor: "the minor's name
   change" / "put the minor in danger"). Same `// TODO(welsh)` treatment.

9. **A draft saved before this ships** reaches check your answers with no answer to the question. The route walk then
   sends the citizen to `/courtconsideration` as the first unanswered page, like any page added to the route. No other
   handling.

## Out of scope

Admin's display of the answers; any change to the api; making the api require the answer; a Gazette publication
question; translating the Welsh; changing pages other than those named here.

## Development Approach

- One task at a time, in order. Commit after each, with a message naming the task.
- **Builds and tests run in the foreground only**, one at a time. Never start a build or test in the background and
  never run two at once: overlapping turbo builds have broken earlier runs.
- **Do not run `yarn dev` or `docker compose`** in the shared devcontainer (`yarn dev` starts docker compose, which
  collides with the sister repo's Redis on 6379). Start no long-running server except as Task 5 describes, and stop only
  the servers you started.
- Run `yarn` commands from the repository root; Biome runs at the root and over the whole tree.
- Never log an answer, a token, a `uid`, an email address, a name or a filename.
- Test names: `should [behaviour] when [condition]`; Arrange-Act-Assert; mock `@hmcts/deed-poll-api-client` by its bare
  specifier and test both arms (`.claude/rules/testing.md`).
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
servers; they are run by hand at Task 5 and Task 6, not as validation commands.

## Implementation Steps

### Task 0: Baseline
- [x] On this worktree (fresh `origin/master` plus the plan commit), run every validation command and record that each
  is green and the `yarn test` counts. If any is red, stop and report it: a plan must not start from red.

Done as: every validation command green on 2026-12-18 at 341f292 (`yarn install --immutable`, `yarn lint` (1 info, no
fixes), `yarn build`, `yarn test`, `yarn test:conformance:spec` 13/13, `git diff --check` clean). Baseline `yarn test`
counts: web 1340 passed + 8 skipped (101 files + 1 skipped); deed-poll-journey 470 (42 files); deed-poll-api-client 251
(3); express-govuk-starter 145 (13); cloud-native-platform 143 (12); simple-router 43 (4); express-session-postgres 40
(2); express-session-redis 7 (1). No code changed.

### Task 1: The library: textarea, exclusive options, list triggers, cleared fields, optional pages
- [x] Decision 6 in `page-definition.ts`, `page-validation.ts` and `check-answers.ts` (`isAnswered`), with tests for
  each rule: the textarea's length with CRLF counted once at 1,000 and 1,001; trimming; an exclusive value with another;
  `requiredWhen` on a list; `clearedWhen`; an optional page answered only once visited, and a required page unchanged.

Done as: `FieldType` gains `textarea` (`FIELD_BOUNDS.textarea = 1000`). `FieldDefinition.lineBreaksCountOnce` is on unless
set to false; when it is on, the length is checked after the trim and with `\r\n?` collapsed to one character. Trimming was
already done by `readPostedAnswers`, so the text is stored trimmed with no new code. `FieldOption.exclusive` and
`FieldErrorCopy.exclusive` are the server-side rule. The "not one of the options" refinement runs first, so a value that
is not an option still gets the missing message. `divider` is added to `FieldDefinition`/`FieldCopy`, so Task 2 gets the
"or" from copy through `localisePage` unchanged. `requiredWhen` and the new `clearedWhen` share a `FieldCondition` type
and `triggerHolds` (exported from `page-definition.ts`). A trigger is read as a list only when it is a checkboxes field on
the same page, which keeps the existing "non-scalar radios trigger is not coerced" test meaningful. `clearedWhen` is
applied by `dropClearedFields` in `submitPage` before validation: a cleared field is neither validated nor stored, and is
absent from `state.answers`, so `saveDraftPage`'s existing `?? null` saves it as `null`. `isOptionalPage` (exported from
`page-validation.ts`) is used by both `check-answers.ts` `isAnswered` and `resume.ts`: an all-optional page counts as
answered once visited (or once it holds an answer). The optional-page tests are in a new
`optional-page.test.ts` with a mocked two-page registry, since the real registry has no optional page until Task 3.
Rendering in `journey-fields.njk` is Task 2's. No `// TODO(welsh)` added. Test counts: deed-poll-journey 470 → 500
(42 → 43 files); web 1340 + 8 skipped, unchanged; other workspaces unchanged.

### Task 2: `/courtconsideration`
- [x] Definition, registry entry (after `ajuploadsupporting`), route file with en/cy and `minorCopy` (decision 4),
  template, `journey-fields.njk` rendering for the textarea and the exclusive option, and the save of `null` for "Tell us
  more" under `None` (decision 3) through the existing draft save.
- [x] `ajuploadsupporting.next` and `ajconsent.backLink` (decision 1).
- [x] Tests: each refusal on both routes; the codes are what is saved, whatever the language; `None` saves the text as
  `null`; routing to the documents page or `/ajconsent`; the character count's markup; minor copy on the minor route.

Done as: definition `pages/courtconsideration.ts` (codes, `None` exclusive, the textarea with `requiredWhen` on the five
reasons and `clearedWhen` on `None`), registered after `ajuploadsupporting`; route file with en/cy and `minorCopy` for the
three options whose wording names the minor; template extends `journey-question.njk` only. `journey-page.ts` now emits
`behaviour: "exclusive"` on an exclusive option and a `{ divider }` item before it when the field's copy has one;
`journey-fields.njk` renders `textarea` with `govukCharacterCount` (`maxlength` from the derived 1,000). Two library
changes the plan did not name: (1) `isEffectivelyRequired` no longer requires a field its `clearedWhen` holds, so a
crafted `None` + reason post gets only the exclusive error, not also "Tell us what you want the court to consider";
(2) `answerGroups` gives no row to a field its `clearedWhen` holds, so the summary and `onRouteAnswers` still match under
`None` (the lib's "carry exactly the fields the summary put rows against" test). Brought forward from Task 4 so the
"label every row" guard stays green: the two en/cy row labels on `/check-answers` ("Anything for the court to consider",
"What you want the court to consider"); the option text in place of the codes, and the evidence row, remain Task 4's.
Complete-journey fixtures in `check-answers.test.ts` (lib and web) and `pay-for-application.test.ts` now answer the
question with `None`. The template test's view model makes only the first field's legend the h1. web#149 not merged: no
`section` added; the second to merge adds it. `// TODO(welsh)` added: the page's whole `cy` copy and `minorCopy.cy`
(English placeholders), and the two `cy` row labels on `/check-answers`. Test counts: deed-poll-journey 500 → 516 (43 → 44
files); web 1340 → 1370 + 8 skipped (101 → 102 files + 1 skipped); other workspaces unchanged.

### Task 3: `/courtconsiderationdocuments`
- [x] Definition (optional multiupload), registry entry, route with en/cy and `minorCopy`, template with the shared
  upload partials, `uploadPage(FIELD)`.
- [x] `openapi.yaml`'s upload `field` enum, `contract.test.ts` and the mock's `DOCUMENT_FIELDS` gain
  `courtconsiderationdocuments_multiupload_1`.
- [x] Tests: upload, list and remove on the page; Continue with no files goes to `/ajconsent` and the page then counts as
  answered; its files are gated only when on the route; changing the answer to `None` leaves its files off route, so
  payment start deletes them (a `pay-for-application.test.ts` case).

Done as: definition `pages/courtconsiderationdocuments.ts` (one optional multiupload, back `/courtconsideration`, next
`/ajconsent`), registered after `courtconsideration`; route file spreads `uploadPage(FIELD)` and adds `minorCopy`, which
overrides only `body.intro` ("what you have told us about the minor"), since the title and hint name no one; template as
`minorsconsentletter.njk`, without the witness, letter and naming paragraphs. The optional hint ("This is optional …")
is the field's hint. The field joins the spec's upload enum, the contract test and the mock's `DOCUMENT_FIELDS`, with a
mock test that stores and lists a file under it. Route and gate tests are in the lib's `check-answers.test.ts` (stops at
the page until visited; visited with no files is complete; its unstored file is named by the gate; under `None` its file
is neither gated nor sent) and in `pay-for-application.test.ts` (deleted at the api before payment under `None`, kept
with a reason). `journey-templates.test.ts` lists the page (own heading, extras, the file-held case).
`optional-page.test.ts`'s comment no longer says no registry page is optional. No check-answers row label added: no
fixture reaches the page with a file, so the "label every row" guard is unaffected, and the evidence row is Task 4's.
`// TODO(welsh)` added: the title, hint, intro, formats line, four rejections and `removeFailed` (English placeholders),
and `minorCopy.cy`'s intro; label, headings, buttons, remaining line and the other rejections reuse the existing upload
pages' Welsh. Test counts: deed-poll-journey 516 → 524 (44 → 45 files); deed-poll-api-client 251 → 252; web 1370 → 1386 +
8 skipped (102 → 103 files + 1 skipped); other workspaces unchanged.

### Task 4: Check your answers, and the guidance line
- [x] Decision 4's three rows (en/cy labels, the options' text not the codes), in the right place on both routes; no
  rows for the documents page when it was skipped.
- [x] Decision 8's guidance change on both info pages, with their tests updated.

Done as: the lib's `SummaryCopy` gains an optional `values` (field → code → text). A field with an entry is shown as
its options' text, one per line: `SummaryRow.value` is now `{ text?, html? }`, and only such a list carries `html`, each
entry escaped and joined with `<br>`. Every other row is unchanged (`text`; files and other lists still comma-joined),
so the evidence row reads its file names as the supporting documents row does. The option text moved to
`src/journey/court-consideration-options.ts` (en, cy, and the minor's three overrides), read by both
`/courtconsideration` (through `optionCopy`) and `/check-answers` (its `values`, with the minor's in `minorEn`/`minorCy`),
so the summary cannot drift from what was ticked; a co-located test pins its codes to the page definition's. Row label
"Evidence for the court" added (en, and cy as a placeholder). "Skipped" is read as "off the route": under `None` there is
no text or evidence row; a reason with the documents page visited and no files shows "Evidence for the court: Not
provided", like every unanswered optional field, which keeps its Change link. Order comes from the route walk, so the
three rows sit between "Supporting documents" and the declaration on both routes. Decision 8 as written on both info
pages; the adult page's real Welsh line is replaced by the English placeholder. `// TODO(welsh)` added: the shared
module's `cy` and minor `cy` (the same English placeholders that were in the page file), the `cy` evidence row label,
and the adult info page's `cy` Gazette line (the minor page's `cy` already reuses `en.documents`). Test counts:
deed-poll-journey 524 → 528; web 1386 → 1396 + 8 skipped (103 → 104 files + 1 skipped); other workspaces unchanged.

### Task 5: e2e
- [x] `walk-journey.ts`: the shared tail answers `/courtconsideration` with "No, there is nothing else", so every
  existing spec walks through it, asserting `/ajconsent`'s Back link is `/courtconsideration`.
- [x] One new spec (`court-consideration.spec.ts`, serial, `useMockScenario("happy-path")`): an adult ticks the
  non-publication reason and "Something else", sees "Tell us what you want the court to consider" on Continue with the
  text blank, enters text, attaches a file on `/courtconsiderationdocuments`, sees the three rows on check your answers,
  then changes the answer to "No, there is nothing else" through the change link and sees the documents row gone;
  axe on both new pages; one Welsh check on `/courtconsideration`. The minor's non-publication wording is checked in
  the page test, not here.
- [x] Run `yarn test:e2e --workers=1` by hand and record the result. First check ports 3000 and 3200 (another
  worktree's mock may hold 3200) and that Redis and the IDAM simulator (`deed-poll-idam`, :5556) are already running;
  **do not start containers**: if either is missing, record that e2e was not run and stop. If 3200 is taken, run this
  worktree's mock on 3201 (`DEED_POLL_API_MOCK_PORT=3201 yarn mock:api`), start the app with
  `DEED_POLL_API_URL=http://localhost:3201` (localhost, not 127.0.0.1, or `approvePaymentRedirect` refuses the mock's
  card page), `REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false` and `AZURE_CONFIG_DIR` pointed at an empty
  directory, run the suite with `DEED_POLL_API_MOCK_URL=http://127.0.0.1:3201`, and stop every server you started. Every
  existing journey spec must stay green.

Done as: `walk-journey.ts`'s tail is now three parts: `SUPPORTING_UPLOAD_STEPS`, the `/courtconsideration` step
(ticks "No, there is nothing else", Back link `/ajuploadsupporting`), and `DECLARATION_STEPS` from `/ajconsent`, whose
Back link the tail asserts is `/courtconsideration`. Every adult and minor walk goes through it. The new spec could not
tick a reason through the change link: a change returns to the summary, so the evidence page would be left unvisited
and the journey incomplete. So two helpers are exported instead: `walkToCourtConsideration` (own-name adult, stopping on
the question) and `walkFromDeclarationToCheckAnswers(page, backLink)`. The adult part of `walkToCheckAnswers` moved into
`adultStepsToSupportingUpload(branch)`, which both use. `court-consideration.spec.ts` (serial, one test) does what the
plan's second item describes. It also checks that `/courtconsiderationdocuments` goes back to `/courtconsideration` and
`/ajconsent` goes back to the documents page, that the change link brings back the saved text, and that ticking "No"
unticks the reasons (GOV.UK's exclusive behaviour). After the change to `None`, the text and evidence rows, the file name
and the reason text are gone and Submit is offered. e2e was **not run** on 2026-12-18: the containers `deed-poll-redis`
(6379) and `deed-poll-idam` (5556) were stopped, and the plan says not to start them. Ports 3000/3200/3201 were free. Run
`yarn test:e2e --workers=1` with them up before merging. A `tsc --strict` pass over `e2e-tests/tests/deed-poll/*.ts`
finds no errors in the new code, only the two `selectOption` fills that predate this plan (the e2e workspace is not
type-checked by any stage). No `// TODO(welsh)` added. Unit test counts unchanged (web 1396 + 8 skipped, 104 files + 1
skipped; deed-poll-journey 528, 45 files).

### Task 6: Conformance notes and docs
- [x] Run `yarn test:conformance:parity`, `…:improvements` and `…:integrity` by hand against the Task 5 app, serially
  (`node --test --test-concurrency=1 …`, mock reset first), and record per-suite numbers and which rows changed. Never
  quote a blended score. A row that turns red because the route now passes two pages the spec does not have is
  expected; record it rather than changing the harness.
- [x] `docs/conformance.md`: under "Deliberate divergences", the two pages (not in the captured service; added by the
  business, 2026-12-17) and the reworded guidance line.
- [x] `docs/external-dependencies.md`: a deed-poll-api row (blocking merge: api#319 on AAT and demo) and the Welsh
  table for this plan's placeholders.
- [x] `.claude/rules/frontend.md` and the `page-registry.ts` header: the page count.

Done as: the parity, improvements and integrity suites were **not run** on 2026-12-18: the app needs Redis and the
IDAM simulator, and `deed-poll-redis` and `deed-poll-idam` were stopped (the plan does not start containers). Run them
serially, mock reset first, with e2e before merging, and record the numbers under "Court consideration (2026-12-18)" in
`docs/conformance.md`, which lists the rows to expect to move (edges into `/ajconsent` and the `J-` orderings). Docs:
`docs/conformance.md` gains a "Deliberate divergences" entry for the two pages and the guidance line, and that dated
section; `docs/external-dependencies.md` gains a "Court consideration" row in the deed-poll-api table (blocking merge:
api#319 on AAT and demo) and a "Welsh strings awaiting translation (court consideration)" table covering the 16
`// TODO(welsh)` markers this plan added; `.claude/rules/frontend.md` and the `page-registry.ts` header say 33 pages
(the header also names the two pages as not in the spec). No code or test changed; validation green, test counts as
Task 5.

## Success criteria

- Both routes ask the question after the supporting documents, with correct Back links, and reach check your answers
  whether or not a reason is ticked and whether or not evidence is uploaded.
- What is saved is exactly what the api accepts: the six codes, `None` alone, the text required with a reason, cleared
  with `None`, and never more than 1,000 characters by the api's count.
- Evidence uploaded for a request is gated and sent only when the route reaches its page.
- Every validation command green; the e2e and conformance results recorded.

## After ralphex (2026-12-18, by hand)

- **e2e and conformance run.** With `deed-poll-redis` and `deed-poll-idam` started for the run and stopped afterwards,
  ports 3000/3200 free, this worktree's mock and app started by hand: `yarn test:e2e --workers=1` **35 passed**
  (the 34 before plus `court-consideration.spec.ts`), both before and after the review fixes below. Parity 130/136,
  improvements 21/29, integrity 31/31, unchanged from the minor journey; recorded in `docs/conformance.md`.
- **External review** (Copilot `gpt-6.1-sol`, whole branch against fresh `origin/master`): six findings, five fixed.
  1. A box ticked twice was accepted; deed-poll-api refuses it. Every checkboxes field now refuses a repeated value.
  2. Posted answers were trimmed with JavaScript's `trim()`, which keeps C0 controls Java's `String.trim` removes, so
     an explanation of only U+001C passed here and was refused by the api. `readPostedAnswers` now also trims every
     leading and trailing character up to U+0020.
  3. Checkboxes posted as an object (`answers[field][x]=…`) were validated as a list but stored and routed as an object,
     so a reason could skip its explanation. `listCheckboxes` stores such a post as its values.
  4. A page counted as answered when any field held a value, so a leftover explanation could stand in for the question.
     Both walkers (`check-answers.ts`, `resume.ts`) now need every required non-upload field.
  5. A cleared explanation still left with `onRouteAnswers`, so payment start would not clear it. Cleared fields are
     now skipped there as on the summary.
  6. Not changed: a held file counts as answering an optional upload page before Continue, as it does for every upload
     page; resume never sees files, so the two walkers differ there as they already did.
  Test counts: deed-poll-journey 528 → 535 (web 1396 + 8 skipped and api-client 252 unchanged).
