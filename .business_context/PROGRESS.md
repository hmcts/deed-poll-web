# deed-poll-web progress — handover

Last updated: **2026-09-05**. Plan: [`docs/plans/01-walking-skeleton.md`](../docs/plans/01-walking-skeleton.md).
External blockers: [`docs/external-dependencies.md`](../docs/external-dependencies.md).

Productionising the `deed_poll_public_web` NestJS prototype as an Express 5 + Nunjucks app on
`hmcts/expressjs-monorepo-template`. Sister repo to `deed-poll-admin` (caseworker back-office), which
is further along and is the precedent for anything not decided here.

**Plan 01's task phase is complete. Its review phases are not.** All 11 tasks are implemented and
committed; `lint`, `build` and `test` all pass. Nothing has been pushed.

## Pick up here

**Plan 01 is complete — task phase, review phases and all five items of the previous list.** The only
thing left in it is writing plan 02.

1. ~~**Run the a11y suite.**~~ **Done 2026-09-07: 14 passed, 1 skipped, zero WCAG 2.2 AA violations.**
   The 11 remaining are 404s on pages the three deferred journeys own, so **26/26 was never reachable in
   plan 01** — the same shape as parity, and the old target was optimistic about scope rather than about
   accessibility. Every page this plan built is clean. The `CHROMIUM_PATH` note below was also wrong
   about *where* the stale path was; corrected.
2. ~~**Record the `/ajnationalityact` divergence.**~~ **Done.** `map.js` now resolves it to `null` with
   the reason, so it reports as a documented non-port instead of five silent failures. Note the premise
   was slightly off: the page is not "built differently", it is **not served at all**, which
   `page-registry.ts` already said and `map.js` did not. NAT-1 forbids asking an applicant to pick an Act
   section unaided, so serving it would fail the criterion.
