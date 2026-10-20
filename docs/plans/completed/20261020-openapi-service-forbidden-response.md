# Plan: document the web contract's service authorization refusal

## Overview

Add HTTP 403 response documentation to the secured operations in
`libs/deed-poll-api-client/openapi.yaml`, with regression tests and an explicit record of API agreement.

Fortify instance: `4F47787933A958FBC5680DF5E4F3136A`.
Rule: `82967415-95DC-469D-BBE2-B333E9C1E2A6`.
Reported location: `openapi.yaml:19`; an operation inherits global authentication but omits 403.

This is a consumer-written contract, not the API-generated JSON used by admin. The companion
API/admin plan is `deed-poll-api/docs/plans/20261020-openapi-forbidden-responses.md` in the workspace.
Executing that plan will not update this YAML. Do not copy its staff error envelope into this contract.

The finding confirms missing response documentation. It does not demonstrate sensitive-information
leakage, and changing the YAML cannot prove server-side authorization or safe error handling.

## Context

Read this repository's `CLAUDE.md`, applicable `AGENTS.md` and `.claude/rules/` before implementation.
The original checkout has another agent's edits in `docs/plans/fees-and-pay-2-web-cutover.md`; preserve
them and work in an isolated worktree. Do not reuse a worktree already occupied by another task.

Planning reference: local web `origin/master` was `97edabad9d35501a7c7dbce174f07a133ba05ad6`.
Recheck current source at execution time. The contract inspected in the OpenAPI/pipeline worktree has
seven operations, a relative `/` server, and global `ServiceAuthorization` security:

| Method | Path |
|---|---|
| POST | `/applications` |
| GET | `/applications/{id}` |
| POST | `/applications/{id}/submit` |
| GET | `/applications/{id}/fee` |
| POST | `/applications/{id}/payment` |
| GET | `/applications/{id}/payment` |
| POST | `/applications/{id}/documents` |

All seven omit 403. No reusable `Forbidden` response exists. A reusable `Unauthorized` response exists
but is not referenced by the operations; missing 401 coverage is separate follow-up work.

Relevant files:

- `libs/deed-poll-api-client/openapi.yaml`
- `libs/deed-poll-api-client/src/api/contract.test.ts`
- `libs/deed-poll-api-client/src/api/client.ts`
- `libs/deed-poll-api-client/src/api/client.test.ts`
- `libs/deed-poll-api-client/src/api/wire.ts`
- `src/api/service-auth-token.ts`
- `docs/external-dependencies.md`

The client currently maps both 401 and 403 to `{ kind: "auth", status, message }`. It reads the existing
`Problem` schema when possible and otherwise uses a generic status message. Its existing HTTP-stub test
exercises both statuses. The applicant has no login; this refusal concerns the calling service.

At investigation time the inspected API citizen controller/DTO directories contained only package
declarations. The API exists and implements staff routes, but those do not establish implementation of
these `/applications` routes. Some web comments still incorrectly say the whole API is absent or the
adapter cannot supply a token. Verify current code rather than treating those comments as evidence.

## Producer evidence and execution facts (added 2026-10-20, Fern, before the run)

- **The api's citizen boundary now exists.** API #119 merged 10:30Z (`554fe49`) and adds `citizenFilterChain` on
  `/citizen/**` (`deed-poll-api` `config/SecurityConfiguration.java`):
  - no or unverifiable `ServiceAuthorization` → **401**;
  - a verified service outside `CITIZEN_CALLERS = ["deed_poll_web"]` → **403**;
  - `deed_poll_web` → admitted.
  No citizen endpoint is implemented yet (`api/citizen/controller` holds only `package-info.java`).
- **That 403 has no body.** The S2S library's `ServiceAuthFilter` (service-auth-provider-java-client 5.3.5, read
  with `javap`) answers a refusal with `HttpServletResponse.setStatus(...)` only, and writes nothing. So Task 1's
  content decision is **description-only**, backed by producer evidence, and not only because evidence is
  missing. Do not declare `content`. The `Problem` envelope remains an open agreement item for any future
  endpoint-level refusals.
- **Path mismatch, recorded and not fixed here:** this contract uses `/applications…`, while the api's namespace is
  `/citizen/**` (`fees-and-pay-1` decision 5). Moving the paths is the web cutover's job.
