# Conformance harness

This repo rebuilds the live "Change your name by deed poll" service. The conformance harness at
`test/conformance/` measures the rebuild against the reverse-engineered specification in
`.business_context/MoJ_forms/`.

It is **not** part of `yarn test`. It has its own scripts, it is `node:test`- and Playwright-based
rather than vitest, and — importantly — **most of it starts red on purpose**. See "Never report a
blended score" below.

## The five suites

| Script | Suite | Question it answers | Needs a server? | Starts |
|---|---|---|---|---|
| `yarn test:conformance:spec` | SPEC GUARD | Do the spec parsers still read `.business_context/MoJ_forms/` correctly? | no | green (13/13) |
| `yarn test:conformance:parity` | PARITY | Did we rebuild the whole service — every page, field and routing edge? | yes | red |
| `yarn test:conformance:improvements` | IMPROVEMENTS | Did we fix the 12 named defects and meet the 17 redesign acceptance criteria? | yes | **red, and that is correct** |
| `yarn test:conformance:integrity` | INTEGRITY | Do the invariants hold — required fields rejected when empty, no minor routed into the adult journey? | yes | red |
| `yarn test:conformance:a11y` | A11Y | WCAG 2.2 AA, via axe-core in a real browser | manages its own | red |
| `yarn test:conformance` | all four non-browser suites + scorecard | — | yes | mixed |

`yarn test:conformance` runs SPEC GUARD, PARITY, INTEGRITY and IMPROVEMENTS and prints the
scorecard. It exits non-zero if a **gating** suite fails (spec guard, parity, integrity). A red
IMPROVEMENTS score does not fail the run.

## Never average parity and improvements

The spec describes the live service **as-is, including 12 defects we have decided not to
reproduce**. So "matches the spec" and "is a good build" are different targets, and a blended number
hides the thing you most need to know.

A build can score **100% parity and 0% improvements**. That does not mean "half done" — it means
the rebuild is a faithful clone of the defects. Conversely, a build that fixes defects will *lose*
parity points on the pages it improved, because the captured page and the improved page no longer
agree. Both numbers are always reported separately, and `report.js` says so in plain words at the
bottom of every run.

Never quote a single conformance percentage in a status update or a PR description. Quote the
per-suite numbers.

## Running it

```bash
# 1. Offline. No server. This must be 13/13 at all times.
yarn test:conformance:spec

# 2. Fixture mode — serves the 57 captured pages as a stand-in service. This is the
#    harness's own test: it should score exactly 138/138 parity and 1/29 improvements.
yarn fixtures                                                # terminal 1, port 3100
HARNESS_BASE_URL=http://localhost:3100 yarn test:conformance  # terminal 2

# 3. Against this app.
yarn dev                     # terminal 1, port 3000
yarn test:conformance        # terminal 2 — HARNESS_BASE_URL defaults to :3000

# 4. Accessibility. Starts its own fixture server unless HARNESS_BASE_URL is set.
yarn test:conformance:a11y
HARNESS_BASE_URL=http://localhost:3000 yarn test:conformance:a11y   # against this app
```

`HARNESS_BASE_URL` defaults to `http://localhost:3000`, which is the port `yarn dev` already serves
the web app on, so no override is needed for local runs against this repo.

If the target is not running, `report.js` exits 2 and says so rather than reporting 0/138 — an
absent server and a catastrophically broken build must not look the same.

`CHROMIUM_PATH` overrides the browser executable if `@playwright/test` cannot find one — needed only when
the installed version expects a chromium the image does not ship. It is not needed once
`npx playwright install` has run, which is the normal case in this container.

## Fixture mode is how you test the harness

Pointed at the captures, the harness must produce this exact signature:

```
PARITY         138/138 100%     ← the captures ARE the service
IMPROVEMENTS     1/29    3%     ← they are the UNIMPROVED service
```

If parity drops below 138, the harness or the spec is wrong — not the build. If improvements rises
much above 1, an assertion is passing vacuously. Three real false positives were caught this way
during development; they are documented under "Known traps" in `test/conformance/README.md`.

## Why it lives at `test/conformance/`