3. ~~**Close the four in-scope improvement criteria.**~~ **Done — all four.** See
   ["What closing the four took"](#what-closing-the-four-took) below; NAT-5 was not what it looked like.
4. ~~**Resume plan 01's review phases.**~~ **Done 2026-09-07**, 3h33m, six internal rounds plus an
   external pass, seven commits. **It did not OOM** — stopping the api dashboard and the Gradle daemon
   first freed 4GB, and 13.9GB was enough.
5. **Write plan 02** — breadth: the minor, legal-representative and on-behalf journeys. The only
   outstanding item. Everything failing in parity and improvements now belongs to it.

### What closing the four took

- **D3** turned out to be *caused* by fixing item 2: `load()` refuses a documented non-port, so the test
  never reached its own branch saying a derived section resolves D3 by construction. It checks `isPorted`
  first now.
- **D5** was recorded in the code as deferred to plan 03. That does not survive it having **passed in the
  prototype** — leaving it out makes the rebuild worse than the thing it replaces. `/ajnationality` now
  offers "None of these", routed to `/cannot-use-this-service`, the same outcome an out-of-scope place of
  birth already reached.
- **D7** was one list item that opened in the third person and closed in the second, in one sentence.
- **NAT-5 was not a missing feature.** Provenance was already recorded — but from a vocabulary containing
  `undetermined`, which is not one of the five agreed terms. `minor-journey-nationality-redesign.md` fixes
  them as `derived | derived-confirmed | applicant-asserted | caseworker-determined | awaiting-caseworker`.
  Renamed to `awaiting-caseworker` and the type widened to the full list, in four places that each carried
  their own copy of it: the `Provenance` type, the zod wire schema, the client type and **`openapi.yaml`**.
  A caseworker service reads these strings, so a term outside the vocabulary is unreadable to it.
- Measuring NAT-5 at all needed **`GET /__conformance/case`**, since provenance is server state no page
  renders. It 404s when `NODE_ENV=production`, and returns only the citizenship record and nationality
  subject — never `state.answers`, which is applicant PII. It never writes: where no record exists it
  reports what the current answers would derive, with `recorded: false`, because creating the record is
  `/citizenshipsection`'s job (NAT-2) and moving it would let an application acquire a section nobody saw.

## Where the code is

| | |
|---|---|
| Branch | `walking-skeleton`, 11 commits ahead of `master` |
| `master` tip | `103d4e7` — scaffold, prototype, spec, harness, plan, Copilot hook |
| Working tree | Clean |
| Pushed | **No. 14 commits are local only.** Decide whether to push the branch and open a PR, or squash the scaffolding onto `master` first |
| Size | 217 files, ~+16,000 lines on the branch |

Layout: journey pages in `apps/web/src/pages/(journey)` with `(payment)`, `(errors)` and
`(components)` groups; supporting code in `apps/web/src/{api,journey,payment,security,submission}`; the
API contract and its mock in `libs/deed-poll-api-client`; the journey engine in
`libs/deed-poll-journey`; e2e specs in `e2e-tests/tests/deed-poll`.

## Conformance, measured 2026-09-05 against the running app

**Re-measured 2026-09-07** against the running build. Previous figures in brackets.

| Suite | Score | Reading |
|---|---|---|
| SPEC GUARD | **13/13** | Spec parsers healthy; the port of the harness is sound |
| PARITY | **64/136** (60/138) | Expected. The gap is the deferred journeys; `/ajnationalityact` is now a documented non-port rather than five failures |
| INTEGRITY | **29/29, 0 failures** (30/30) | Full pass. The strongest signal here |
| IMPROVEMENTS | **19/29** (12/29) | The four in-scope criteria are closed. All 10 remaining are minor-journey or the two inherited from the prototype |
| A11Y | **14 passed, 1 skipped, 0 violations** (not run) | Zero WCAG 2.2 AA violations on every page plan 01 built. The 11 not passing are 404s belonging to the deferred journeys, not accessibility faults |

**Parity 43% is not a shortfall against plan 01.** All 78 failures grouped by page: 58 minor journey,
6 `/legalrepresentative`, 4 `/consentlettertolodgeonbehalfofanadult`, 4 routing edges into those
journeys, 5 the intentional `/ajnationalityact` divergence — and **1** genuine in-scope failure on
`/check-answers`. Plan 01 built one journey of four on purpose and said parity for the others would stay
red until plan 02.

**Integrity 30/30 is the number to care about.** It is the suite that asks whether required fields
actually reject empty posts, whether upload limits are enforced server-side rather than by an `accept`
attribute, and whether an application can submit with no citizenship section. Those invariants hold.

**Never average parity and improvements.** A build can score 100% parity and 0% improvements, which
would mean it faithfully cloned all twelve known defects. See `docs/conformance.md`.

## Known gaps that are in scope

| Item | Note |
|---|---|
| `/check-answers` | 1 parity test failing — the only in-scope parity failure |
| **NAT-5** provenance recorded from the fixed vocabulary | Passed in the prototype, fails here. Server state, not copy. Fix first |
| **D3** Act sections in a defensible order | Passed in the prototype |
| **D5** nationality offers a route for "none of these" | Passed in the prototype |
| **D7** adult supporting-documents copy is person-consistent | Passed in the prototype |
| D9, NAT-4 | **Inherited** — already failing in the prototype per `deed_poll_public_web/PHASE5-STATUS.md`. Not regressions |
| `apps/web` still depends on `@hmcts/postgres-prisma` | Vestigial from the template and contradicts the no-database decision. Confirm nothing imports it, then drop it |

## Decisions taken — do not relitigate

1. **Persistence goes through `deed-poll-api`.** No database and no Prisma schema in this repo. The
   prototype's direct-Prisma writes were recorded as debt requiring re-architecture.
2. **Contract-first.** `libs/deed-poll-api-client/openapi.yaml` is the consumer's view, with an
   in-memory mock implementing it and a contract test that fails if the two drift. `deed-poll-api`
   (`hmcts/deed-poll-api`) was still an empty repo on 2026-09-04 and is being written separately —
   the contract needs agreeing with whoever owns it, and should move there once it has content.
3. **The citizen is anonymous**, matching the captured service. No login. Keep the state boundary clean
   enough that IDAM citizen login can be added later without reworking the journey.
4. **`deed-poll-api` owns Fees & Pay** — it creates the service request, holds payment state, and is the
   registered `call_back_url`. No S2S credentials, GOV.UK Pay keys or Service Bus consumer in this repo.
5. **`ccd_case_number` is a synthetic 16-digit reference generated by the API**, internal to it, never
   surfaced here. It must be stable per application, not per payment attempt, or retries orphan service
   requests. Still needs confirming with Fees & Pay.
6. **Template-idiomatic pages**: one thin file per route delegating to the journey engine, with field
   definitions, validation and branching as data in the lib.
7. **Welsh is not a later phase** — every page carries `en` and `cy` from creation, per
   `.claude/rules/frontend.md`. Machine-drafted; review is a separate exercise.
8. **The legal citizenship mapping is not validated.** The harness asserts structure only — that a
   section is derived, shown and recorded — never that a date and place yield the legally correct
   section. Do not encode the legal rules before sign-off.

## Traps found this session

- **The devcontainer forwards no ports.** `forwardPorts: []` and `onAutoForward: ignore`, so a server
  inside the container looks dead at `localhost:<port>` on the Mac. `--network=host` does **not** help:
  on Docker Desktop that is the Linux VM, not macOS. Fix at runtime via VS Code's Ports panel, or bind
  wider (`ralphex --serve --host 0.0.0.0`). Costs hours if you assume the process failed.
- **ralphex's first review phase OOM-killed the run** on 2026-09-04 at 02:02, after the task phase had
  finished. Phase 2 launches **five review agents in parallel**; that plus ralphex plus a Claude session
  exhausted the Docker VM's memory and all 1 GiB of swap. Tasks were unaffected because they run one at
  a time. Raise Docker memory, and do not run ralphex nested inside a Claude session.
- **`init.sh` renames file contents but not directories.** It rewrote every workflow to point at
  `helm/deed-poll-web` while the directory was still `helm/expressjs-monorepo-template`. Helm publish and
  deploy would both have failed. Already fixed here; it will recur on the next template-based repo.
- **`init.sh` also seds your documentation.** It rewrote `hmcts/expressjs-monorepo-template` inside
  `docs/plans/01-walking-skeleton.md`, in one place inverting an instruction to upstream template fixes.
  Run it before writing docs, or diff them afterwards.
- ~~**`docs/conformance.md` documents a `CHROMIUM_PATH` that does not exist here.**~~ **Fixed 2026-09-07,
  and it was not in `docs/conformance.md`** — that file is correct and always was. The stale
  `chromium-1217` / `/.jbdevcontainer` reference was a comment in `playwright.conformance.config.ts`,
  inherited from the prototype's JetBrains container. This container has `chromium-1228` and
  `chromium-1234` under `~/.cache/ms-playwright/` and needs no override. Worth noting how the note went
  wrong: it named the file someone would reasonably look in, not the file the string was in.
- **The a11y suite defaults to fixture mode**, `:3100`, which measures the *captured* service. To measure
  this build, set `HARNESS_BASE_URL=http://localhost:3000` — otherwise you get the baseline and think you
  measured the rebuild.
- **Do not run `yarn dev:up` or `dev:nowatch` from the repo root here.** Both run `docker compose up -d`,
  and this repo's compose collides with the sister repo's on 5432 and 6379. Start the two processes
  directly instead: `yarn mock:api`, then `yarn workspace @hmcts/web run dev:nowatch`. Redis is already
  served by `deed-poll-admin`'s compose, which is what `apps/web/config/default.json` expects.
- **`dev:nowatch` does not watch.** After changing anything the app serves, rebuild and restart it or you
  will measure the previous build and conclude your fix did nothing.
- **Redis comes from the sister repo.** `deed-poll-admin`'s compose already serves Redis on
  `localhost:6379`, which is exactly what `apps/web/config/default.json` wants, so `docker compose up`
  is unnecessary here — and this repo's own compose would collide on 5432 and 6379.
- **`yarn test` passes on code `yarn build` rejects**, because vitest transpiles without type-checking.
  Run all three before believing anything is done. This is why they are all three of plan 01's
  validation commands.

## Running things

Corepack reaches `repo.yarnpkg.com` intermittently in this container; when it times out, sideload Yarn
rather than fighting it. Prefix with `YARN_ENABLE_SCRIPTS=true` when a package build script must run.

```bash
# the app, without watch mode (lighter on memory than `yarn dev`)
yarn mock:api &                                   # contract mock on :3200
yarn workspace @hmcts/web run dev:nowatch         # web on :3000, ~40s to ready
# no docker compose needed — see the Redis trap above

# conformance, with the app on :3000
yarn test:conformance          # full report; writes test/conformance/last-run.json
yarn test:conformance:spec     # 13/13 with no server running
yarn test:conformance:a11y     # needs playwright + a browser

# ralphex — from your own terminal, with the dashboard port forwarded
ralphex -r docs/plans/01-walking-skeleton.md      # review-only; tasks are all done
```

Phase-3 external review runs through the **GitHub Copilot CLI**, not codex (no Codex licence). The hook
is `.ralphex/copilot-review.sh`, wired in `.ralphex/config`; it denies `write` and `shell(git push)` so
the reviewer reports and Claude fixes. It has never run inside a real ralphex loop — the OOM kill landed
before phase 3 — but it was verified standalone, and on that single trial it found a genuine bug in the
prototype's country matching (`.includes()` where the neighbouring checks use `===`, so `'ukraine'`
matched `'uk'`). That fix is recorded in plan 01 Task 5.