- **Run from the worktree** `.worktrees/deed-poll-web-openapi-403`, branch `docs/openapi-service-forbidden`, base
  `origin/master` `9819778`. The main web clone holds another agent's edit; don't touch it.

## Development Approach

1. Keep this a specification and test change. Do not implement citizen API endpoints, change service
   authentication, provision credentials, alter payment flows, or change runtime error handling.
2. Add one reusable `components.responses.Forbidden` and reference it explicitly from each applicable
   operation. Do not use a generic `default` response to hide the missing status.
3. Describe 403 as an authenticated calling service lacking permission. Keep missing/invalid credentials
   conceptually separate from that refusal. Do not imply that the citizen should log in.
4. Decide response content from evidence. If an implemented/agreed producer contract exists, document
   its actual body and content type. If no such evidence exists, use a description-only 403 response:
   OpenAPI documentation must not promise an unverified JSON body. Record the proposed existing
   `Problem` envelope as an open API agreement item, not as an implemented guarantee.
5. Preserve all existing responses, schemas, operations, global security, custom header name, relative
   server and client behavior. Do not switch `apiKey` to `http/bearer` or change URLs to address other
   Fortify findings. Do not add admin's `{ error: ... }` shape to web's `{ message: ... }` contract.
6. Reuse the installed YAML parser and existing Vitest conventions. No new dependency, generated client,
   general-purpose OpenAPI resolver, or runtime abstraction is needed.
7. Use the workspace `scripts/cft-ralphex` launcher with the operator's selected profile. Record the
   starting commit as the review base; do not rewrite shared Ralphex configuration.
   Local commits are appropriate. Publication, merges, deployment, external messages, live credential
   tests and the Fortify rescan are outside this execution plan.

## Validation Commands

Run from the isolated web repository root with its pinned Node/Yarn tools.

Focused red/green checks. **Corrected 2026-10-20:** the command originally written here,
`yarn vitest run libs/deed-poll-api-client/src/api/…`, finds no test files and **exits 0**, because the root
`vitest.config.ts` includes only `src/**/*.test.ts`. `yarn workspace … vitest` fails too, because vitest is only
installed at the root. This works, and on the base it ran 65 tests (contract 38, client 27), all passing:

```bash
(cd libs/deed-poll-api-client && ../../node_modules/.bin/vitest run src/api/contract.test.ts src/api/client.test.ts)
```

Final checks. These were green on the base `9819778`: lint and build clean, `yarn test` 1,239 passed. The library's
own run, through turbo, was 77 tests.

```bash
export REDIS_URL=redis://127.0.0.1:6379
yarn format
yarn lint
yarn build
yarn test
```

Inspect formatting changes and retain only changes belonging to this task. HTTP-stub tests require
permission to bind loopback ports; an EPERM or skipped suite is not a passing result. Use existing local
test infrastructure as documented in `docs/PIPELINES.md`; do not run `yarn dev` or start a conflicting
shared Docker stack. Record baseline failures, test counts and skips accurately.

## Implementation Steps

### Task 1: Establish contract scope and producer evidence

- [x] Create an isolated feature worktree, copy this plan into it, and record source/review base commits.
      Read repository instructions and establish the focused-test baseline.
- [x] Reinventory current YAML methods, effective security and response references. Confirm the seven
      operations above or explain current-source differences without assuming historical counts.
- [x] Inspect current API citizen routing and any agreed contract in the workspace, read-only. Record
      exact producer references if available. Do not treat staff endpoints or a local web mock as proof
      of citizen endpoint behavior.
- [x] Record the content decision: confirmed producer response schema/content type, or description-only
      403 with body agreement pending. Continue useful local documentation work if agreement is absent;
      do not invent approval or claim deployed conformance.

### Task 2: Add explicit 403 contract coverage

- [x] Add a failing contract test that enumerates actual HTTP operations and resolves their effective
      security, including operation-level overrides. Require an explicit 403 on each applicable secured
      operation and verify enumeration is nonempty and matches the existing operation inventory.
- [x] Add `components.responses.Forbidden` with a meaningful service-permission description and reference
      it from the applicable operations. Include body/content only according to Task 1's evidence.
