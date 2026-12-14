# Plan: the legal-representative and on-behalf branches of the adult journey

## Overview

Status: implemented; e2e and conformance were run by hand (Task 5). Do not merge until deed-poll-api's
`20261213-citizen-representative-branches.md` is deployed to AAT and demo.

`/ajyourself` already routes its two other answers, "a legal representative changing a client's name" and "on behalf
of someone else, who is unable to complete the form", to `/legalrepresentative` and
`/consentlettertolodgeonbehalfofanadult`. Neither page exists, so both branches end on page not found (process map
DE-1, DE-2). Steve has decided (2026-12-13) that these branches are in scope and are built now, in two phases:
**phase 1 is these two adult branches (this plan and its api twin); phase 2 is the minor journey.**

This plan adds the two pages, as the spec describes them (`journey-map.md` §4.3, §4.4):

- legal rep: `/ajyourself` → **`/legalrepresentative`** → `/ajnewname` → … (the rest of the adult journey, unchanged)
- on behalf: `/ajyourself` → **`/consentlettertolodgeonbehalfofanadult`** → **`/legalrepresentative`** → `/ajnewname` → …

**It depends on deed-poll-api's plan `docs/plans/20261213-citizen-representative-branches.md` being merged and
deployed first.** That plan makes submit accept these branches, and makes payment start refuse (400) a draft that
would not become a case. Without it, an applicant on these branches would pay and then be told the application could
not be sent. **Do not merge this plan's PR until that api change is deployed to AAT and demo.**

