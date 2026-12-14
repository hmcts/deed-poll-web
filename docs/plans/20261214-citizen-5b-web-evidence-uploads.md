# Plan: citizens upload their evidence, web half (phase 5b)

## Overview

The upload pages (`/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult`) check a file and then throw its
bytes away, so the upload evidence gate (`docs/plans/completed/20261213-upload-evidence-gate.md`) stops every
application with an upload page at check your answers. deed-poll-api phase 5a (hmcts/deed-poll-api
`docs/plans/20261214-citizen-5a-api-evidence-uploads.md`) adds the citizen upload routes. This plan sends each file's
bytes there as it is attached and keeps the `documentId` the api returns. **That is the gate's only way past**, so the
gate itself does not change.

Every decision below was settled by Steve on 2026-12-14.

**Depends on phase 5a.** The contract is the pinned copy of deed-poll-api's generated document from that branch
(hmcts/deed-poll-api#315 at `12c0a654`, the `/citizen/**` paths only), `docs/plans/20261214-citizen-5b-api-contract.json`. Against an api without phase 5a every upload answers "not
available", and nothing else changes.

## Context (read these before changing anything)

- `CLAUDE.md` (decision 1: no store here; decision 2: one adapter, `ApiResult`, never throws), `.claude/rules/frontend.md`,
  `.claude/rules/testing.md`.
- `src/journey/upload-page.ts` (attach, withdraw, refuse: the one handler both upload pages share),
  `src/pages/(journey)/ajuploadsupporting.ts`, `src/pages/(journey)/consentlettertolodgeonbehalfofanadult.ts`,
  `src/security/parse-multipart.ts`.
- `libs/deed-poll-journey/src/journey/uploads.ts` (`MAX_UPLOAD_BYTES`, `MAX_UPLOAD_FILES`, `ALLOWED_UPLOAD_MIME_TYPES`,
  `checkUpload`, `HeldFile`, `isStored`, `removeUpload`), `answer-store.ts` (`uploads` lives in the session's journey
  state, not in the draft's answers), `check-answers.ts` (`submissionBlocker`, `firstUnstoredUploadPage`).
- `libs/deed-poll-api-client/openapi.yaml`, `src/api/client.ts` (the legacy `uploadDocument` on
  `/applications/{id}/documents`, S2S only, unused), `src/api/wire.ts`, `src/mock/server.ts`, `contract.test.ts`.
- `src/pages/applications/[id]/continue.ts` and the sign-in resume (how an opened draft becomes the journey), the
  dashboard's "New application" action, `src/submission/submit-application.ts` and `src/payment/payment-return.ts`.
- `docs/external-dependencies.md` ("Documents" row in the deed-poll-api table).

## Decisions (implement these, do not revisit)

1. **Each file goes to the api as it is attached.** `upload-page.ts` sends the accepted file's bytes, its name, its
   declared type and the page's field name to `POST /citizen/applications/{id}/documents` for the session's open draft,
   with a fresh UUID as `Idempotency-Key`. Only a 201 or 200 adds a `HeldFile`, whose `id` and `documentId` are both
   the api's id. The bytes are never kept in the session or on disk, and the adapter does not retry on its own.
   No open draft id in the session is the "session over" outcome the journey already has.
2. **Withdrawing a file deletes it at the api.** The remove action calls
   `DELETE /citizen/applications/{id}/documents/{documentId}` and removes the `HeldFile` only after a 204. A 404 counts
   as removed. Any other failure re-renders the page with "We could not remove the file. Try again." and keeps it listed.
3. **The api's list is the truth.** When a draft is opened (the dashboard's continue, the resume after sign-in), and
   before check your answers decides whether there is a blocker, the journey's `uploads` are rebuilt from
   `GET /citizen/applications/{id}/documents`, grouped by field. A failed list read is the "unavailable" page the
   journey already has. It is never an empty list, which would pass a required page with no evidence.
4. **Accepted types narrow to the api's five**: `application/pdf`, `image/jpeg`, `image/png`, `image/tiff` and
   `application/vnd.openxmlformats-officedocument.wordprocessingml.document`. `ALLOWED_UPLOAD_MIME_TYPES`, the inputs'
   `accept` attribute and both pages' hint text change together. The hint becomes "You can upload PDF, JPG, PNG, TIFF or
   Word (.docx) files." The `disallowed-type` refusal names the same five. Record in the Done-as note which
   conformance parity checks change, because the captured service accepted more. Do not edit `.business_context/`.
5. **Limits stay where they are and match the api**: 10 files per page and 7 MB per file, checked here first as
   today. The api's own refusals are mapped to page copy, never shown raw:
   - 400 `DOCUMENT_TYPE`: `disallowed-type`.
   - 400 `DOCUMENT_TOO_LARGE`: `too-large`.
   - 400 `DOCUMENT_EMPTY`: `empty`.
   - 400 `DOCUMENT_CONTENT`: a new `unreadable-content`, "The selected file could not be checked. Upload a PDF, JPG, PNG,
     TIFF or Word (.docx) file that is not password protected."
   - 409 `DOCUMENT_LIMIT_FIELD`: `too-many-files`.
   - 409 `DOCUMENT_LIMIT_DRAFT` or `DOCUMENT_LIMIT_CITIZEN`: a new `storage-limit`, "You have uploaded as much as you can
     for your applications. Remove a file you do not need, or delete an application you are not using."
   - 409 `DOCUMENT_CAPACITY`, 503, a timeout or unreachable: a new `upload-unavailable`, "Sorry, we cannot accept
     files at the moment. Try again later."
   - Anything else: `upload-unavailable` too, with the outcome kind (never the body) logged.
   - The 409 `OPERATION_REUSED` cannot happen with a fresh key per request; treat it as `upload-unavailable`.
6. **The dashboard's "New application" handles the api's limit.** `POST /citizen/applications` answering 409
   `TOO_MANY_DRAFTS` renders `/applications` with an error summary: "You already have 3 applications in progress. Finish
   or delete one before you start another." It does not create anything or move the open draft.
7. **The gate does not change.** `submissionBlocker`, the submit path's second check and their copy stay as written. A
   held file is stored only when it carries the api's `documentId`. There is still no switch.
8. **The legacy route goes.** `uploadDocument` and `/applications/{id}/documents` are removed from the adapter,
   `openapi.yaml` and the mock. The three new operations are added from the contract file, snake_case on the wire and
   camelCase above the adapter (`mime_type` → `mimeType`, `size_bytes` → `sizeBytes`). `wire.ts` stays unexported.
9. **The mock implements the three routes**, holding metadata only (the bytes are counted, then dropped), with the
   api's limits and codes, owner scoping, `TOO_MANY_DRAFTS` on the fourth draft, and a control-endpoint seed for "the
   api refuses the next upload with code X" so e2e can see a refusal.
10. **Welsh.** Every new or changed string (decisions 2, 4, 5 and 6) gets the English in `cy` with `// TODO(welsh)` and is
    listed in `docs/external-dependencies.md` under a new "Welsh strings awaiting translation (5b)" table.
    `assertMirroredCopy` must still pass.
11. **Never log** a file name, an applicant's data, the draft id, the api's document id or an api response body.
    Outcome kinds only.

## Constraints

- Run every command in the foreground. If `yarn test` reports a failure in a file this plan did not touch, re-run once
  with `yarn test:force` before treating it as real, and record it if it persists.
- Keep `contract.test.ts` meaningful: the adapter must match `openapi.yaml` both ways. Do not loosen the test.
- Do not run `yarn dev` (it starts docker compose and collides with the shared Redis on 6379).
- Do not change the upload gate's rule (decision 7) or the payment and submit order.

## Development Approach

- One task at a time, in order. Commit after each, with a message naming it.
- Test both arms of every adapter call: the adapter never throws, so every failure is a value the page must handle.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn lint
yarn build
yarn test
git diff --check
```

## Implementation Steps

### Task 1: Contract, adapter and mock
- [x] `openapi.yaml` from the contract file: the three document operations and `TOO_MANY_DRAFTS` on create; the legacy
  route removed (decision 8). Wire schemas, domain types and the three adapter functions.
- [x] The mock's routes, limits and refusal seed (decision 9).
- [x] Tests: each operation's success and every documented refusal parse; the adapter returns `ApiResult` failures for a
  timeout and an unreachable api; `contract.test.ts` green; the mock refuses another citizen's draft, the eleventh file
  on a field and the fourth draft.

### Task 2: The upload pages
- [x] Attach sends the bytes and keeps the api's id (decision 1); withdraw deletes at the api (decision 2); the refusal
  mapping and its copy (decision 5); the narrowed types, `accept` and hint (decision 4).
- [x] Tests: a 201 adds a stored file; every refusal code renders its copy as a 200 with the error anchored to the
  input; a timeout keeps nothing; withdraw after a 204 and a 404 removes, after a 503 keeps it with the error; a
  `.doc` and a `.xlsx` are refused here before any api call; no file name in any log line (captured console).

Done as: `upload-page.ts` sends each accepted file through `uploadDocument` and holds it only on a 201/200, with
the api's id as both `id` and `documentId`; a 401 on either call ends the session. Withdraw deletes at the api first
and a file with no `documentId` is only forgotten. The "hint" of decision 4 is each page's `formats` line, now "You can
upload PDF, JPG, PNG, TIFF or Word (.docx) files."; the field hint ("Please upload a single file…") is unchanged. No
conformance parity check changes: `parity/pages.test.js` compares reachability and headings and `parity/fields.test.js`
field types, none of which this touches. Integrity I-3 (a bounded `accept` list) still holds with five types. What
differs from the captured service, and is not measured, is the format line and that `.doc`, spreadsheets, ODF, RTF,
CSV and plain text are now refused. The Welsh table for the new and changed strings is Task 4's (decision 10); each
carries `// TODO(welsh)`. The "you will need to choose your files again" line stays until Task 3 makes it untrue.

### Task 3: Opening a draft, the dashboard limit and the gate
- [x] Rebuild `uploads` from the api's list on continue, on sign-in resume and before check your answers (decision 3).
- [x] The dashboard's `TOO_MANY_DRAFTS` (decision 6).
- [x] Tests: a resumed draft shows its files and check your answers then offers payment; a failed list read renders the
  unavailable page, never an empty list; an application with stored files passes the gate and one with a file but no
  `documentId` is still blocked; the fourth "New application" shows the error and creates nothing.

Done as: `openDraftUploads` (`src/journey/draft-session.ts`) replaces the journey's `uploads` with the api's list,
grouped by field, each file's `id` and `documentId` the api's id. A failed read is a `DraftFailure` and leaves `uploads`
as it was, never `{}`. Continue calls it after opening the draft; check your answers through a new `load` option on
`createJourneyPage` (GET and POST, so only that page pays for the call); `/pay` after `openDraft`, because its
`payForJourney` runs the same gate. The sign-in resume calls it too, but keeps that route's rule that a sign-in never
fails on the api: a failed read is logged and the files stay unknown (`uploads` unset), so both upload pages (a `load` that reads the list only while `uploads` is unset) and check your answers read them
again before drawing a list or deciding the gate and the submit path still refuses a session with no record of them. The submit path and
`/payment-return` are unchanged (decision 7). "New application" creates nothing itself: the draft is created by the
first page's save, so `TOO_MANY_DRAFTS` there (and on any create) is the `too-many` failure, which now redirects 303 to
`/applications?notStarted=too-many-drafts`, where the error summary is shown. That replaces the old "You have 10 saved
applications" notice, which was out of date. Both upload pages lose the "you will need to choose your files again" line,
now untrue; removed rather than reworded, so it adds no Welsh string. The one new string, `tooManyDrafts`, is English
in `cy` with `// TODO(welsh)`, for Task 4's table.

### Task 4: e2e and docs
- [x] Extend `e2e-tests/tests/deed-poll/adult-own-name.spec.ts` (and the on-behalf spec) to upload a PDF, see it listed,
  remove one, and reach payment; add a refusal case through the mock seed. Run `yarn test:e2e --workers=1` by hand and
  record the result. Port 3200 may be held by another worktree's older mock: if so, run this worktree's mock on 3201
  (`DEED_POLL_API_MOCK_PORT=3201 yarn mock:api`), start the app with `DEED_POLL_API_URL=http://localhost:3201
  REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false` and `AZURE_CONFIG_DIR` set to an empty directory
  (`docs/PIPELINES.md`), run the suite with `DEED_POLL_API_MOCK_URL=http://127.0.0.1:3201`, and stop every server you
  started afterwards. Check port 3000 is free first; never stop a server you did not start.
- [x] Docs: `CLAUDE.md` decision 1 ("Uploaded files are still discarded…" becomes what is true now) and the upload
  comments in `uploads.ts` and `upload-page.ts`; `docs/external-dependencies.md` (the Documents row: built, depends on
  5a and on staging being switched on per environment, which demo cannot do); the Welsh table (decision 10).

Done as: the shared walk (`walk-journey.ts`) attaches a file by mistake on `/ajuploadsupporting`, sees it listed,
removes it, attaches the real one, and `expectReadyToSubmit` replaces `expectStoppedAtCheckAnswers`: no blocker heading,
and Submit is offered. The own-name spec gets its four payment walks back from git history (success, pending, failure
and retry, payments unavailable). The success walk also seeds `DOCUMENT_CONTENT` through `/__mock/refuse-upload`, sees
the error anchored to the input with the refused file not listed, and still pays. The on-behalf spec pays to the
confirmation with its stored consent letter. The legal-rep spec asserts only that it is ready to submit.
`/application-not-sent` and `/payment-problem` are still visited directly.

E2E result, 2026-12-14: `yarn test:e2e --workers=1` against this worktree's mock on 3201 (3200 was held by another
worktree's mock) passed 31/31. A first run failed the two payment hand-overs: the app had been started with
`DEED_POLL_API_URL=http://127.0.0.1:3201`, the mock names its card page `localhost:3201`, and `approvePaymentRedirect`
refused the origin. Start the app with `http://localhost:3201`, the name the mock uses, not the `127.0.0.1` this task
says.

Docs: `CLAUDE.md` decision 1, `README.md`, `docs/ARCHITECTURE.md` (uploads), `docs/conformance.md` (the uploads
section, now recording the narrowed types and that no suite moves), the Documents row in
`docs/external-dependencies.md` (5a first, `DOCUMENT_STAGING_ENABLED` per environment, demo cannot) and its new "Welsh
strings awaiting translation (5b)" table.

## Success criteria

- A file the citizen attaches is stored by the api and listed with its `documentId`; withdrawing it removes it there.
- An application whose evidence is stored reaches payment; the gate still blocks anything else.
- A resumed draft shows exactly the files the api holds.
- Every validation command green, and the e2e result recorded.