- [x] Make the test resolve the response reference and assert its description. If content is declared,
      check content type and resolve its schema to the existing agreed model; a dangling reference or
      a bare 403 key must fail. If content remains unspecified, document why without asserting a schema.
- [x] Retain existing assertions for global `ServiceAuthorization`, its header definition and relative
      server. Compare parsed before/after YAML to confirm only the intended response documentation changed.
- [x] Run focused checks and record the failing-before/passing-after evidence.

### Task 3: Verify client compatibility and document the boundary

- [x] Review the existing 401/403 client test. Preserve its successful authentication-error classification.
      If not already covered, add a focused 403 case with an empty or non-JSON body to verify the existing
      generic-message fallback; do not change runtime behavior or add unrelated error scenarios.
- [x] Update only relevant contract comments and the authentication section of
      `docs/external-dependencies.md`: the web adapter leases S2S tokens; producer route implementation,
      authorization and response-body agreement must be evidenced separately. Avoid restating old
      onboarding status as current without verification.
- [x] Record this Fortify instance, scope, producer evidence and outstanding response agreement. Explain
      that description-only 403 documentation does not establish server sanitization or validate any
      deployed service. Keep missing 401 declarations listed separately.
- [x] Run focused checks and inspect the diff for unrelated edits.

### Task 4: Final validation and review handoff

- [x] Run final validation, record counts/skips and confirm no runtime, security-scheme, routing, payment
      or business-schema changes. Commit the scoped implementation locally.
- [x] Record final commit, changed files, semantic YAML comparison and producer-contract evidence in
      Execution notes. Leave the change ready for normal Ralphex review phases; record actual review
      outcomes after they run, then rerun affected validation if review produces changes.
- [x] Prepare Fortify assessment text stating that 403 documentation has been added and identifying
      any unverified producer behavior. Keep API agreement, deployed-response checks and scanner retest
      as explicit follow-up items, without marking them complete merely because local tests pass.

## Acceptance Criteria

- Every applicable secured operation explicitly references a documented service-authorization 403.
- All references resolve; any promised response body is supported by producer/agreement evidence.
- Without that evidence, 403 remains description-only and body agreement is clearly outstanding.
- Existing authentication declarations, URLs, responses, business schemas and client behavior are preserved.
- Tests cover operation-wide documentation and client handling of 403 without relying on live services.
- Local validation and review results are recorded; external agreement and Fortify closure are not inferred.

## Execution notes

Planning only, 2026-10-20. No implementation, test execution, Ralphex run, external agreement or rescan
has been performed by creating this plan.

Append worktree/base/final commits, operation inventory, producer evidence, response-content decision,
red/green results, semantic diff, review outcomes and outstanding actions here during execution.

### Task 1 (2026-10-20)

- **Worktree:** `.worktrees/deed-poll-web-openapi-403`, branch `docs/openapi-service-forbidden`. Source base
  `origin/master` `98197780de531e84c8cc8836473e3d644ffe3a0c`; the plan commit on top of it,
  `41f773230de566f241648a3c2d7346ae5a582744`, is the **review base**. The main clone `deed-poll-web` (branch
  `ccd-decision-handover`) was not touched.
- **Focused baseline:** `(cd libs/deed-poll-api-client && ../../node_modules/.bin/vitest run src/api/contract.test.ts
  src/api/client.test.ts)`: 2 files, 65 tests passed, 0 skipped. Matches the planning count.
- **Inventory (parsed with the installed `yaml`):** the same seven operations listed in Context. None declares
  operation-level `security`, so every one inherits the global `[{ ServiceAuthorization: [] }]` (`apiKey`, header
  `ServiceAuthorization`). The server is `/`. Reusable responses: `Unauthorized`, `NotFound`, `Conflict`,
  `ValidationFailed`, `Unavailable`. There is no `Forbidden`. No operation references `Unauthorized`, and none
  declares 401 or 403. Response codes per operation:
  - POST `/applications`: 201, 422, 503
  - GET `/applications/{id}`: 200, 404, 503
  - POST `/applications/{id}/submit`: 200, 404, 409, 422, 503
  - GET `/applications/{id}/fee`: 200, 404, 503
  - POST `/applications/{id}/payment`: 201, 404, 409, 503
  - GET `/applications/{id}/payment`: 200, 404, 503
  - POST `/applications/{id}/documents`: 201, 404, 422, 503
