# Plan: pay with GOV.UK Pay through the real api, then submit

## Overview

The citizen's payment journey was built against this repo's own mock, and it does not match the api it now has to
use. Web submits first and pays afterwards, through mock-only `/applications/{id}/fee|payment|submit` operations that
carry no citizen token. deed-poll-api (merged 2026-12-09: #301, #303, #304) serves
`POST|GET /citizen/applications/{id}/payment` and `POST /citizen/applications/{id}/submit` under the citizen's bearer.
It holds the GOV.UK Pay key and the fee, and refuses to submit an unpaid draft. So the journey has to change order, not
only its client.

This plan replaces `docs/plans/fees-and-pay-2-web-cutover.md`, which assumed CFT Fees & Pay and an anonymous applicant.
Payments now go to GOV.UK Pay directly from the api (Steve, 2026-12-08), and the applicant is signed in (#109).

## Context

| What | Where |
|---|---|
| The api's contract, pinned | `docs/plans/20261210-govuk-pay-api-contract.json`: the `/citizen/**` paths of deed-poll-api `81f91e06`, generated 2026-12-10 by its `OpenAPIPublisherTest`. **This is the source of truth for every shape in this plan.** The published copy in hmcts/cnp-api-docs is from 2026-09 and has no citizen paths: do not use it |
| How the api behaves | deed-poll-api `docs/CITIZEN-PAYMENT.md` ("What web must build") and `docs/CITIZEN-SUBMIT.md`, summarised in decisions 3 to 7 below |
| Today's payment flow | `src/payment/*.ts`, `src/pages/(payment)/*` |
| Submit | `src/pages/(journey)/check-answers.ts`, `src/submission/submit-application.ts`, `src/submission/submit-once.ts`, `src/submission/application-reference.ts` |
| Session state | `libs/deed-poll-journey/src/journey/answer-store.ts` (`applicationId`, `reference`, `paymentChecks`, `isSubmitted`), `libs/deed-poll-journey/src/journey/journey-paths.ts` (`FEE_PATH`), `src/journey/journey-page.ts:149` (submitted → `/payment-return`), `src/auth/session-lifetime.ts:75`, `src/auth/citizen-session.ts` (`signedInCitizen`) |
| Adapter, wire, mock | `libs/deed-poll-api-client/src/api/client.ts`, `src/api/wire.ts`, `src/api/contract.test.ts`, `openapi.yaml`, `src/mock/server.ts` |
| Redirect origins and CSP | `src/payment/payment-origins.ts`, `docs/ARCHITECTURE.md` (CSP section), `docs/external-dependencies.md` item 12 |
| e2e | `e2e-tests/tests/deed-poll/adult-own-name.spec.ts`, `e2e-tests/tests/helpers/walk-journey.ts` (`payAndReturn`), `e2e-tests/tests/helpers/mock-api.ts` (scenarios) |
| Rules | `CLAUDE.md` (the adapter, the session, "the API owns payment"), `docs/ARCHITECTURE.md` |

## Decisions (implement these, do not revisit)

1. **Pay, then submit** (Steve, 2026-12-10). Check your answers → start a payment (api) → GOV.UK Pay → back to web at
   `/payment-return/{draftId}` → web reads the payment, and when it is `success` submits → confirmation with the
   reference. There is no fee page in between: GOV.UK Pay shows the amount. Failed and pending have their own pages
   (decision 9).
2. **The contract is the pinned JSON, and nothing else.**
   - `openapi.yaml` loses `GET /applications/{id}`, `POST /applications/{id}/submit`, `GET /applications/{id}/fee` and
     `POST|GET /applications/{id}/payment`.
   - It gains `POST|GET /citizen/applications/{id}/payment` and `POST /citizen/applications/{id}/submit`, copied from
     the JSON with their schemas: `PaymentResponse`, `SubmitApplicationResponse`, `DraftError` (now with
     `PAYMENT_ALREADY_USED`) and `ApiError`.
   - The api's wire fields are **camelCase** (`nextUrl`, `amountPence`, `state`, `reference`). The client follows the
     contract. Update `CLAUDE.md`'s "wire fields are snake_case" sentence to say which operations are which, rather
     than renaming anything.
   - `/applications/{id}/documents` is out of scope and stays as it is.
   - The header comment calling submit, fee and payment "still this app's proposal" goes.
   - `contract.test.ts` keeps pinning `IMPLEMENTED_OPERATIONS` and `WIRE_SCHEMAS` both ways.
3. **Every new operation sends the citizen's bearer**, `signedInCitizen(session)?.accessToken`, as the draft operations
   do. `getApplication`, `getFee` and the token-less `submitApplication`, `createPayment` and `getPaymentStatus` are
   deleted, with their mock routes and `MOCK_FEE`. Nothing calls a non-citizen application route any more.
4. **Starting a payment** (`POST …/payment`, no body).
   - The return URL is the api's own configuration, which appends `/{draftId}`. `src/payment/return-url.ts` and the
     `return_url` body go.
   - Before starting, check your answers keeps today's completeness check (`submissionBlocker`) and creates the draft
     if there is none, as `submit-application.ts` does now. It no longer submits.
   - The answer:
     - 201, or 200 with a `nextUrl`: `approvePaymentRedirect(nextUrl)`, then 303 to it.
     - 200 with `state: success` and no `nextUrl`: already paid, so 303 to `/payment-return/{draftId}`, which submits.
     - 503: the payments-unavailable page (decision 9).
     - 404: back to check your answers.
   - Never log, store or forward `nextUrl` beyond that redirect.
5. **Reading a payment** (`GET …/payment`). The states map, in one exhaustive `switch` with a `never` default (keep
   `payment-status.ts`'s pattern):
   - `success` → paid
   - `failed`, `cancelled`, `error` → not paid
   - `created`, `started`, `submitted`, `capturable`, `unknown` → checking
   - `not_started` → no payment (back to check your answers)

   A 404 is "no application". A 503 or any other failure is checking, as today, capped by `MAX_PAYMENT_CHECKS`.
6. **The return route is `/payment-return/[draftId]`, and the id in the path is only a lookup key.**
   - If the session holds a draft id and the path's differs, the session's wins: redirect to its own return path.
   - If the session holds none (the session expired and the citizen signed in again), read `GET …/payment` with the
     path's id under the citizen's token. The api answers 404 for anyone else's draft, so only a 200 may put the id
     into `state.applicationId`. A 404 goes to the start page with nothing set.
   - **The payment binding cookie and `restoreBoundApplication` are removed** (`src/payment/payment-binding.ts`).
     Sign-in plus the api's owner-scoped 404 replace them, and the binding's restore used the non-citizen
     `getApplication`. Never rehydrate answers from anything but the draft read.
   - `session-lifetime.ts` sends an expired session on any `/payment-return/…` path to sign in with `returnTo` that
     path. It no longer depends on the binding.
   - `/payment-return` with no id redirects to the session's own return path, or check your answers when there is none.
7. **Submitting on return** (`POST …/submit`, no body).
   - 201 or 200: store `reference` in `state.reference`, regenerate the session as check your answers does today,
     and 303 to `/confirmation`. 200 is the api's replay: same reference, nothing created.
   - 402 (the body never says why): read `GET …/payment` again and route by decision 5.
   - 409 `STALE_REVISION`: submit once more, then the problem page.
   - 409 `PAYMENT_ALREADY_USED`, 400 or 404: the problem page. None should be reachable through the pages.
   - 503: the payments-unavailable page.
   - Keep `submit-once.ts`'s latch around the call. Add `PAYMENT_ALREADY_USED` to `DraftConflict`'s codes. Give the
     adapter a `payment-required` error kind for 402, as it has for 409, instead of `unknown`.
8. **Confirmation and "submitted".**
   - `/confirmation` needs `isSubmitted(state)` and shows `state.reference`. It no longer asks about the payment: once
     submitted, the api's payment routes answer 404.
   - `application-reference.ts` loses its `getApplication` fallback. Where a draft id is held without a reference, it
     uses the submit replay (decision 7's 200). That is the only citizen read of a reference.
   - `journey-page.ts` sends a submitted session to `/confirmation`, not `/payment-return`.
   - `/pay` becomes POST-only, the "Try again" target that starts a new payment (decision 4). The api replaces only a
     payment that ended unpaid. Its GET redirects to check your answers, and its fee copy ("Your application has been
     sent") goes. `FEE_PATH` stays as `/pay`; check your answers' `next` is no longer `/pay`.
9. **Wording** (Steve, 2026-12-10; to be fine-tuned in AAT).
   - Failed (`/payment-failed`):
     - h1 "Your payment was not taken"
     - "You have not been charged. Your answers are saved."
     - a "Try again" button posting to `/pay`
     - no reference, because there is none yet
   - Pending (`/payment-pending`):
     - h1 "We are still checking your payment"
     - "Your application has not been sent yet."
     - "Do not pay again. This usually takes a few minutes."
     - a "Check again" link to the session's `/payment-return/{draftId}`
     - keep the automatic re-check up to `MAX_PAYMENT_CHECKS`
   - Payments unavailable (new, `/payment-unavailable`): h1 "Sorry, you cannot pay at the moment", "Your answers are
     saved. Try again later."
   - Problem (new, `/payment-problem`): h1 "Sorry, there is a problem with your application", "Do not pay again.
     Contact us and give the date you paid." Leave the contact details as this service's existing contact text.
   - Every string has an `en` and a machine-drafted `cy`, per `docs/external-dependencies.md`'s Welsh review item.
     List the new strings there for review.
10. **The GOV.UK Pay origin.** GOV.UK Pay's card pages are on `https://card.payments.service.gov.uk`, for sandbox and
    live alike. Set `PAYMENT_REDIRECT_ORIGINS` to it in `charts/deed-poll-web/values.aat.template.yaml` and
    `values.preview.template.yaml`, beside `WEB_PUBLIC_URL`. Mark `docs/external-dependencies.md` item 12 as resolved,
    to be confirmed against the first real `nextUrl` in AAT. Production stays unset, so it refuses every redirect
    (`payment-origins.ts`'s existing rule).
11. **The mock speaks the api's contract.** `src/mock/server.ts` implements the three operations owner-scoped by the
    bearer it already accepts:
    - start answers 201 with a `nextUrl` to its stand-in card page `/__mock/pay/{ref}`, and is idempotent while a
      payment is not finished;
    - status follows decision 5's states;
    - submit answers 402 until the payment is `success`, then 201 with a reference, and 200 with the same reference
      on replay;
    - after submit, the payment routes answer 404.

    Keep the scenarios `happy-path`, `payment-success` and `payment-failure`, and add `payment-pending`, which stays
    `started` until the stand-in page is told otherwise. The stand-in page redirects to the configured return path
    with `/{draftId}`.

## Out of scope

- Deploying web anywhere: there is no flux, Front Door or DNS for it yet.
- Uploads (`/applications/{id}/documents`).
- The citizen confirmation email's Notify template, and anything in prod (live Pay key, prod return URL).
- Any api change. The api's return URL moves to `/payment-return` in its own PR (`fix/payment-return-path`).

## Development Approach

- One task at a time, in order. Commit after each.
- The mock changes first in each task, so the task's tests run against it.
- Never log an answer, a token, a `uid`, `nextUrl`, a payment id or reference, an email address or a name.
- **Builds and tests run in the foreground only**, one at a time. Never start a build or test in the background and
  never run two at once: overlapping turbo builds have broken earlier runs.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn lint
yarn build
yarn test
git diff --check
```

`yarn test:e2e` needs the IDAM simulator and Redis (README, "Services"). Run it by hand at Task 5, not as a validation
command.

## Implementation Steps

### Task 1: The contract, adapter and mock
- [x] `openapi.yaml` per decision 2, from `docs/plans/20261210-govuk-pay-api-contract.json`. `wire.ts` schemas for the three operations, and `PAYMENT_ALREADY_USED` in `DraftConflict`.
- [x] `client.ts`: `startPayment(id, token)`, `paymentStatus(id, token)` and `submitApplication(id, token)` against `/citizen/applications/{id}/…`, and the `payment-required` kind for 402 (decisions 3 and 7). Delete `getApplication`, `getFee` and the token-less payment functions.
- [x] `src/mock/server.ts` per decision 11, with its tests. `contract.test.ts`'s `IMPLEMENTED_OPERATIONS` updated, green both ways.
- [x] If a deleted client function is still imported by a page, leave a failing call site only if this task's tests stay green. Otherwise adapt the call site minimally here and finish it in Task 2. Never keep a deleted function alive as a shim. (Adapted minimally: `paymentOutcome`, `startPayment`, `restoreBoundApplication` and `applicationReference` take the citizen's token; the last two read a reference through the submit replay; `feeToPay` is gone and `/pay` renders no amount. The old submit-then-pay order is still in place, so the mock refuses its submit with 402 until Task 2.)

### Task 2: Check your answers starts the payment, and the return submits
- [x] `check-answers.ts` and `src/submission/submit-application.ts`: the POST runs the completeness check, creates the draft if needed, and starts the payment (decision 4). It no longer submits.
- [x] `src/pages/(payment)/payment-return/[draftId].ts` (and `/payment-return` redirecting) per decisions 6 and 7, with `src/payment/pay-for-application.ts` and `payment-status.ts` reworked to decision 5's mapping. Remove `payment-binding.ts`, `return-url.ts` and their tests.
- [x] `session-lifetime.ts` per decision 6, with a test that an expired session on `/payment-return/x` is sent to sign in with that `returnTo`.
- [x] Tests for every branch of decisions 4, 5, 6 and 7, including a path id that differs from the session's, a 404 on restore, a 402 re-read, `STALE_REVISION` once and twice, and 503. (The logic is in `src/payment/payment-return.ts`, outside `pages/` so it is not mounted, and the route only turns its answer into a response. Two choices the decisions left open: a session that holds the id but whose payment read is 404 tries the submit replay before going to check your answers, because the payment routes answer 404 once a draft is submitted (decision 8); and a restore whose read fails with anything but 404 goes to `/payment-unavailable` with nothing set, because the holding page needs a session draft id. To keep the reordered flow from bouncing, the confirmation gate moved to `isSubmitted` (decision 8) and the pending, failed and `/pay` gates moved to the draft id. Their copy, and `/pay` becoming POST-only, stay with Task 3. `/payment-unavailable` and `/payment-problem` are redirect targets now, and the pages are built in Task 3.)

### Task 3: The pages and their words
- [x] `/pay` POST-only (decision 8). `payment-failed`, `payment-pending` and the new `payment-unavailable` and `payment-problem` pages per decision 9, `en` and `cy`, with template tests and axe checks as the existing payment pages have. (`pay.njk` is gone: `/pay` renders nothing, and a start that fails for any reason other than 404 goes to `/payment-unavailable`. The templates compile in `src/payment/payment-templates.test.ts`. The axe checks for the two new pages are a fourth test in `adult-own-name.spec.ts`, run by hand with the rest of that spec in Task 5.)
- [x] `confirmation.ts`, `application-reference.ts` and `journey-page.ts` per decision 8. (`application-reference.ts` and its test are deleted: after Task 2 nothing called it, and the return route's submit replay is the one citizen read of a reference. Confirmation's missing-reference copy went with it, because `isSubmitted` holds only with a reference.)
- [x] `src/payment/payment-destination.ts` and `payment-paths.ts` updated for the new pages and the `[draftId]` return path. (`pageForOutcome(outcome, draftId)` sends `paid` and `no-application` to `/payment-return/{draftId}`.)

### Task 4: Origins, chart and docs
- [x] Decision 10's chart values, and `docs/external-dependencies.md` items 12 and the Welsh review list. (`src/deployment-chart.test.ts` pins the origin in both templates and its absence from `values.yaml`. The Welsh strings are a table under "Welsh strings awaiting review". The api rows for fee resolution, state on submit and the contract are updated too, and `WEB_PUBLIC_URL` is described as what it now is: a boot check, not the return URL.)
- [x] `CLAUDE.md` (decision 2's casing sentence; the payment section describes pay-then-submit), `docs/ARCHITECTURE.md` (the payment flow and the return route) and `README.md` wherever they describe the old order, the binding cookie or the fee page. (`docs/ARCHITECTURE.md` gains "The payment flow". `docs/PIPELINES.md`, `docs/DEPLOYMENT.md` and `.claude/agents/full-stack-engineer.md` said the origin was set nowhere or named `return-url.ts`, and are corrected too.)
- [x] Add a line to the top of `docs/plans/fees-and-pay-2-web-cutover.md` saying it is superseded by this plan, and move it to `docs/plans/completed/`.

### Task 5: e2e
- [x] `walk-journey.ts`'s `payAndReturn` and `adult-own-name.spec.ts`: paid → confirmation with a reference; failed → "Your payment was not taken" → Try again → paid; pending → "We are still checking your payment" → Check again → paid. Remove the fee-page assertion ("The fee for this application is"). (`payAndReturn(page, button)` presses Submit or Try again and waits for `/payment-return/{draftId}`; there is no fee page and no `FEE_PATH`. The pending test uses `payment-pending` and switches to `happy-path` before Check again. The unavailable test uses a new mock scenario, `payments-unavailable`, which fails only the payment start with 503: under `api-unavailable` the draft read fails first and check your answers shows its own draft failure, which is correct for an api that is down.)
- [x] Run `yarn test:e2e` by hand in the foreground with the IDAM simulator and Redis up, and record the result in this task. If a spec outside payment fails because it walked through the old fee page, fix that spec's walk, not the journey. (2026-12-10: 26 passed, 0 failed, against `deed-poll-idam`, `deed-poll-redis`, this branch's mock on :3201 and the app on :3000 with `AZURE_CONFIG_DIR` empty. No spec outside payment walked the fee page. The run found one journey bug, fixed here: `POST /pay` never opened the draft, so after a failed payment the completeness check saw no answers and Try again went back to check your answers. It now calls `openDraft` before starting, and answers a failed read with the draft-failure page; `pay.test.ts` covers both.)

## Success criteria

- No web code calls `/applications/{id}`, `/submit`, `/fee` or `/payment` outside `/citizen/applications/…`.
- An application is submitted only after the api reports its payment `success`, and only by the return route.
- A refreshed or re-entered return page never starts a second payment or a second case. The api's replay answers
  are relied on, and tested in the mock.
- `yarn lint`, `yarn build`, `yarn test` and `yarn test:e2e` green.
