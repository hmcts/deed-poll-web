# Plan: citizens save their application and come back to it (phase 2c of 4)

## Overview

A signed-in citizen's answers are saved in deed-poll-api, page by page, so they can leave and carry on another day or
on another device. Their draft is kept for a Delivery Manager setting, 30 days to start, then deleted (Steve,
2026-12-01). This replaces `CLAUDE.md` decision 1 ("journey answers live in the session"): the session keeps only the
sign-in and which draft is open.

**Run only when** deed-poll-api #293 (drafts) is merged (it is; #296 and admin #448 concern the admin settings screen
and are not needed here) and phase 1
(`docs/plans/20261201-citizen-sign-in.md`, web #109) is merged to master. **If #109 is still open**, branch from
`plan/citizen-sign-in` instead and open the PR against it, so it merges into #109's base rather than into a master that
lacks sign-in (check ancestry of every PR in the stack after merging). Merge `origin/master` into this branch first;
never rebase after a push.

**Submission is not in this plan**, and nor are the dashboard (phase 3) and timings (phase 4).

## Context

- The api contract: `docs/plans/20261202-citizen-2c-api-contract.json`, the citizen operations and their schemas taken
  from the spec api generates (its `OpenAPIPublisherTest`; the spec is not committed in the api repo) at master
  `0e7ee88b` plus #296, which does not touch them. Build against that file; the response fields are `id`, `answers`,
  `progress`, `citizenship`, `revision`, `created_at`, `updated_at` and `expires_at`. The operations are `POST` and `GET /citizen/applications`, and
  `GET`, `PATCH` and `DELETE /citizen/applications/{id}`. **Api built no documents operations.** Each call needs
  `ServiceAuthorization` (S2S `deed_poll_web`, as now) **and** `Authorization: Bearer <citizen access token>`.
  The wire is snake_case. What the source says and the published spec does not:
  - The spec omits the 400, 404, 409 and 413 responses, so the mock restates them from api's source (below).
  - `PATCH` requires `revision` (the draft's current one). A page save **merges** `answers`: a `null` value removes
    that field. `progress` (the page names visited) and `citizenship` are optional on `PATCH`; a `null` `citizenship`
    clears it.
  - Field names are 1 to 64 characters of `a-z`, `0-9` and `_`. A value is text, a list of text or a map of text,
    containing no NUL. The answers total at most 64 KiB of JSON. `progress` is at most 200 names of at most 128
    characters. A refusal is a **400** with `{error, fieldErrors}`.
  - A **409** body is `{error, code}` with `code` `STALE_REVISION` or `TOO_MANY_DRAFTS` (at most 10 drafts each).
  - A draft that is another citizen's, expired or unknown is the same **404** "Application not found".
  - The citizen is the IDAM userinfo `uid`; the api never accepts one from the caller, and this repo never sends one.
- This repo's adapter: `libs/deed-poll-api-client/openapi.yaml` (the consumer's view, to be replaced),
  `src/api/client.ts` (`ApiResult`, `request()` adds the S2S header ~L129–138, 401/403 mapped to `auth` ~L201–203),
  `src/api/wire.ts`, `src/api/contract.test.ts`, and the mock `src/mock/server.ts` with `fixtures.ts`.
- The journey: `libs/deed-poll-journey/src/journey/answer-store.ts` (`getJourney`, `applyAnswers` ~L168–183, which
  drops an unsubmitted `applicationId` when an answer changes, `JourneyState` ~L254–294), `engine.ts`
  (`getPageData`, `submitPage`, `getPreviousPage`), `check-answers.ts`, `uploads.ts` (bytes discarded ~L110–117).
- The app: `src/journey/journey-page.ts` (`createJourneyPage`), `src/submission/submit-application.ts`,
  `src/pages/(journey)/start-again.ts`, `src/auth/citizen-session.ts` (the access token is `signedInCitizen(...).accessToken`),
  `src/auth/session-lifetime.ts`, `src/security/parse-multipart.ts`, `src/pages/(footer)/privacy-policy.ts`.
- e2e: `e2e-tests/tests/deed-poll/walk-journey.ts`, `sign-in.ts`, `adult-own-name.spec.ts`, and
  `src/pages/__conformance/case.ts`, which reads `getJourney(req.session)`.

## Decisions (implement these, do not revisit)

1. **The api holds the answers.** Each journey GET reads the open draft; each valid POST saves that page with
   `PATCH`, sending the page's fields (`null` for a field the page offered and the citizen left blank, as `applyAnswers`
   removes it), the pages visited, and the citizenship record. The engine still works on a `JourneyState`, built from
   the draft per request. Nothing about the answers is kept in the session.
2. **The first save creates the draft** (`POST`), not "Start now", so starting and leaving writes nothing. The session
   then holds only the draft's id. `applyAnswers` no longer drops the id when an answer changes.