`spec/parse-journey-map.js` resolves the spec as `__dirname/../../../.business_context/MoJ_forms`,
so the harness must sit exactly two directories below the repo root. Moving it under `e2e-tests/`
would break that path and require editing the harness.

More fundamentally, it measures the **specification**, not this implementation. It never imports
application code — it reaches its target purely over HTTP via `HARNESS_BASE_URL`, so the same
harness can score this app or any future rebuild without modification. Do not couple it to this repo.

Port convention: **3000** this app · **3100** fixture mode. (**4000** was the `deed_poll_public_web`
NestJS prototype, removed once it had served its purpose; it is in git history.)

## It is deliberately not in the validation commands

`yarn lint`, `yarn build` and `yarn test` are the gates that must be green on every commit. The
conformance suites are an acceptance measure across plans 01–03: parity for pages a plan has not
implemented yet is *expected* to be red, and failing the build on it would mean no commit could ever
pass. Progress is tracked by watching the scorecard move, not by a pass/fail gate.

`yarn test` does not pick the harness up: `turbo test` runs per-workspace scripts and root `test/`
is not a workspace. `test/conformance/**` is additionally excluded in `vitest.config.ts` so that a
stray root `vitest` cannot try to run the Playwright a11y spec, whose filename matches vitest's
default glob.

## Deliberate divergences from the spec

A page that this build consciously does **not** serve keeps its parity row, and that row stays red.
Parity is blind to quality by design, so it cannot tell "we forgot" from "we replaced it on purpose";
the reason has to be written down.

### `/ajnationalityact` is not served

The captured page asks the applicant to classify themselves under the British Nationality Act 1981 by
picking a section from a list of five. `NAT-1` forbids exactly that, and the spec itself flags it as
"the highest-risk comprehension point in the whole service" (`journey-map.md` §6).

Plan 01 task 5 replaced it with seven pages that ask facts an applicant can answer and derive the
section server-side: `/naturalisation`, `/placeofbirth`, `/dateofbirth`, `/parentstatusatbirth`,
`/britishcitizen`, `/citizenshipsection` and `/cannot-use-this-service`. None of those is in the
spec's §3 inventory, so none of them earns a parity row — they are measured by `NAT-1`..`NAT-8` in
the improvements suite instead.

The consequence to expect in the scorecard:

- **Parity rows against `/ajnationalityact` report as documented non-ports (skipped).** The page returns 404, and
  `test/conformance/map.js` maps it to `null` so its rows say why rather than staying red.
