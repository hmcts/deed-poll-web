# Plan: no payment or submission while uploaded evidence has not been stored

## Overview

Status: implemented; `yarn test:e2e` still to be run by hand.

The OWASP assessment of 2026-12-13 (finding D1, agreed by a Copilot review) found that uploaded evidence is accepted
and then discarded:
- `src/pages/(journey)/ajuploadsupporting.ts` keeps only each file's id, name, type and size. The comment says so, and
  nothing calls the adapter's `uploadDocument`.
- `libs/deed-poll-journey/src/journey/check-answers.ts` (`isAnswered`) counts an upload page as answered when it holds
  a file.

So check-answers, payment and submission all go ahead, and a paid application can be filed with no document content.
The citizenship pages tell the applicant a caseworker will check the evidence they upload.

`deed-poll-api` has no citizen upload route yet. The adapter's `uploadDocument` targets a legacy
`/applications/{id}/documents` route with S2S only and no citizen bearer, so simply forwarding the bytes is not a fix.
Building real uploads is a later api + web piece of work.

Decisions (Steve, 2026-12-13). **Implement them; do not revisit.**

1. **Gate now, build later.** An application whose route includes an upload page cannot start a payment, and cannot
   be submitted, while any file held for that page has no stored document. Today nothing stores documents, so **every
   application on a route with an upload page stops at check-answers**. That is intended. The web app is not live in
   any environment that takes real payments, and the gate stays until real uploads exist.
2. **The future upload sets the evidence of storage.** `HeldFile` gains an optional `documentId`, the reference the
   api will return for a stored document. Nothing in this plan sets it; only the future upload will. A held file is
   *stored* only when it has a non-empty `documentId`. Do not add a flag, config value or environment variable that
   can switch the gate off: the only way past it is a stored document.
3. **Fail closed everywhere the decision is made.** The gate is a new `SubmissionBlocker` kind, returned by
   `submissionBlocker` (`check-answers.ts:93`), which `payForJourney` (`src/payment/pay-for-application.ts:34`)
   already consults. The submit path (`src/submission/submit-application.ts`, `submitPaidApplication`) must also
   refuse before calling the api, as a second check: a payment started before this change, or a crafted return
   request, must not submit unstored evidence. The refusal there says that the application cannot be sent online
   yet, logs no identifiers, and never calls `submitApplication`.
4. **Tell the citizen plainly, in English and Welsh.**
   - Check-answers shows the blocker as an error, with no way to pay. Its wording says that the service cannot
     receive documents online yet, the application has not been sent, and no payment has been taken, and gives the
     court's contact route in the service's existing contact copy.
   - The two sentences that promise a caseworker will check uploaded evidence (`citizenshipsection.ts:15`,
     `britishcitizen.ts:11`) are reworded so they no longer promise anything about uploaded files.
   - Welsh: follow the repo's existing convention for new copy awaiting translation, if there is one. Otherwise put
     the English text in `cy` with a `// TODO(welsh)` marker, and list every such string in the Done-as note.
     `assertMirroredCopy` must still pass.
5. **The upload pages stay.** Their limits and validation stay exactly as they are, so the future upload slots in
   behind them.

## Context

Read first:
- `libs/deed-poll-journey/src/journey/uploads.ts` (`HeldFile` at about line 119, `heldUploads`, `checkUpload`,
  `addUpload`).
- `libs/deed-poll-journey/src/journey/check-answers.ts` (`submissionBlocker`, `journeyRoute`, `isAnswered`, the
  `SubmissionBlocker` type at about line 294).
- `src/pages/(journey)/check-answers.ts` (how a blocker renders: `copy.blockers[kind]`, about line 227).
- `src/payment/pay-for-application.ts` and `src/submission/submit-application.ts`.
- `src/payment/payment-return.ts`: where `submitPaidApplication`'s outcomes become pages. Add the new outcome there.
- `src/pages/(journey)/ajuploadsupporting.ts`, `citizenshipsection.ts`, `britishcitizen.ts`.
- `e2e-tests/tests/deed-poll/adult-own-name.spec.ts` and `walk-journey.ts`: they walk to payment and will now stop at
  check-answers.
- `docs/conformance.md` and `test/conformance/`: parity with the captured MoJ form will drop where the journey now
  stops. Record the divergence there as a deliberate one, as the doc already does for `/ajnationalityact`.

## Acceptance criteria