3. **Every call carries the citizen's bearer** as well as S2S, from the session's access token, never from a cookie.
4. **How api answers are shown** (copy in `en` and `cy`, `cy` mirroring `en` pending translation):
   - `401`: the session is over. End it as a timeout does (`session-lifetime.ts`'s path) and land on
     `/session-timed-out`.
   - `404` on the open draft: it has expired or was deleted. Clear the draft id and show a page saying the saved
     application is no longer available, with a link to start again.
   - `409 STALE_REVISION`: keep the citizen's input on the page, beside a message that the application was changed
     in another window, and do not save over it. A second post of the same page saves with the fresh revision.
   - `409 TOO_MANY_DRAFTS`: a page saying they have 10 saved applications and must finish or delete one.
   - `400`: a bug in this app (the page validates first), so show the existing "service unavailable" copy, log the
     status only, and keep the input. `413`: the answers are too large; say so on the page.
   - `403`, `429`: the existing "service unavailable" copy; never ends the session.
   - `5xx`, timeout or unavailable: keep the citizen on the page with their input and the existing "service
     unavailable" copy. **This never ends the session.**
5. **Resuming.** After sign-in with no `returnTo`, a citizen with drafts goes to the next unanswered page of the most
   recently saved one; with none, to `/journeytype`. A draft wins over the eligibility answer carried across sign-in,
   so "Start now" with a draft does not start a second application. Choosing between several drafts is phase 3.
6. **Saved until.** Each journey page shows "Your answers are saved until {date}" from the draft's `expires_at`, and a
   "Save and come back later" link to a page that says the same and how to come back; it signs nothing out.
7. **Start again** deletes the open draft (`DELETE`) before clearing the journey, so it does not linger.
8. **Uploads are unchanged.** Api built no draft documents, so files are still discarded after the check, as now.
   Record this in the PR and in `docs/ARCHITECTURE.md`; the citizen is told on the upload page that they will need to
   choose the file again when they return (copy for Steve to approve).
9. **The contract.** `openapi.yaml`'s application operations are replaced by api's five citizen operations
   (submit, fee and payment kept as they were); the 400, 404, 409 and 413 responses are restated in it from api's
   source because the published spec omits them; `wire.ts`, the adapter, the mock and `contract.test.ts` follow it. Nothing above the
   adapter sees the wire shape, as `CLAUDE.md` decision 2 requires.
10. **Privacy page.** `privacy-policy.ts` says applications are saved while in progress, deleted after the period a
    Delivery Manager sets (30 days to start) and never kept more than 90 days. **Draft copy for Steve to approve** in
    the PR.
11. **The conformance diagnostic** (`src/pages/__conformance/case.ts`) reads the citizenship record from the draft,
    still never from `answers`, and still 404s in production.

## Development Approach

- One task at a time, in order. Commit after each.
- The mock implements every new operation first, so each task's tests run against it.
- Never log an answer, a token, a `uid`, a file name, an email address or a name.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn lint
yarn build
yarn test
git diff --check
```

`yarn test:e2e` needs the IDAM simulator and Redis (README, "Services"); run it by hand at Task 5, not as a validation
command.

## Implementation Steps

### Task 1: The contract, adapter and mock
- [x] Replace `libs/deed-poll-api-client/openapi.yaml`'s application operations with api's citizen ones (decision 9; `GET /applications/{id}` stays with submit as the reference/status read, since drafts carry no reference);
  update `wire.ts`, `client.ts` (the bearer, decision 3; the 401, 404 and 409 kinds) and `contract.test.ts`.
- [x] The mock (`src/mock/server.ts`) implements them in memory, owner-scoped by a bearer it accepts, with a scenario
  for each answer in decision 4. Tests beside each.

### Task 2: Answers saved through the api
- [x] `JourneyState` from the draft, page saves through `PATCH`, the first save creating the draft (decisions 1 and 2),
  in `src/journey/journey-page.ts` and the journey library; `applyAnswers` keeps the id.
- [x] Decision 4's handling, each with a test; an api 5xx proven not to end the session.
- [x] `start-again.ts` deletes the draft (decision 7). `submit-application.ts` reuses the draft's id.

### Task 3: Resuming and saved-until
- [ ] Decision 5 at the post-sign-in landing, and decision 6's line and page, with tests.

### Task 4: Uploads and the privacy page
- [ ] Decision 8: uploads stay as they are; add the upload-page sentence and record it in the docs.
- [ ] Decision 10's privacy copy, with its test updated.

### Task 5: e2e, conformance and docs
- [ ] e2e: start, answer three pages, sign out, sign in again, land on the next unanswered page with the answers
  kept; the expired-draft page. Run `yarn test:e2e --workers=1` by hand.
- [ ] Decision 11. Run the conformance suites one file at a time, as `docs/conformance.md` describes, and record
  them against the phase 1 figures there.
- [ ] `CLAUDE.md` decision 1, `docs/ARCHITECTURE.md` and `docs/DEPLOYMENT.md` updated.

## Success criteria

- A citizen can leave and come back to their application, on another device, until it expires; nothing about their
  answers is held in the session; every validation command green; e2e green by hand.