- **Producer evidence (read-only, `deed-poll-api` `origin/master` `554fe49`):**
  - `config/SecurityConfiguration.java` `citizenFilterChain` (`@Order(2)`, matcher `/citizen/**`) puts
    `ServiceAuthFilter` with `CITIZEN_CALLERS = ["deed_poll_web"]` ahead of authorisation. A missing or unverifiable
    token gets 401, and a verified service outside the list gets 403.
  - `config/CitizenSecurityTest.java:123-126` asserts only `status().isForbidden()` for that 403, with no body
    or content-type assertion.
  - `config/OpenAPIForbiddenResponses.java:52-56` adds the API's documented 403 (`domain/ForbiddenError`, the
    staff `{ error: … }` envelope) only to paths `StaffArea.of(...)` recognises, so it does **not** cover
    `/citizen/**`. That envelope is not evidence for this contract.
  - `api/citizen/controller` and `api/citizen/dto` hold only `package-info.java`. No citizen endpoint exists, and
    nothing in the workspace agrees a body for a citizen refusal.
  - Path mismatch (`/applications…` here, `/citizen/**` there) is recorded and left to the web cutover.
- **Content decision: description-only 403.** The producer's refusal has no body (the S2S `ServiceAuthFilter`
  sets the status and writes nothing), and no agreed contract says otherwise. `Forbidden` will declare no `content`.
  Whether a future endpoint-level refusal carries the existing `Problem` envelope is an **open API agreement item**,
  not an implemented guarantee.

### Task 2 (2026-10-20)

- **Test first.** `contract.test.ts` gained a `a calling service the API refuses` block. It enumerates HTTP methods
  only (path-item keys such as `parameters` are skipped), takes each operation's effective security as
  `operation.security ?? spec.security`, and counts it secured when every requirement names a scheme (an empty `{}`
  requirement would admit anonymous callers). A guard test requires that enumeration to equal the seven
  `IMPLEMENTED_OPERATIONS`, so an empty or partial list cannot pass vacuously. Each secured operation must have
  `"403": { $ref: "#/components/responses/Forbidden" }` exactly, so a bare or inline 403 fails. The reference is
  resolved against `components.responses`, so a dangling reference fails on the description assertion.
- **Red:** 8 failed (7 per-operation, 1 component), 66 passed, 74 total.
- **Change:** `components.responses.Forbidden` is description-only (Task 1 decision; a YAML comment says why and
  points to `docs/external-dependencies.md` for the open `Problem` agreement). All seven operations reference it,
  placed in status order after the success response. The test asserts `Forbidden` has no `content`, so no schema is
  checked.
- **Green:** 2 files, 74 passed, 0 skipped (contract 47, client 27).
- **Mutation check:** renaming the component to `Forbidden2` made 1 test fail (the resolved description); restored.
- **Semantic YAML comparison** (parsed before/after with the installed `yaml`): exactly eight additions, which are
  `responses/403` on each of the seven operations and `components/responses/Forbidden`. Nothing was removed or
  changed. The existing assertions on global `ServiceAuthorization`, its header and the `/` server are unchanged
  and pass.
- Biome check on the test file is clean. The full lint, build and test run is Task 4.

### Task 3 (2026-10-20)

- **Client compatibility.** The existing `should report auth, not unavailable, when the API rejects the token`
  test (401 and 403, JSON `Problem` body) is unchanged and passes. A new test,
  `should report auth with a generic message when a 403 carries no body`, sends a bare 403 with no body or
  content type, which is what the producer's `ServiceAuthFilter` sends. It asserts the exact result
  `{ kind: "auth", status: 403, message: "deed-poll-api answered 403" }`, which pins the generic-message
  fallback. `client.ts` is unchanged.