- **The `J-` journey orderings skip it** and walk only the pages that are ported (`J-minor` walks 14; see "Minor
  journey" below).
- **Integrity `I-1` passes**, because the escape hatch it probes for cannot exist on a page that is
  not served.

The mapping the derivation uses is the prototype's, and it is **not legally validated** — see
`libs/deed-poll-journey/src/journey/citizenship-derivation.ts`. Nothing in this repo asserts that a
given date and place yields the legally correct section, and `NAT-4` (letting an applicant challenge
a derived section) and `NAT-5` (exposing provenance for inspection) are still red: the provenance is
recorded on the journey, but no read-only case-state endpoint exposes it yet.

### The minor journey's divergences

Four are written up under "Minor journey (2026-12-14)" below: the minor's age is taken from the date of birth
only; a married minor exits to `/apply-as-an-adult`; the nationality pages are shared with minor copy rather
than forked; and `/minorsconsentletter` takes the api's five file types.

### `/courtconsideration` and `/courtconsiderationdocuments` are not in the capture

Added by the business on 2026-12-17 (plan `docs/plans/completed/20261218-citizen-court-consideration.md`): both routes ask "Is
there anything you want the court to consider?" after `/ajuploadsupporting` and before `/ajconsent`, and, when a reason
is ticked, offer an optional evidence upload. Neither page is in the spec's §3 inventory, so neither earns a parity row;
their rules are measured by the page tests and `libs/deed-poll-journey/src/journey/page-validation.test.ts`. The
supporting-documents guidance on `/ajuploadsupportinginfo` and the minor's supporting-documents page no longer asks for
a written request not to publish; it says the applicant can tell the court later in the application. Details and the
rows to expect are under "Court consideration (2026-12-18)" below.

### `C-25` cannot pass: check-answers has nothing to summarise for a new session

`C-25` asserts that `/check-answers` renders at least one summary row, from a **fresh session** that
has answered nothing. This build's summary shows the answers the applicant has actually given, so a
session with no answers correctly shows none — and the page says so, with a link to the first question.

Fabricating rows to satisfy the assertion would mean showing someone a summary of answers they have not
given, which is the opposite of what the pattern is for. The row set is measured instead by
`src/pages/(journey)/check-answers.test.ts`, which walks a complete adult own-name journey and asserts all 17
rows the captured summary has, in order. `C-25` stays red.

Every other parity row for the shared tail is green: `P-22`…`P-25` and `C-22`…`C-24` cover
`/ajconsent`, `/submittersemailaddress`, `/contacttelephonenumber` and `/check-answers` itself.

### Uploaded evidence is stored by the api, and the gate holds until it is

The captured service accepts a supporting document on `/ajuploadsupporting` and lets the applicant send
the application from `/check-answers`. This build sends each accepted file to `deed-poll-api` as it is attached
and holds it only with the `documentId` the api returns (`docs/plans/20261214-citizen-5b-web-evidence-uploads.md`).
Sending an application whose evidence was never kept, and taking the fee for it, would be worse than not sending it
at all, so `submissionBlocker` (`libs/deed-poll-journey/src/journey/check-answers.ts`) still returns
`unstored-evidence` for any route that holds a file without a stored document, and the payment-return route refuses
to submit for the same reason (`/application-not-sent`). There is no setting that switches this off
(`docs/plans/completed/20261213-upload-evidence-gate.md`). Against an api without the citizen upload routes every
upload is refused as "not available", so nothing is held and a required upload page cannot be passed.

The accepted types narrow to the api's five (PDF, JPG, PNG, TIFF, Word `.docx`). The captured service also took
legacy Word, spreadsheets, ODF, RTF, CSV and plain text, and its format line listed them. **No suite moves**:
`parity/pages.test.js` compares reachability and headings and `parity/fields.test.js` field types, and integrity I-3
(a bounded `accept` list) still holds with five types. The divergence is recorded here so that a later suite that
measures the format line or the accepted types is not read as a regression.

`adult-own-name.spec.ts`, `adult-legal-rep.spec.ts` and `adult-on-behalf.spec.ts` in `e2e-tests/tests/deed-poll/`
walk past check your answers with stored evidence; the own-name and on-behalf specs pay and reach the confirmation.

### The session times out at 24 minutes, but says nothing before it does

`journey-map.md` §1 lists a session-timeout warning as **global page furniture**: a
`govuk-warning-text` banner naming an absolute wall-clock time, plus a `govuk-timeout-warning` modal with
`data-minutes-idle-timeout="24"`, `data-minutes-modal-visible="5"` and `data-url-redirect="/session/reset"`.

Plan 01 task 11 implements the **timeout** — `src/security/session.ts`, 24 minutes, rolling, so
the clock runs from the last request — and none of the furniture. Nothing warns the applicant, and
`/session/reset` is not served (the spec records it as uncaptured, so there is nothing to port it from).

Two consequences, both deliberate and neither measured by the suites, which only look at the pages the
spec inventories:

- **The furniture is missing from every page.** It belongs with the rest of the shared layout work, not
  with the cookie policy that makes the timeout real.
- **WCAG 2.2.1 Timing Adjustable is at risk.** A time limit with no warning and no way to extend it
  relies on the "essential exception", and a service holding someone's name, address and date of birth in
  a session has a decent case for it — but the captured service chose to warn instead, and so should this
  one. The warning is the accessible answer; the timeout without it is the smaller half of the change.

### D9 and D10 — both red, because the harness cannot yet reach the summaries they measure

Both defects are about two rows on the summary being indistinguishable. Both tests used to pass
**vacuously**, and now each has a guard that fails instead, so a green can only mean the rows were compared:

- **`D1` is now green.** `/contacttelephonenumber` renders `type="tel"` with `autocomplete="tel"` and
  no numeric rule.
- **`D10` is red on its guard.** `/legalrepresentative` is served (plan
  `20261213-representative-branches.md`), so the test no longer returns early. But it then asks for
  `/check-answers?journey=change_name_legal_rep`, a query this app ignores: the page renders the harness
  session's own draft, which holds only the `/journeytype` answer. The test now requires at least two email
  rows before it compares labels, so it fails there. The fix is in place: the two email rows carry distinct
  labels in `src/pages/(journey)/check-answers.ts`, and `src/pages/(journey)/check-answers.test.ts` asserts
  that over a walked legal-rep and on-behalf draft. The harness assertion becomes real when it walks the
  branch rather than naming it in a query.
- **`D9` is red on its guard.** It asserts against the **minor** check-answers page. The minor journey is
  built and its summary carries "Minor's …" rows (asserted by `src/pages/(journey)/check-answers.test.ts`),
  but the harness asks for it through the same ignored query and gets the one-row draft instead. Its guard
  used to be "some key matches `/minor/i`", which the `/journeytype` question ("Are you changing the name of
  an adult or a minor?") satisfied on every summary; it now needs a "Minor's …" row. It turns green when the
  harness walks the minor branch.

## Changing the spec

The parity and improvements suites are **generated** from the markdown, so they grow automatically —
but the guard fails first, deliberately, so that a spec edit is never accidental:

1. Add the page, field or defect to the relevant table in `.business_context/MoJ_forms/journey-map.md`.
2. Run `yarn test:conformance:spec`. It fails, naming the count that moved.
3. Update `EXPECTED` in `test/conformance/spec/spec-guard.test.js`.
4. New defects take the next free id (`D13`…). **Never renumber** — ids are referenced by tests.

## What is not measured

Declared rather than hidden; `report.js` prints these on every run.

- The post-submission confirmation page — never captured, so its reference format and timescales
  cannot be checked against the spec. `/confirmation` is designed to the GOV.UK confirmation-page
  pattern and **states no timescale**: §7's open question 1 asks what the page shows, including the
  expected wait, and it is unanswered, so a wait time here would be a promise the service has not made.
- **The whole payment leg.** `journey-map.md` mentions no fee, no card page and no payment at all: the
  capture stops at check-answers. `/pay` (POST only), `/payment-return/{draftId}`, `/payment-pending`,
  `/payment-failed`, `/payment-unavailable`, `/payment-problem`, `/application-not-sent` and `/confirmation` are therefore designed against the GOV.UK Pay integration pattern rather than ported,
  they earn no parity rows, and nothing in the conformance suites exercises them. They are measured by their own
  page tests. With evidence stored at the api (plan `20261214-citizen-5b-web-evidence-uploads.md`),
  `adult-own-name.spec.ts` walks a payment that succeeds, one still pending, one that fails and is retried, and
  payments unavailable, and `adult-on-behalf.spec.ts` pays to the confirmation. `/application-not-sent` and
  `/payment-problem` are still visited directly for axe.
- **One WCAG rule, on one page.** `/payment-pending` carries a `<meta http-equiv="refresh">`, which
  axe-core's `meta-refresh` rule fails as WCAG 2.2.1. It is the only exclusion in the e2e accessibility
  gate (`expectNoAccessibilityViolations(page, "/payment-pending", ["meta-refresh"])`) and the only rule
  this service knowingly fails. The reasoning is in `src/pages/(payment)/payment-pending.ts`:
  nothing here is a time limit on the applicant's own input, the wait is capped at `MAX_PAYMENT_CHECKS`
  after which the refresh stops, and the manual "Check your payment again" link means the page works with
  the refresh blocked or ignored — the page test covers that link; the e2e walk that exercised it is removed until uploads are stored. **Confirm this
  with an accessibility auditor before assessment**; the alternative is dropping the auto-refresh and
  leaving only the link, which costs nothing but convenience.
- Error-state copy for every field.
- The save-for-later resume flow.
- Server-side rejection of a disallowed upload MIME type — `report.js` still lists this, but it is
  now covered: `I-6` and `I-7` upload a `.exe` and an oversized file for real. The line in
  `report.js` is stale rather than true.
- Whether a derived citizenship section is **legally correct**. Both redesign documents state the
  legal mapping is unvalidated, so the acceptance criteria assert structure only.
- **WCAG 2.5.8 Target Size, in the harness's `a11y` layer.** `pages.spec.ts` asks axe-core for the
  `wcag22aa` tag, and `target-size` — the only rule carrying that tag — ships **disabled**, so asking
  for the tag alone runs no rule at all. The layer therefore reports a clean 2.2 AA pass for the
  captured service without having measured the one criterion 2.2 added that it can fail. Left as it is
  because the harness measures the spec and is not rewritten (plan 01 task 1); the criterion is
  measured on **this build** instead, by `e2e-tests/tests/deed-poll/accessibility.ts`, which enables the
  rule explicitly. All 25 captured pages fail 24px targets, so passing it is an improvement on the
  original rather than a regression being held off — which is why it is asserted on the rebuild and not
  on the fixtures.

## Run artefacts

`report.js` writes `test/conformance/last-run.json` and the a11y config writes
`test/conformance/a11y-results.json`. Both are gitignored: their contents depend entirely on which
target `HARNESS_BASE_URL` pointed at, so a committed fixture-mode run would misreport this app's
score. The timestamp is intentionally omitted from `last-run.json` so two local runs diff cleanly.

## Citizen sign-in (2026-12-02)

The captured service is anonymous; this rebuild signs citizens in with IDAM before the first question
(`docs/plans/20261201-citizen-sign-in.md`, ADR-0011). The harness keeps measuring the journey rather than the
sign-in page:

- **`client.js` signs in when the gate asks.** A request the rebuild sends to `/login` is followed by one sign-in
  through the local IDAM simulator (deed-poll-admin's `deed-poll-idam` on 5556, citizen `citizen@example.com`,
  seeded by `yarn test:e2e` or by hand), then repeated. Fixture mode never meets the gate, so nothing changes
  there. `HARNESS_SIGN_IN=false` turns it off; `HARNESS_CITIZEN_EMAIL` and `HARNESS_CITIZEN_PASSWORD` override the
  account.
- **The a11y suite signs in before each page** when `HARNESS_BASE_URL` is the app rather than the fixtures.
- **Run the suites one file at a time** (`node --test --test-concurrency=1 …`), and restart the app between suites:
  each fresh harness session now costs a sign-in, and a whole run in parallel reaches the page-view rate limit
  (2,000 per 15 minutes per address, `src/security/rate-limit.ts`), which then answers 429 and reads as a
  conformance failure.

**Expected differences, not chased:** `/` goes to the public `/eligibility` page (not captured) rather than to
`/journeytype`; the header carries "Your applications" and "Sign out" when signed in; signing out, timing out and the IDAM pages are not
in the capture.

**Measured against `origin/master` `ff6ccdf`**, both run serially against the local mock, with no vault secrets:

| Suite | master | this branch |
|---|---|---|
| Integrity | 29/29 | 29/29 |
| Parity | 64/136 | 64/136, the same 72 red |
| Improvements | 19/29 | 19/29, the same 10 red |
| A11y (against the app) | 14 passed, 11 failed, 1 skipped | the same, the same 11 |

## Saved applications (2026-12-05)

Answers now live in a `deed-poll-api` draft, not the session (`docs/plans/completed/20261202-citizen-2c-save-and-return.md`).
`/__conformance/case` therefore opens the draft before it reads the citizenship record (decision 11), and still returns
no `answers`. The record is now taken when `/citizenshipsection` is **posted** rather than when it is shown: a record set
on the GET is not in the draft the next request reads.

Run serially against the local mock, one file at a time, app restarted beforehand, with no vault secrets. Compared with the
phase 1 table above, whose counts are subtests; these are the `node --test` counts per file, so read the **pass/fail
split**, not the totals:

| Suite | Phase 1 (`ff6ccdf` + sign-in) | This branch |
|---|---|---|
| Integrity | 29/29 | 29/29 (`submission`) and 2/2 (`sign-in`) |
| Parity | 64/136 | `fields` 30/67 and `pages` 27/49 passed |
| Improvements | 19/29 | 20/29 (`defects` 8/12, `redesign` 12/17) |
| A11y (against the app) | 14 passed, 11 failed, 1 skipped | 14 passed, 11 failed, 1 skipped |

**Reset the mock before the a11y run** (`POST /__mock/reset` on :3200). The signed-in citizen now has drafts, and a
sign-in with an application lands on "Your applications" (plan `20261214-citizen-3b-dashboard.md`, decision 4;
before it, a sign-in resumed the draft) rather than on `/journeytype`, so the suite's sign-in waits for a
page that never comes and every test times out at 30 s. An earlier run on this branch recorded 1 passed and 24 failed
for that reason; with a fresh mock the figure is the phase 1 one.
## Representative branches (2026-12-13)

`/legalrepresentative` and `/consentlettertolodgeonbehalfofanadult` are served (plan
`docs/plans/20261213-representative-branches.md`). Run serially (`--test-concurrency=1`) against this branch's mock:
the package scripts run files concurrently as the one seeded citizen, and about 33 parity rows then fail at sign-in
(`/oauth2/callback 403`) rather than on the page.

| Suite | Saved applications | This branch |
|---|---|---|
| Parity | 64/136 | 76/136 |
| Improvements | 20/29 | 20/29 as measured; 18/29 expected once the D9 and D10 guards fail (see below) |

The rows that turned green: `F-3`..`F-6`, `C-3`, `C-4`, `P-3`, `P-3h`, `P-4`, `P-4h`, `E4`, `E5`,
`J-adult-legal-rep` and `J-adult-on-behalf`. Every remaining parity failure is the minor journey (phase 2), plus `C-25`.

The improvements figure was measured while `D9` and `D10` still passed vacuously. Review then tightened both guards
("D9 and D10" above), which turns each red until the harness walks the branch it measures; the suite was not re-run
after that change.

## Minor journey (2026-12-14)

The minor journey is built end to end (plan `docs/plans/20261214-citizen-minor-journey.md`), including a new exit,
`/apply-as-an-adult`, that is not in the capture. Run serially (`node --test --test-force-exit --test-concurrency=1 …`)
against this branch's mock, which was reset first, with the app restarted before each suite and no vault secrets:

| Suite | Representative branches | This branch |
|---|---|---|
| Parity | 76/136 | 130/136 |
| Improvements | 20/29 as measured (18/29 expected once the D9 and D10 guards fail) | 21/29 |
| Integrity | 29/29 and 2/2 | 31/31 (`submission` and `sign-in`) |

**Parity, now green:** every minor page is reachable and headed as captured (`P-9`..`P-15`, `P-18`, `P-20` and their
`h` rows), with their fields and composition (`F-`/`C-` rows), plus edges `E6`, `E7`, `E9`, `E10` and `J-minor`.
`P-17`, `F-38` and `F-39` now report as skipped documented non-ports, and `J-minor` walks the 14 ported pages of its
ordering. **Still red, six rows:** `C-25` (above), `E8`, `E11`, `F-32`, `F-34` and
`O-/minorsdateofbirthandstatus`. Every one is a deliberate divergence below.

**Improvements, now green:** `D2`, `D4` and `MIN-5`. **Still red:** `D6`, `D8`, `D9`, `D10`, `MIN-1`, `MIN-6`, `MIN-8`
and `NAT-4`. `D8`, `MIN-6` and `NAT-4` are out of scope for the plan. The others are explained below and under
"D9 and D10" above.

**Integrity:** unchanged at 31/31. `I-4` ("an age above 17 is rejected on the minor path") passes only because its
post carries an age of 25 and no date. The page has no age field, so it refuses the post for the missing date of
birth. The real rule (under 18 on today's
Europe/London date) is measured by `libs/deed-poll-journey/src/journey/page-validation.test.ts` and the
`/minorsdateofbirthandstatus` page tests.

### The minor's age is the date of birth only

The captured `/minorsdateofbirthandstatus` asks three overlapping age questions: a date of birth, an age in years
(`_number_1`, bounded only by `maximum: 17`) and "Is the minor aged 16 or 17?" (`_radios_1`). It then lets the
self-declared radio decide the consent-letter step, which is a legal step (`journey-map.md` §5.1 and §7 open question
4; `minor-journey-nationality-redesign.md` §8). This build asks only for the date, which must be a real past date that
makes the minor under 18 today. Whether the minor is 16 or 17 is worked out from the date and decides whether
`/minorsconsentletter` is on the route. The consequences:

- **`D2` is green**: the page title and h1 agree.
- **`F-32`, `F-34` and `O-/minorsdateofbirthandstatus` stay red**: the number and radio fields are not built.
- **`E10` is green only by coincidence, and `E11` is red.** Both edges drive the radio the page no longer has.
  `fillOtherFields` fills the date with the year 2010, which makes the minor 16 today, so either answer goes to
  `/minorsconsentletter`. When a 2010 birth turns 18, `E10` will go red as well (the page will refuse the date). That
  is the harness's fixed date at work, not a regression.

### A married minor exits to `/apply-as-an-adult`

`/minorsmaritalstatus` = Yes goes to `/apply-as-an-adult`, which explains that the application has to be made as an
adult application. Its one action, "Start an adult application", deletes the draft and starts again at `/journeytype`.
The spec's edge to `/ajyourself` is marked as inferred from the option hint (§7 open question 2). Taking it would carry
a minor's answers into an adult journey. **`E8` stays red.** `/apply-as-an-adult` is not a journey page, so a journey
that leads there is incomplete and cannot reach payment.

### The nationality pages are shared, with minor copy, not forked

`/ajnationality`, `/naturalisation`, `/placeofbirth`, `/parentstatusatbirth`, `/cannot-use-this-service`,
`/citizenshipsection` and `/check-answers` show copy that names the minor when the journey type is Minor
(`/minorsnationality` is not built, and `/dateofbirth` is skipped because the minor's own date of birth is already
known). A fresh harness session has no Minor answer, so it reads the adult copy, as with D9 and D10. **`D6`, `MIN-1`
and `MIN-8` stay red** here, and are measured by the page tests of those routes instead. **`MIN-5` is green**: the
minor supporting-documents page asks for citizenship evidence. `/ajnationalityact` stays unserved on the minor path,
as on the adult path.

### `/minorsconsentletter` takes the api's five file types

The captured page also accepts `text/rtf`. This build accepts the same five types as the other upload pages (PDF, JPG,
PNG, TIFF, Word `.docx`; see "Uploaded evidence is stored by the api" above). No suite moves, and `I-3` still holds.

## Court consideration (2026-12-18)

Plan `docs/plans/completed/20261218-citizen-court-consideration.md` adds the two pages above to both routes and rewords one line
of guidance on both supporting-documents info pages.

**Measured on 2026-12-18**, serially (`node --test --test-force-exit --test-concurrency=1 …`), mock reset before each
suite, against this branch's app and mock with `deed-poll-redis` and `deed-poll-idam` running:

| Suite | Before (minor journey) | This branch |
|---|---|---|
| Parity | 130/136 | **130/136** |
| Improvements | 21/29 | **21/29** |
| Integrity | 31/31 | **31/31** |

No row moved. The six red parity rows are the minor journey's (`C-25`, `E8`, `E11`, `F-32`, `F-34`,
`O-/minorsdateofbirthandstatus`). The two new pages did not turn any edge or ordering row red, because no captured edge
names `/ajconsent`'s predecessor and the ordering walks only the spec's pages. The expectations below were written
before the run and are kept as the reasoning:

- **Edges into `/ajconsent` and the `J-` orderings.** The captured service goes `/ajuploadsupporting` → `/ajconsent`;
  this build goes through `/courtconsideration` first. An edge or ordering row that expects `/ajconsent` straight after
  the supporting upload, or a walk whose filler does not answer the new question, would turn red. That would be this
  divergence, not a regression.
- **The guidance line.** A parity or composition row that compares the supporting-documents info pages' text would see
  the reworded Gazette line. Today's parity rows compare reachability, headings and field types, so none moved.
- **Integrity.** No row probes the new pages. Their server-side rules (nothing ticked, `None` with a reason, an unknown
  code, a reason with no text, more than 1,000 characters counted as the api counts, `None` clearing the text) are
  measured by the unit tests, not the harness.