- `submissionBlocker` returns the new kind when a page on the current route holds a file without a `documentId`. It
  returns null when every held file has one. A file held for an off-route page does not block.
- `POST` on check-answers with unstored evidence makes no api call: no draft creation, no payment start. It renders
  the error with no payment button.
- `submitPaidApplication` with unstored evidence returns the new outcome and never calls `submitApplication`. The
  payment-return route renders it as a page saying the application was not sent.
- With `documentId` set on every held file (a test fixture only), payment and submission behave exactly as before.
  Every existing payment and submission test still passes, given that fixture where it walks an upload route.
- The reworded sentences no longer mention checking uploaded evidence.
- `assertMirroredCopy` passes, and every Welsh placeholder is listed in the Done-as note.
- The e2e specs that walked to payment now assert the stop at check-answers. Update them, but do not run e2e as part
  of validation (see Constraints).
- `docs/conformance.md` records the divergence. `CLAUDE.md` decision 1's sentence about uploads says submission is
  gated until documents are stored.

## Constraints

- Run every `yarn` command in the **foreground**, never in the background, with a 600000 ms timeout. Never run two
  builds or test runs at once: before starting one, check `pgrep -fa 'turbo|vitest|tsc'` and wait if one is running.
- Do not start the dev servers, docker compose or Playwright. `yarn test:e2e` is run by hand afterwards.
- No api change, and no change to `openapi.yaml` or the adapter's `uploadDocument`.
- Never log personal data, file names, draft ids or tokens. Comments say why, not what.
- Biome and TypeScript strict. No new dependency.
- Never write the literal word used as ralphex's failure signal in any prose, even to say something did not occur.

## Validation Commands

Run from this repository root, in the foreground, one at a time. Green after every task.

```bash
yarn install --immutable
yarn lint
yarn build
yarn test
git diff --check
```

`yarn test` transpiles without type-checking, so `yarn build` is the type check. Test counts must not drop; record
before and after in the Done-as note.

## Implementation Steps

### Task 1: The blocker

- [x] Add `documentId?: string` to `HeldFile`, and a lib function that says whether every file held for the current
  route's upload pages is stored.
- [x] Add the blocker kind to `SubmissionBlocker` and return it from `submissionBlocker` after the existing checks.
  Its `page` is the upload page with the first unstored file.
- [x] Unit tests:
  - on-route unstored file blocks;
  - all stored passes;
  - off-route file does not block;
  - no upload page on the route passes;
  - empty `documentId` counts as unstored.

Done as (Task 1): `HeldFile.documentId?`, `isStored` in `uploads.ts`; `unstoredEvidencePage` and the
`unstored-evidence` kind in `check-answers.ts`, checked after completeness and the citizenship section. Tests 1667 →
1676 (journey lib 305 → 314). Deviations, both to keep the build and suite green: the check-answers page copy gained
an `unstored-evidence` blocker string now (Task 2 finishes it with the contact route), and its `cy` is an English
placeholder marked `// TODO(welsh)`; the `pay-for-application.test.ts` fixture now holds a stored file.

### Task 2: Check-answers, payment and submit

- [x] Check-answers: render the blocker with its English and Welsh copy, and no payment button. Prove that no api call
  is made.
- [x] `submitPaidApplication`: the second check and its new outcome. `payment-return.ts` renders it.
- [x] Update the existing payment and submission tests that walk an upload route to use stored files, and add the
  refusal tests.

Done as (Task 2): check-answers computes `unstoredEvidencePage` for a complete journey and, when it names a page, shows
the blocker in the error summary on GET too (as `evidenceErrors`, so it never hides a POST's own error) and replaces
Submit with a "cannot send" section carrying `serviceConfig`'s contact form, phone and hours. The page test runs the
real `payForJourney` against the mocked adapter and asserts no `createDraft`, `getDraft`, `saveDraft` or
`startPayment`. `submitPaidApplication` returns `{ status: "unstored-evidence" }` before the latch or any api call;
`settlePaymentReturn` sends it to a new `/application-not-sent` page (gated, contact details, "if you have paid, do not
pay again"). Tests 1676 → 1692 (journey lib 314 → 318, web 847 → 859).

Deviation: the return path never loads the draft's answers (only journey pages and `/pay` call `openDraft`, and
`draftContentNotKept` strips them), so a route-based check there would always pass, and loading the draft there would
let a 404 delete the session's draft id and break the lost-reference replay. The second check is therefore route-blind:
new `hasUnstoredUpload` in `uploads.ts` refuses any unstored held file. To stop that refusing a payment check-answers
allowed, `payForJourney` now drops an abandoned branch's held files before paying (new `onRouteUploads` in
`check-answers.ts`), as it already drops off-route answers from the draft. The `replayed` path in `payment-return.ts`
(a session with no draft id whose payment read is a 404) still calls the submit replay directly; the api answers it
only for a draft already submitted.

