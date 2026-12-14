# Plan: how long the next step usually takes, web half (phase 4b)

## Overview

Each card on "Your applications" (phase 3b, hmcts/deed-poll-web#135, `docs/plans/completed/20261214-citizen-3b-dashboard.md`) whose application is waiting
at the court for a step with a known usual length says how long that step usually takes. The api decides whether there is
a figure and what it is (phase 4a, hmcts/deed-poll-api#313, stacked on #312, its `docs/plans/completed/20261214-citizen-4a-api-next-step-timing.md`); web
renders one line from it and decides nothing.

Every decision below was settled by Steve on 2026-12-14.

**Depends on phase 3b**: this branch is stacked on it (`plan/citizen-dashboard-web`). **Deploy order:** api 4a first (an older api sends no `next_step`,
which web treats as "no line").

## Context (read these before changing anything)

- The api contract: `docs/plans/20261214-citizen-4b-api-contract.json`, the citizen list as api's phase 4a branch publishes
  it. The only change from phase 3b's contract: each list item gains `next_step`, null or
  `{ "usual_days": integer >= 1, "longer_than_usual": boolean }` (schema `CitizenNextStep`). The api's generator writes
  the nullable reference as `{"type": "null", "$ref": ...}`, as it does for every nullable reference; restate it in
  `openapi.yaml` as genuinely nullable (`oneOf` of the reference and `type: "null"`, or the form `openapi.yaml` already uses
  for a nullable object) and record that in the contract note. `next_step` is not in the item's `required` list.
- Phase 3b's code: the dashboard page `src/pages/applications/index.ts`, `index.njk`, `index.test.ts`, its copy and
  tests; `src/dashboard/`; the adapter `libs/deed-poll-api-client/src/api/{client.ts,wire.ts,contract.test.ts}`, `openapi.yaml`, and the
  mock `src/mock/{server.ts,fixtures.ts}`.
- Welsh: `docs/external-dependencies.md`, phase 3b's "Welsh strings awaiting translation" heading.

## Decisions (implement these, do not revisit)

1. **The line**, under the card's status tag, only when `next_step` is present:
   - `longer_than_usual` false: "This step usually takes about N days." (N = `usual_days`; "1 day" when N is 1).
   - `longer_than_usual` true: "This is taking longer than usual." with no number.
   - `next_step` null or absent: no line, no placeholder.
2. **Web computes nothing**: no date arithmetic, no thresholds, no rounding. An absent property (an older api) is the same
   as null.
3. **Welsh**: both sentences go into `cy` as the English text and are listed under phase 3b's "Welsh strings awaiting
   translation" heading with `cy` "awaiting translation". Do not write Welsh.

## Constraints

- Run every command in the foreground. If `yarn test` reports a failure in a file this plan did not touch, re-run once with
  `yarn test:force` before treating it as real, and record it if it persists.
- Keep `contract.test.ts` meaningful: add `next_step` to the wire schema, do not loosen the test.

## Development Approach

- One task at a time, in order. Commit after each.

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
- [x] `openapi.yaml` from the contract file, `next_step` in the wire schema and domain type (camelCase above the adapter),
  mock fixtures with a usual figure, a longer-than-usual one and none.
- [x] Tests: the client parses all three and an absent property.

### Task 2: The line
- [x] Decision 1 on the dashboard cards, `en` and `cy` (decision 3).
- [x] Tests: each of the three cases, N = 1, and that no line appears on a draft card.

### Task 3: e2e and docs
- [x] Extend phase 3b's `e2e-tests/tests/deed-poll/dashboard.spec.ts` to see both sentences; run
  `yarn test:e2e --workers=1` by hand and record the result. Port 3200 may be held by another worktree's older mock: if so,
  run this worktree's mock on 3201 (`DEED_POLL_API_MOCK_PORT=3201 yarn mock:api`), start the app with
  `DEED_POLL_API_URL=http://127.0.0.1:3201 REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false` and
  `AZURE_CONFIG_DIR` set to an empty directory (`docs/PIPELINES.md`), run the suite with
  `DEED_POLL_API_MOCK_URL=http://127.0.0.1:3201`, and stop every server you started afterwards. Check port 3000 is free
  first; never stop a server you did not start.
  Result (2026-12-14): 26 passed, 0 failed, against this worktree's mock on 3201; 3200 was held by the
  save-and-return worktree's older mock, which was left running.
- [x] The Welsh list and the dashboard's doc note.

## Success criteria

- The two sentences appear exactly where the api says, and nowhere else. Every validation command green.