**The upload evidence gate (#132, `docs/plans/completed/20261213-upload-evidence-gate.md`, Steve 2026-12-13) stays
exactly as it is.** Every route with an upload page stops at check your answers while a held file has no
`documentId`, and nothing stores one yet. Both new branches pass `/ajuploadsupporting`, and the on-behalf branch also
holds the consent letter, so **neither branch can pay or submit after this plan either**. That is intended. The gate
already covers every `multiupload` field on the route (`unstoredEvidencePage`, `onRouteUploads`, `hasUnstoredUpload`),
so the consent-letter page needs nothing extra: do not special-case it, and do not weaken or bypass the gate.

## Context

| What | Where |
|---|---|
| The spec | `.business_context/MoJ_forms/journey-map.md` §4.3, §4.4 (`/consentlettertolodgeonbehalfofanadult`, `/legalrepresentative`), §6 (standard multiupload validation); captured pages `.business_context/MoJ_forms/adult-journey/change_name_legal_rep/Step_3_your-details.html` and `.business_context/MoJ_forms/adult-journey/change_name_behalf/Step_3_consent.html` and `Step_4_your-details.html` |
| Branching | `libs/deed-poll-journey/src/journey/pages/ajyourself.ts` (already routes both), `ajnewname.ts` (back link note) |
| Page pattern | `.claude/rules/frontend.md` "Journey Pages"; e.g. `libs/deed-poll-journey/src/journey/pages/applicantsaddress.ts` + `src/pages/(journey)/applicantsaddress.{ts,njk,test.ts}` (an address field), `submittersemailaddress.ts` (an email field) |
| Registry | `libs/deed-poll-journey/src/journey/page-registry.ts` (`DEFINITIONS`, spec order), `page-registry.test.ts` |
| Upload page | `src/pages/(journey)/ajuploadsupporting.{ts,njk,test.ts}` (the handler has its one field built in), `src/journey/journey-page.ts` (`uploadView`, `renderJourneyPage`), `libs/deed-poll-journey/src/journey/uploads.ts` (`ALLOWED_UPLOAD_MIME_TYPES`, `checkUpload`, `addUpload`, `removeUpload`), `src/security/parse-multipart.ts` |
| Back links | `libs/deed-poll-journey/src/journey/engine.ts` `getPreviousPage` (from the visited trail; `backLink` is the fallback) |
| Summary and submission | `src/pages/(journey)/check-answers.ts` (`rows`, `sections`, `blockers`; `legalrepresentative_email_1` already labelled for D10), `libs/deed-poll-journey/src/journey/check-answers.ts` (`journeyRoute`, `onRouteAnswers`, `onRouteUploads`, `submissionBlocker`, `unstoredEvidencePage`) |
| The upload evidence gate | `docs/plans/completed/20261213-upload-evidence-gate.md`; `libs/deed-poll-journey/src/journey/uploads.ts` (`HeldFile.documentId`, `isStored`, `hasUnstoredUpload`); `src/payment/pay-for-application.test.ts` (its stored-file fixture) |
| Adapter, spec, mock | `libs/deed-poll-api-client/openapi.yaml`, `src/api/client.ts`, `src/api/contract.test.ts`, `src/mock/` |
| e2e | `e2e-tests/tests/deed-poll/adult-own-name.spec.ts`, `walk-journey.ts` (`expectStoppedAtCheckAnswers`), `mock-api.ts` |
| Conformance | `test/conformance/spec/parse-journey-map.js` (already lists both routes), `test/conformance/improvements/defects.test.js` D10 (skips while `/legalrepresentative` is absent) |

Read `CLAUDE.md` and `.claude/rules/frontend.md` first.

## Decisions (implement these, do not revisit)

1. **Two journey pages, data plus copy**, as `.claude/rules/frontend.md` says. No other page changes route.
2. **`/consentlettertolodgeonbehalfofanadult`**: one field, `consentlettertolodgeonbehalfofanadult_multiupload_1`,
   `multiupload`, required. `backLink: "/ajyourself"`, `next: () => "/legalrepresentative"`. Body copy transcribed
   from the spec (§4.4) and the captured page, with the same remaining-count line, limits and add/remove behaviour
   as `/ajuploadsupporting`.
3. **One upload handler, not two.** Move the handler in `src/pages/(journey)/ajuploadsupporting.ts` (`post`,
   `offeredFile`, `reject`, `backToThisPage`, `bodyCopy`) into `src/journey/upload-page.ts` as one exported function
   taking the page id and the field name (and the copy), and have both pages use it. Shared code stays outside
   `pages/` (simple-router mounts every `.ts` there). `ajuploadsupporting.test.ts` must pass **unchanged**: that is
   the test that the move changed nothing.
4. **`text/rtf` is added to `ALLOWED_UPLOAD_MIME_TYPES`.** The spec says this page additionally accepts `text/rtf`.
   The shared list already accepts `application/rtf`, the same format under its other MIME name, so this adds no
   new format to either page. Do not add a per-field allow list.
5. **`/legalrepresentative`** ("Your details"): three required fields, exactly as §4.4:
   `legalrepresentative_text_1` (text, "Full name", `autocomplete: "name"`),
   `legalrepresentative_email_1` (email, max 256, `autocomplete: "email"`, the spec's hint),
   `legalrepresentative_address_1` (address, the shared `ADDRESS_PARTS` and their postcode rule).
   `backLink: "/ajyourself"` (the fallback; the visited trail gives `/consentlettertolodgeonbehalfofanadult` on the
   on-behalf branch), `next: () => "/ajnewname"`. Heading "Your details" for both branches, as captured: no
   relationship question is added.
6. **Registry order** is the spec's: `journeytype`, `ajyourself`, `consentlettertolodgeonbehalfofanadult`,
   `legalrepresentative`, `ajnewname`, …
7. **Check your answers.** Labels for `legalrepresentative_text_1` ("Your full name"),
   `legalrepresentative_address_1` ("Your address") and `consentlettertolodgeonbehalfofanadult_multiupload_1`
   ("Consent letter"); the existing `legalrepresentative_email_1` label stays (D10). A `sections` heading
   `legalrepresentative: "Your details"`. Nothing else on the summary changes.
8. **Welsh.** Each new `cy` object mirrors `en` in structure (as `assertMirroredCopy` requires) and repeats the
   English text until it is translated, each such string marked `// TODO(welsh)` (the repo's convention since #132).
   New check-answers labels the same. List every placeholder in the plan's Done-as note.
9. **Uploads are still discarded** after the check, as on `/ajuploadsupporting`, and so still gated (see the
   Overview). Forwarding them is a separate plan (DE-4). The api never sees the consent letter; it is not in `answers`.
   Tests that need a branch to reach payment or submit use the stored-file fixture (a `documentId` on every held file),
   as `pay-for-application.test.ts` does; nothing outside tests sets a `documentId`.
10. **The api's 400 at payment start.** Add the `400` response (the existing `ValidationProblem` schema) to `POST
    /citizen/applications/{id}/payment` in `openapi.yaml`. `src/payment/pay-for-application.ts` already renders any
    other failure as copy on check your answers, and `logApiFailure` logs the field names; add a test that a 400 there
    shows that copy and does not redirect to GOV.UK Pay. No new page.
11. **Submit, the confirmation email and the fee are unchanged.** The confirmation goes to
    `submittersemailaddress_email_1` (Steve). One fee for every application.

## Out of scope

The minor journey (phase 2: `/journeytype` → Minor still 404s after this plan). Forwarding uploaded documents (DE-4).
The dashboard. Translating the new Welsh copy. Any change to the own-name route.

## Development Approach

- One task at a time, in order. Commit after each.
- **Builds and tests run in the foreground only**, one at a time. Never start a build or test in the background and
  never run two at once: overlapping turbo builds have broken earlier runs.
- Never log an answer, a token, a `uid`, an email address, a name or a filename.
- Run `yarn` commands from the repository root; Biome runs at the root.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn lint
yarn build
yarn test
yarn test:conformance:spec
git diff --check
```

`yarn test:conformance:spec` must report 13/13. `yarn test:e2e` needs the IDAM simulator and Redis (README,
"Services"); run it by hand at Task 5, not as a validation command.

## Implementation Steps

### Task 1: One upload handler
- [x] `src/journey/upload-page.ts`: the handler moved out of `src/pages/(journey)/ajuploadsupporting.ts`, taking the
  page id and field (decision 3); `ajuploadsupporting.ts` uses it.
- [x] `src/journey/upload-page.test.ts`: the handler for a second field name attaches, removes and refuses by that
  field's own name. `src/pages/(journey)/ajuploadsupporting.test.ts` is not edited and passes.
- [x] `libs/deed-poll-journey/src/journey/uploads.ts`: `text/rtf` (decision 4), with a test in `uploads.test.ts`.

### Task 2: The consent letter page
- [x] `libs/deed-poll-journey/src/journey/pages/consentlettertolodgeonbehalfofanadult.ts` and `.test.ts` (decision 2).
- [x] Register it (decision 6); `page-registry.test.ts`.
- [x] `src/pages/(journey)/consentlettertolodgeonbehalfofanadult.ts`, `.njk` (modelled on `ajuploadsupporting.njk`),
  `.test.ts`: renders the copy, attaches and removes a file, refuses Continue with nothing held, continues to
  `/legalrepresentative` with a file held, and the back link is `/ajyourself`.
- Done as: the page carries `/ajuploadsupporting`'s label, limits, refusals and "choose your files again" line,
  and those strings reuse its Welsh. Welsh placeholders (`// TODO(welsh)`, English text) in
  `src/pages/(journey)/consentlettertolodgeonbehalfofanadult.ts`: `title`, `body.intro`, `body.wholeLetter`,
  `body.naming`. The page is also added to `src/journey/journey-templates.test.ts` (compiled, h1 as the page title).

### Task 3: Your details
- [x] `libs/deed-poll-journey/src/journey/pages/legalrepresentative.ts` and `.test.ts` (decision 5).
- [x] Register it (decision 6); `page-registry.test.ts`.
- [x] `src/pages/(journey)/legalrepresentative.ts`, `.njk`, `.test.ts`: renders "Your details"; refuses each field
  empty, an email over 256 characters or malformed, an address missing a part or with a bad UK postcode; continues to
  `/ajnewname`; the back link is `/ajyourself` on the legal-rep trail and `/consentlettertolodgeonbehalfofanadult` on
  the on-behalf trail; `/ajnewname`'s back link is `/legalrepresentative` on both.
- Done as: the page also carries the captured intro line ("Enter your details as the legal representative or person
  completing this form…"), which the spec table omits; it is passed to the template through `view`. Strings shared
  with `/submittersemailaddress` (the "Email address" label, format and length errors) and `/applicantsaddress` (part
  labels, missing-part, part-length and postcode errors) carry their Welsh. Welsh placeholders (`// TODO(welsh)`,
  English text) in `src/pages/(journey)/legalrepresentative.ts`: `title`, `intro`, `legalrepresentative_text_1`
  `label`, `errorMessage`, `errors.tooLong`; `legalrepresentative_email_1` `hint`, `errorMessage`;
  `legalrepresentative_address_1` `legend`, `errorMessage`. The page is added to `src/journey/journey-templates.test.ts`
  (compiled, h1 as the page title). The address legend keeps the shared `--l` legend size under the page h1, as the
  template gives every address field.

### Task 4: Summary and payment start
- [x] `src/pages/(journey)/check-answers.ts`: the labels and section (decision 7), `en` and `cy`.
- [x] `libs/deed-poll-journey/src/journey/check-answers.test.ts`: both branches complete to `/check-answers` with
  their pages in route order; `onRouteAnswers` holds the three "Your details" answers on both and none of them after
  a change of `/ajyourself` to own name; an on-behalf journey with no consent letter held is incomplete at
  `/consentlettertolodgeonbehalfofanadult`; an unstored consent letter makes `submissionBlocker` return
  `unstored-evidence` naming `/consentlettertolodgeonbehalfofanadult` (when the supporting documents are stored), and a
  consent letter held after switching `/ajyourself` to own name does not block.
- [x] `src/pages/(journey)/check-answers.test.ts`: every row shown on each branch is labelled.
- [x] `openapi.yaml` 400 on payment start, the contract test, and the pay-for-application test (decision 10).
- Done as: the "Your details" rows sit under their `legalrepresentative` heading in the order the page asks them
  (full name, email, address), and the consent letter row shows the file names. Welsh placeholders
  (`// TODO(welsh)`, English text) in `src/pages/(journey)/check-answers.ts`: `rows.consentlettertolodgeonbehalfofanadult_multiupload_1`,
  `rows.legalrepresentative_text_1`, `rows.legalrepresentative_address_1`, `sections.legalrepresentative`. The 400
  is documented with the `ValidationProblem` schema; the adapter already read any 400 as `validation`, so it is
  unchanged, and the in-memory mock does not yet refuse at payment start. `pay-for-application.test.ts` also shows
  both branches start a payment with stored-file fixtures, and `check-answers.test.ts` shows a 400 renders the
  `failures.validation` copy and does not redirect.

### Task 5: e2e and docs
- [x] `e2e-tests/tests/deed-poll/adult-legal-rep.spec.ts` and `adult-on-behalf.spec.ts`: walk each branch to check
  your answers against the mock, reusing `walk-journey.ts`, and end with `expectStoppedAtCheckAnswers` (the gate stops
  them there, as it stops the own-name spec). Run `yarn test:e2e --workers=1` by hand and record the result in the PR.
- [x] Run `yarn test:conformance:parity` and `yarn test:conformance:improvements` by hand with the app running and
  record, in the PR, which rows for these two pages and D10 changed.
- [x] `README.md` / `docs/` wherever they say these branches are not built; `CLAUDE.md` if it counts journey pages.
- Done as: `walk-journey.ts` takes the branch (`own-name` by default, so the own-name spec is unchanged) and asserts
  each branch page's Back link, including `/legalrepresentative` going back to the consent letter on the on-behalf
  trail and `/ajnewname` going back to `/legalrepresentative` on both. The two specs also assert the "Your details"
  heading and answers on the summary, and the on-behalf one the consent letter's file name.
  `yarn test:e2e --workers=1`: 26 passed (the six journey specs, all green). Run against this branch's mock on :3210
  (`DEED_POLL_API_MOCK_PORT`, `DEED_POLL_API_URL`, `DEED_POLL_API_MOCK_URL`), because another worktree's long-running
  mock held :3200, and with `AZURE_CONFIG_DIR` pointed at an empty directory: outside production
  `getPropertiesVolumeSecrets` otherwise loads the AAT vault through the local Azure CLI login, injects `S2S_SECRET`
  alone, and the app refuses to start on partial S2S configuration.
  Conformance, run by hand with `--test-concurrency=1`. The package scripts run files concurrently as one seeded
  citizen, and 33 parity rows then fail on sign-in (`/oauth2/callback 403`) rather than on the page. Parity is
  76/136. Every row for the two pages is green: `F-3`..`F-6`, `C-3`, `C-4`, `P-3`, `P-3h`, `P-4`, `P-4h`, `E4`, `E5`,
  and `J-adult-legal-rep` (14 pages) and `J-adult-on-behalf` (15 pages). Every remaining failure is the minor journey
  (phase 2), plus `C-25` (check answers shows no rows for the harness's one-answer draft). Improvements is 20/29.
  `D10` no longer returns early but still passes vacuously: its `?journey=change_name_legal_rep` is ignored, and the
  harness draft has no email rows. `D9` also passes vacuously, because its "is this the minor page" guard matches
  "adult or a minor?". Both are recorded in `docs/conformance.md`. Review later tightened both guards so neither can pass vacuously:
  each is now red until the harness walks the branch it measures. No
  README or CLAUDE.md text said these branches were unbuilt. The D9/D10 section of `docs/conformance.md` was the only
  such text.

## Success criteria

- Both branches walk from `/ajyourself` to check your answers with correct back links, and the summary shows
  "Your details" with each email distinguishable.
- `/ajuploadsupporting` behaves exactly as before.
- Both branches stop at check your answers with the unstored-evidence message, as own name does, until real uploads
  exist. With stored-file fixtures, unit tests show both reach payment start and submit unchanged.
- Every validation command green.
