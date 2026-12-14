# Plan: start-again cannot be undone by a delayed session write

## Overview

Status: done (2026-12-13).

The OWASP assessment of 2026-12-13 (finding D2, confirmed by a Copilot review that reproduced it in memory) found a
session-lifecycle gap. A signed-in citizen's `POST /start-again` deletes the draft and clears the journey, but keeps
the same session record. Between two live requests the session store lets the last write win
(`src/auth/guarded-session-store.ts`, documented in its header). So a slower request that read the session before
start-again can write back the old `applicationId` and `paymentHandedOver`.

The idle timeout then has an exception for a citizen coming back from GOV.UK Pay (`src/auth/session-lifetime.ts`,
`isSlowPayerReturn`). It ends the session here but **leaves IDAM's session alone** and sends the browser straight back
through sign-in. With the marker restored, a request to `/payment-return/<old id>` within 90 minutes of the hand-over
takes that exception. On a shared browser where IDAM single sign-on is still live, the next person is signed back in
as the previous citizen without entering credentials.

**Limits, which this plan does not change:** the deleted api draft is not restored, and api ownership checks still
apply. The earlier variants (an ordinary draft-read 404, regeneration after submit) are already blocked.

Decisions (Steve, 2026-12-13, on Aspen's recommendation). **Implement them; do not revisit.**

1. **A signed-in start-again gives the browser a new session id.** After the draft is deleted (or found already gone),
   regenerate the session and carry **only** the citizen's sign-in record across. The old record is destroyed by the
   regeneration, so the store refuses any later write to it (an update of a missing key is refused). The journey and
   the eligibility answer are not carried, exactly as today's clear does.
2. **A delayed response for the old id must fail closed.** If it re-sets the old cookie, the browser presents an id
   with no record and is treated as signed out (sent to sign in), never as any citizen. That is acceptable.
3. **The payment hand-over marker only ever describes the journey's current draft.** Anything that replaces or clears
   `applicationId` also clears `paymentHandedOver`. `isSlowPayerReturn` already compares the two; keep that check.
4. **Out of scope:** the general last-write-wins behaviour between two live requests (it is documented and deliberate
   for answers); start-again for a visitor who is not signed in (it already destroys the session); any api change.

## Context

Read first:
- `src/pages/(journey)/start-again.ts`, the route being fixed.
- `src/security/regenerate-session.ts`, which carries everything, so it is the wrong helper here unless it gains a
  "carry only" option.
- `src/auth/citizen-session.ts` (`signIn` regenerates and carries only eligibility; the record kept under `SESSION_KEY`).
- `src/auth/guarded-session-store.ts`: `UPDATE` returns -1 for a missing key; destroy is a plain `DEL`.
- `src/auth/session-lifetime.ts` (`isSlowPayerReturn`, `EXEMPT_PATHS`, `endSession`).
- `src/payment/pay-for-application.ts:71`, where the marker is set.
- `libs/deed-poll-journey/src/journey/answer-store.ts`: `clearJourney`, `paymentHandedOver` at about line 285, and
  everywhere `applicationId` is assigned.

`src/auth/guarded-session-store.test.ts` runs against a real Redis on 127.0.0.1:6379 and skips when none is reachable.
The regression test for the race must not depend on that skip: it has to run in `yarn test` here. Use the store with
an in-memory Redis double if the repo has one, or drive `express-session` with the real `GuardedSessionStore` over a
minimal in-process fake implementing only the commands the store uses. Do not add a dependency for it.

## Acceptance criteria

- After a signed-in start-again, the browser holds a new session id. The old id's record no longer exists, and the new
  record holds the citizen's sign-in and no journey, draft id, hand-over marker or eligibility.
- **The race, reproduced as a test:** request A reads the session; start-again completes on the same session; A's save
  then runs. Afterwards no session record holds the old `applicationId` or `paymentHandedOver`, and A's save is refused
  (or writes only to a record that no longer exists), not resurrected.
- With the old cookie presented after that, the request is treated as signed out: redirected to sign in, never served
  as either citizen.
- An idle return to `/payment-return/<old id>` after start-again ends the IDAM session (takes the ordinary
  timed-out path), not the slow-payer exception.
- A hand-over marker never survives a change of `applicationId` (unit test on every assignment path found).
- A delete failure still keeps the journey, as today (plan decision 7 of the sign-in plan): no regeneration then.
- Existing start-again, sign-in, timeout and payment-return tests pass unchanged, unless one asserts the old
  same-session behaviour; then update it and say why in the Done-as note.

## Constraints

- Run every `yarn` command in the **foreground**, never in the background, with a 600000 ms timeout. Never run two
  builds or test runs at once: before starting one, check `pgrep -fa 'turbo|vitest|tsc'` and wait if one is running.
- Do not start the dev servers or docker compose (they collide with the sister repo's Redis on 6379).
- Never log a session id, token, draft id or any personal data. Comments say why, not what.
- Keep to the repo's Biome rules and TypeScript strictness. No new dependency.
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

`yarn test` runs vitest, which transpiles without type-checking, so `yarn build` is the type check. Test counts must not
drop; record before and after in the Done-as note.

## Implementation Steps

### Task 1: Regenerate on start-again, carrying only the sign-in

- [x] Give the session code one way to regenerate carrying only named keys (a parameter on `regenerateSession`, or a
  small helper beside `signIn`), saved before it resolves, as `regenerateSession` already does. It keeps the
  never-rejects contract: a failed regeneration falls back to today's clear-and-save, and is logged without
  identifiers.
- [x] Use it in the signed-in branch of `start-again.ts` after a successful (or not-found) delete. Leave the
  delete-failure branch as it is.
- [x] Clear `paymentHandedOver` wherever `applicationId` is replaced or cleared.
- [x] Tests:
  - the new id;
  - what the new record holds and does not hold;
  - the old record gone;
  - the delete-failure branch unchanged;
  - the marker cleared on every `applicationId` change.

Done as: `startAfresh` in `src/auth/citizen-session.ts`, beside `signIn`, regenerates and carries only
`citizenSignIn.citizen` (not an in-progress flow, the journey or eligibility), and saves before resolving. It never
rejects: on a regeneration error it logs without identifiers and still leaves `req.session` holding only the sign-in
(express-session's own `regenerate` has already generated a fresh session by the time it reports a destroy error).
`start-again.ts` calls it after a delete that succeeded or answered not-found; the delete-failure branch is untouched.
`setApplicationId` in `answer-store.ts` drops `paymentHandedOver` whenever the id changes, including to or from none,
and every assignment now goes through it: `payment-return.ts` (restore, replay), `pay-for-application.ts` (create),
`draft-session.ts` (create/save, gone), `resume.ts` (set, rollback), `submit-application.ts` (latch winner).
The latch-winner site writes the same id the session already holds, so it has no marker test of its own.
Updated `start-again.test.ts`: the signed-in tests asserted the old same-session `save`; they now assert `startAfresh`
is called (and called after the delete, and not called on a delete failure). The new id and the old record's removal
are tested in `citizen-session.test.ts` against real express-session with its `MemoryStore`.
Tests: web 847 -> 855, deed-poll-journey 305 -> 309; other workspaces unchanged.

### Task 2: The race and the timeout, end to end

- [x] Add the race test from the acceptance criteria against the real `GuardedSessionStore`, running in `yarn test`
  without a real Redis.
- [x] Add the idle-return test: after start-again and the delayed write, an idle request to `/payment-return/<old id>`
  takes the timed-out path that ends the IDAM session.
- [x] Add the old-cookie test: treated as signed out.

Done as: `src/pages/(journey)/start-again.session-race.test.ts`, in `yarn test` with no Redis. It mounts the real
`express-session` (with `sessionSettings`), the real `GuardedSessionStore` over an in-process double of the six scripts
it sends, `sessionWriteRefusals`, `sessionLifetime` and `requireCitizen`, in `app.ts`'s order, plus the real start-again
`POST` with `deleteDraft` mocked. A gated `/slow` request reads the session, start-again completes, then `/slow`
changes the session and is saved: afterwards the old key is gone and no record holds the old draft id or
`paymentHandedOver`, and the new record holds only the sign-in. The old cookie is redirected to `/login` and not
served. An idle navigation to `/payment-return/<old id>` on the new cookie goes to IDAM's end-session URL and
destroys the record. A control test shows the same idle return on the session that handed the draft over still takes
the slow-payer path, so the test can tell the two apart. I checked it by mutation: with start-again put back to
clear-and-save on the same session, the three race tests fail. Stand-ins: `/payment-return/:id` is a stub,
since `sessionLifetime` decides before the real route runs, and IDAM's `endSessionUrl` and settings are mocked.
Tests: web 855 -> 859; other workspaces unchanged.

### Task 3: Docs and the final gate

- [x] Update the comment block at the top of `start-again.ts`, and any `CLAUDE.md` or docs line that describes
  start-again as keeping the session.
- [x] Final gate: run the full validation commands. Write a "Done as" note per task, giving test counts before and
  after and any deviation.

Done as: the header of `start-again.ts` now says neither branch keeps the old session record, and why the signed-in
branch moves to a new id (finding D2). `docs/ARCHITECTURE.md`, "State", says the same in one sentence with a link here.
No `CLAUDE.md` or `.claude/rules` line described start-again's session handling. `docs/plans/20261201-citizen-sign-in.md`
still says start-again "clears only the journey"; it is left as the record of that plan, and is still true of what the
citizen sees (signed in, journey cleared). Final gate: install, lint, build, `yarn test` and `git diff --check` pass.
Test counts after all three tasks: web 847 -> 859, deed-poll-journey 305 -> 309, deed-poll-api-client 163,
express-govuk-starter 134, cloud-native-platform 128, simple-router 43, express-session-postgres 40,
express-session-redis 7. This task added no tests (comment and docs only).