- **Comments.** `openapi.yaml`'s global-security comment no longer says nothing enforces the token. It now
  says the API's `/citizen/**` chain validates the token and caller, but no operation here exists behind it.
  The header comment (no citizen operations served yet) is still accurate and is unchanged. `client.ts` and
  `contract.test.ts` carry no stale "adapter sends no token" or "API does not exist" claims. Note:
  `.claude/rules/backend.md` still says the adapter does not send a header. That is stale, but it is outside this
  task's scope and is left for a separate change.
- **`docs/external-dependencies.md`.** The "Authenticating this app to the API" row now separates the web half
  (code) from the producer half, which needs separate evidence (`554fe49` `/citizen/**` 401/403, no endpoints,
  path mismatch). #1140 is now described as "last recorded 2026-09-21, recheck" rather than restated as current.
  A new "Service authorization refusals (403)" subsection records the Fortify instance and rule, the reason the
  response is description-only, the open `Problem` agreement, that the documentation establishes no server
  behaviour, and missing 401 as a separate item.
- **Focused checks:** 2 files, 75 passed, 0 skipped (contract 47, client 28). The diff touches only
  `client.test.ts`, the `openapi.yaml` comment (no parsed change), `docs/external-dependencies.md` and this plan.

### Task 4 (2026-10-20)

- **Final validation** (`REDIS_URL=redis://127.0.0.1:6379`): `yarn format` exit 0, no files changed. `yarn lint`
  8/8 tasks, clean. `yarn build` 8/8. `yarn test` 14/14 tasks, **1,249 passed, 0 skipped, 0 failed**: web 557,
  deed-poll-journey 277, express-govuk-starter 133, cloud-native-platform 124, **deed-poll-api-client 87**
  (77 on the base), simple-router 41, express-session-postgres 23, express-session-redis 7. The base had 1,239.
  The extra 10 are the 9 new contract tests and the 1 new client test. No EPERM, and the HTTP-stub suites ran.
- **Scope check:** compared with the source base `9819778`, nothing changed under `src/`, `config/`, `charts/`,
  `client.ts`, `wire.ts` or `src/mock/`. The only files changed since the review base `41f7732` are
  `libs/deed-poll-api-client/openapi.yaml`, `libs/deed-poll-api-client/src/api/contract.test.ts`,
  `libs/deed-poll-api-client/src/api/client.test.ts`, `docs/external-dependencies.md` and this plan. Runtime
  behaviour, security schemes, routing, payment and business schemas are unchanged.
- **Semantic YAML comparison** (parsed `9819778` against the final version with the installed `yaml`): 8 additions,
  0 removals, 0 changes. The additions are `responses/403` on all seven operations and
  `components/responses/Forbidden`.
- **Producer evidence:** see Task 1. `deed-poll-api` `554fe49` `citizenFilterChain` sends a bare 403 for a verified
  service that is not on the list. No citizen endpoint exists yet, and no response body has been agreed.
- **Final implementation commit:** the commit that adds this Task 4 note, on top of `2ce4676`.
- **Review outcomes:** pending. The Ralphex review phases run after this task. Record their outcomes here and
  rerun any affected validation if they produce changes.

#### Fortify assessment text (draft, not submitted)

> Instance 4F47787933A958FBC5680DF5E4F3136A (rule 82967415-95DC-469D-BBE2-B333E9C1E2A6),
> `libs/deed-poll-api-client/openapi.yaml:19`. The finding was valid: every operation inherited the global
> `ServiceAuthorization` security but did not document a 403. We have added a reusable
> `components.responses.Forbidden` response, "the calling service is authenticated but not permitted",
> and every one of the seven secured operations now references it explicitly. Regression tests enforce this.
> The response is description-only. The producer's S2S filter (`deed-poll-api` `554fe49`, `/citizen/**`)
> answers this refusal with a status and no body, and no body has been agreed, so the contract does not
> promise one. This is a documentation fix. It does not show that the server sanitizes its responses, and it
> does not validate any deployed service. The finding did not show any leak of sensitive information.
> Still open: (1) API agreement on whether an endpoint-level refusal carries the `Problem` envelope, and
> alignment of `/applications` with `/citizen/**` paths (web cutover); (2) a check of the 403 against the
> deployed service once citizen endpoints exist; (3) a Fortify rescan to confirm closure; (4) missing 401
> declarations, tracked separately.

None of the follow-up items above is complete. Passing local tests do not close any of them.
