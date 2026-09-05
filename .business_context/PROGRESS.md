# deed-poll-web progress — handover

Last updated: **2026-09-05**. Plan: [`docs/plans/01-walking-skeleton.md`](../docs/plans/01-walking-skeleton.md).
External blockers: [`docs/external-dependencies.md`](../docs/external-dependencies.md).

Productionising the `deed_poll_public_web` NestJS prototype as an Express 5 + Nunjucks app on
`hmcts/expressjs-monorepo-template`. Sister repo to `deed-poll-admin` (caseworker back-office), which
is further along and is the precedent for anything not decided here.

**Plan 01's task phase is complete. Its review phases are not.** All 11 tasks are implemented and
committed; `lint`, `build` and `test` all pass. Nothing has been pushed.

## Pick up here, in this order

1. **Run the a11y suite.** The one conformance signal never measured. Target is 26/26 at WCAG 2.2 AA.
   `yarn test:conformance:a11y` — but first see the `CHROMIUM_PATH` trap below, because
   `docs/conformance.md` documents a path that does not exist in this container.
2. **Record the `/ajnationalityact` divergence in `test/conformance/map.js`.** Five parity tests fail
   there and *should* fail: parity asserts the page offers the statutory sections as radios, and
   improvement NAT-1 requires the opposite because the derived-citizenship redesign supersedes it. Both
   cannot pass. `map.js` exists to record intentional divergence — until it does, five permanent
   failures look like unfinished work.
3. **Close the four in-scope improvement criteria** listed under "Known gaps" below. NAT-5 first: it
   passed in the prototype, it is server state rather than copy, and Task 5 explicitly asked for it.
4. **Resume plan 01's review phases** — `ralphex -r docs/plans/01-walking-skeleton.md`. Read the OOM
   trap first; this is the phase that was killed. **Run it from your own terminal, not from inside a
   Claude session**, and raise Docker Desktop's memory before starting.
5. **Then write plan 02** (breadth: minor, legal-rep and on-behalf journeys). Deliberately not written
   yet — plan 01 was meant to teach us how ralphex behaves on this repo first, and it has.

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

| Suite | Score | Reading |
|---|---|---|
| SPEC GUARD | **13/13** | Spec parsers healthy; the port of the harness is sound |
| PARITY | **60/138** | Expected. See below — the gap is the deferred journeys |
| INTEGRITY | **30/30** | Full pass. The strongest signal here |
| IMPROVEMENTS | **12/29** | 11 of 17 failures are minor-journey, so deferred |
| A11Y | not run | Item 1 above |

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
- **`docs/conformance.md` documents a `CHROMIUM_PATH` that does not exist here** —
  `/.jbdevcontainer/ms-playwright/chromium-1217/...`, inherited from the prototype's JetBrains container.
  This container has `chromium-1228` and `chromium-1234` under `~/.cache/ms-playwright/` and needs no
  override. **Still unfixed** — correct it when doing item 1.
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