Welsh placeholders (English text in `cy`, marked `// TODO(welsh)`): check-answers `blockers["unstored-evidence"]`,
`cannotSendHeading`, `cannotSendBody`; `application-not-sent` `title`, `body`, `doNotPayAgain`.

### Task 3: Copy, e2e specs and docs

- [x] Reword the two sentences, in English and Welsh.
- [x] Update the e2e specs to stop at check-answers.
- [x] Update `docs/conformance.md` and `CLAUDE.md` as the acceptance criteria say.
- [x] Final gate: run the full validation commands. Write a "Done as" note per task: test counts before and after, the
  Welsh placeholders, and any deviation. List for Steve: the e2e run to do by hand, and the later api + web upload
  work this gate waits for.

Done as (Task 3): the two sentences end at "your application can still continue" (`citizenshipsection.ts`
`continueAnyway`, `britishcitizen.ts` hint). The Welsh is the existing translation cut at the same point, so it adds no
new Welsh placeholder. A page test for each asserts that neither language mentions a caseworker or an upload.
`walk-journey.ts` swaps `submitFromCheckAnswers` and `payAndReturn` for `expectStoppedAtCheckAnswers`, which checks the
error summary, the "cannot send" heading and that there is no Submit button. `adult-own-name.spec.ts` is now one journey
test: sign in, Welsh, walk, stop, reload, stop again, then direct visits to `/application-not-sent` and
`/payment-problem` with axe. `docs/conformance.md` records the divergence. No suite walks past `/check-answers`, so
the scorecard is not expected to move. `CLAUDE.md` decision 1 says payment and submission are gated until a held file
has a stored `documentId`. Tests 1692 → 1694 (web 859 → 861). Lint, build, test and `git diff --check` all pass.

Deviation: the pending, failed-and-retry and payments-unavailable e2e walks are removed rather than rewritten. Every
branch reaches the required `/ajuploadsupporting`, so no browser journey can start a payment now. They come back from
git history (3b5ca31) when uploads exist. Not part of this change: a standalone `tsc` over `walk-journey.ts` reports
the existing `/placeofbirth` step's `selectOption` returning `string[]` where the step type wants `void`. Playwright
does not type-check, so it does not block the run.

All Welsh placeholders in this plan (English text in `cy`, marked `// TODO(welsh)`): check-answers
`blockers["unstored-evidence"]`, `cannotSendHeading`, `cannotSendBody`; `application-not-sent` `title`, `body`,
`doNotPayAgain`.

Review fixes: a session restored on the return route after signing in again holds no record of its files, so
`hasUnstoredUpload` alone let it submit. `submitPaidApplication` now also refuses `state.uploads === undefined`;
`payForJourney` always records the files before handing over to payment. `payForJourney` drops off-route files
only after the draft has dropped its off-route answers, so a payment that fails to start leaves them in place.
`cannotSendBody` (identical to the blocker string) and `isEvidenceUnstored` are gone: the "cannot send" section shows
the blocker text and renders on `evidenceErrors`. The Welsh placeholders are now check-answers
`blockers["unstored-evidence"]` and `cannotSendHeading`; `application-not-sent` `title`, `body` and `doNotPayAgain`.
They are also listed in `docs/external-dependencies.md`. Tests 1694 → 1699 (journey lib 318 → 319, web 861 → 865).

For Steve:
- Run `yarn test:e2e` by hand (with `deed-poll-idam` started). It should show `adult-own-name.spec.ts` stopping at
  check-answers, and `save-and-return.spec.ts` unchanged.
- The later work this gate waits for: a citizen upload route in `deed-poll-api` (citizen bearer + S2S, returning a
  document id), then the web upload that sets `HeldFile.documentId` (replacing the discard in `ajuploadsupporting.ts`,
  and the adapter's legacy `uploadDocument`). After that, restore the payment e2e walks. Also confirm that the api
  answers the submit replay on the `replayed` return path only for a draft already submitted (Task 2 note).

