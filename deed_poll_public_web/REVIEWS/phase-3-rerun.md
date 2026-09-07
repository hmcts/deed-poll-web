# Phase 3 re-review — 2026-08-05

Why this exists: the first Phase 3 review's report was truncated in transport and three of its eight
findings (NEW-2, NEW-4, NEW-5) never arrived. They are unrecoverable — the session transcript holds
**zero** `isSidechain` records, so the sub-agent's raw output exists nowhere on disk. Steve directed
a re-review of the same risk surface rather than a guess at three missing numbers.

Under review: HEAD `fda8689`, i.e. commit `5099217` plus the four NEW-* fixes. Same risk surface as
`phase-3.md`. The brief told the reviewer to treat the surface as unreviewed, to give deepest
attention to what the five known findings did not touch, and to attack the four fixes rather than
read them.

Findings: **4 raised · 4 accepted and independently reproduced · 0 rejected.** One BLOCKER is a
**regression introduced by my own NEW-1 fix**. RERUN-1 and RERUN-3 are **FIXED** (see below); RERUN-2
and RERUN-4 are accepted and outstanding. **Update 2026-08-06: all four RERUN findings are now FIXED.
The gate still does not pass — NEW-2, NEW-4 and NEW-5 remain `NOT TRIAGED`, and being unrecoverable
does not make them absent.**

## Canary ledger

| Line | Reported | Expected | OK? |
|---|---|---|---|
| CANARY-IN | `531efc9e` | `531efc9e` | ✅ |
| HEAD | `fda8689` | `fda8689` | ✅ |
| SCORES | 13/13 · 138/138 · 29/29 · 5/29 | same | ✅ |
| PROBE | `KBDP2026-00022`, counter reads 22 | serial 22 (I read `lastSerial 21` before the run) | ✅ |
| CANARY-OUT | `6a948c6d-KBDP2026-00022` | token B + PROBE | ✅ |

Every line intact, and the PROBE is the strongest form: I read the counter at `21` **before**
spawning the reviewer, so `KBDP2026-00022` was a value I could predict and it could not fabricate.
CANARY-OUT carries token B concatenated with it, so the brief survived to the end of the run. The
incremental-write process fix (see AGENTS.md) held: the report was on disk before it was returned.

Ledger notwithstanding, I reproduced all four findings from scratch. A ledger proves execution, not
correctness.

## RERUN-1 — BLOCKER — ACCEPTED (reproduced) — a regression from my NEW-1 fix

`src/submission/submit-once.ts:91` (the `already-sent` branch) with
`src/journey/journey.controller.ts:207`. A **second application in one session is silently discarded
and the applicant is shown the first application's reference.**

My NEW-1 fix latches on `req.session.submittedReference`, which is never cleared. But the submit
handler *does* clear the answers (`req.session.journey = emptyJourney()`), so the journey restarts
clean and the app invites a whole new application: every page accepts input, `/check-answers` renders
the new person's details with a working Submit button, and `POST /check-answers` returns
`302 /application-sent`. Nothing is written.

Reproduced: walked two complete adult journeys in one cookie jar. Both confirmations rendered
`KBDP2026-00036`. Database: `newForename` `Alpha` only — `Beta` is absent. `lastSerial` advanced once.

This is not the double-click it was built to stop: the journeys are minutes apart and hold different
people's data. It is the case `/ajyourself` explicitly offers — a legal representative filing for two
clients from one browser loses the second, on a page stating it was sent. **Worse than NEW-1**, which
created a spare case; this destroys an application and lies about it.

Confirmed a regression, not pre-existing: `git show 5099217:…/journey.controller.ts` has no
`already-sent` gate at all.

Invisible to the suite because every test asserts *one submission from one journey* — a property the
bug satisfies harder than the correct code does. Worse than invisible, in fact: one test **demanded**
it. `double-submit-e2e.spec.ts` re-seeded a complete journey after submitting, to "prove the guard is
the latch rather than the cleared answers", and asserted no second submission — but re-seeding creates
a NEW application, so the assertion was RERUN-1 written down as a requirement. That is the sharpest
lesson here: the test did not miss the defect, it specified it.

**Fixed.** The latch now keys on `JourneyState.id` — the identity of the application — instead of
`req.sessionID`. A session is a browser; an application is what gets submitted. `submittedReference`
became two fields with two jobs: `submittedReferences` (journey id → reference) is the latch's durable
half, and `lastSubmittedReference` is display state for the confirmation page. Conflating those is
what showed the second applicant the first one's reference.

Two things the implementation got wrong first, both caught by tests rather than by reasoning:

- **Minting the id in the submit handler reopened NEW-1.** Two concurrent requests each deserialise
  their own session copy, so each minted a *different* id, took a different latch, and both wrote —
  3 cases for 2 applications. The id must be assigned on the first answered page, so it is already
  persisted when the double-click arrives. Same underlying trap as the original NEW-1 session-flag
  attempt, in a new disguise.
- **The already-sent branch set no display reference**, so re-POSTing application A after sending B
  showed B's reference. Reachable, and no test covered it until falsification found the line could be
  deleted with the suite still green.

Verified live against Postgres, not only in Jest: two complete journeys in one cookie jar now yield
`KBDP2026-00037` and `KBDP2026-00038`, both rows present with their own applicant. The NEW-1
concurrent double-click still yields exactly one case (`KBDP2026-00039`). Every new assertion was
falsified — reverting to `req.sessionID` fails the two RERUN-1 tests and *only* those, leaving the
three original NEW-1 tests green.

## RERUN-2 — MAJOR — ACCEPTED (reproduced) — FIXED

`src/journey/page-validator.ts:280,286` with `src/submission/build-record.ts:143`. **A space inside
the minor's age defeats the age-17 cap and nulls `ageOfMinor`.**

The numeric check strips whitespace before testing (`/^\d+$/.test(v.replace(/\s/g,''))`), so `"2 5"`
passes. The `max` check does not strip: `Number("2 5")` is `NaN`, and `NaN > 17` is `false`, so the
cap passes too. Prisma writes `NaN` as **NULL** rather than erroring.

Verified directly: both checks pass, value written is `NaN`. Result is a case filed as `Minor` with
no age recorded to contradict it. Also fires on the plausible typo `"1 0"` — a fat-fingered `10`.

The two checks disagreeing about what a number is, is the defect; either both strip or neither does.

### The fix

Neither strips, and neither decides on its own. `parseWholeNumber()` in `page-validator.ts` is the
single place a `number` answer is interpreted; the numeric check and the `max` check both read its
**one parsed value**, so they cannot disagree about what the value IS. Two independent readings of the
same characters was the defect, not the particular regex.

Internal whitespace is **rejected, not stripped** — the choice worth recording, because stripping is
the shorter fix. Stripping reads `"1 8"` as eighteen and refuses it *for being over the cap*, which
decides on the applicant's behalf that they meant a number they did not type. `"must be a number"` is
the honest message: the service does not know whether they meant 18, 1, or 8. Surrounding whitespace
is unaffected (`readPostedAnswers()` already trims, and `" 5 "` is still accepted) — only internal
whitespace makes the value two numbers.

Second line of defence in the mapper: `wholeNumberOrNull()` in `build-record.ts` replaces a bare
`Number(minorAge)` on `ageOfMinor`. Not redundant — a session cookie created **before** this fix can
still hold `"2 5"`, and the reason the original was invisible is that Prisma writes `NaN` to an `Int?`
column as NULL *silently* rather than erroring. Same shape `toDate()` already used, and the RERUN-3
lesson applied: the writer owns what reaches the column.

Both halves falsified before being trusted. Reverting the validator fails the 6 new validator tests
and only those; reverting the mapper guard fails 3 of its 4 new tests (the `''` case passes either
way, because `orNull()` already handles it — recorded so the guard is not credited with more than it
does). `git diff` clean afterwards.

Verified live on `:4000` as well as in Jest, since that is how it was found: `"2 5"`, `"1 0"`, `"1 8"`
and `25` all re-render 200 with `Minor&#39;s age must be a number` in the error summary — the numeric
message, not the cap — while `17` and `" 5 "` redirect 302.

A test the fix is not credited for: a **property** test asserting that whatever the validator accepts
for a number field, `Number()` converts to a real integer. It carries an explicit
`expect(accepted.length).toBeGreaterThan(0)` guard, because a property test over a list that rejects
everything passes while proving nothing. That is the assertion that would have caught this class
rather than these literals.

## RERUN-3 — MAJOR — ACCEPTED (reproduced) — FIXED — and `FIELD_BOUNDS` cannot fix it

`src/submission/answer-mapping.ts:153` vs `prisma/schema.prisma:207`. **The county fold overflows
`parentAddress2 VarChar(100)`.**

`flattenAddress()` has no column for county, so it appends it to line 2:
`[lineTwo, county].filter(Boolean).join(', ')`. Both parts are bounded at 100 (`ADDRESS_PARTS`), both
individually valid — the concatenation is 202 characters into a 100-character column. Verified
arithmetically; the reviewer observed the live 500, retried 3×, same result, failure page naming no
field.

**My NEW-3 fix structurally cannot close this**: `FIELD_BOUNDS` bounds a field, and the constraint is
on a *concatenation of two fields*. Any per-field bound is the wrong shape here.

And the reason it survived is another false comment of mine, the same species as NEW-6.
`page-definition.ts:38` says the shared schema's address columns are unbounded `text` — true of
`applicantAddress1/2` (schema:151-152), **false of the `parentAddress*` group** (schema:206-207,
`VarChar(100)`), which the D2 migration added later. I corrected that comment once already after D7
found it wrong in the other direction, and it is wrong again.

### The fix

The constraint is on a **concatenation**, so it needs a home of its own. `foldAddressLineTwo()` in
`answer-mapping.ts` is now the single place the two parts become one column value, exported so the
**validator bounds the very string the mapper writes** — the alternative, a second join in the
validator, would let the two drift onto different strings and reinstate the bug silently.

Three derived constants rather than literals: `ADDRESS_FOLD_LIMIT = 100` (the narrowest column the
value reaches), `ADDRESS_FOLD_SEPARATOR = ', '`, and `ADDRESS_FOLD_CONTENT_LIMIT` = the limit minus
the separator = **98**, which is the number the applicant is told. Deriving it means the message
cannot disagree with the rule.

`page-validator.ts` checks the fold in the address branch, **after** the per-part length check and
**only when county is non-empty**:

- After, because when a part is itself over 100 the per-part message is the actionable one — it names
  one field and one number. Ordering comes from block order, not from the `continue` (which
  `fail()`'s first-error-per-field rule already makes redundant); falsified by swapping the blocks.
- Only-when-county, because line 2 alone is already within the column, and an applicant who left
  county blank must never be shown a message about a county.

The message names **both** fields — either can be shortened, and nothing on the screen tells the
applicant the two are stored together.

**Not** fixed by shrinking the per-part limits to 49 each. That would reject a long, real line 2 that
fits the column perfectly well on its own, and this address is where the deed is posted. Nor by
truncating in the mapper: silently dropping part of a postal address is worse than an error the
applicant can act on.

Verified rather than reasoned:

- **The consequence is real.** `docker exec deedpoll-pg psql` inserting `repeat('B',100) || ', ' ||
  repeat('C',100)` into `parentAddress2` → `ERROR: value too long for type character varying(100)`.
  Probe row left nothing behind (`DELETE 0`). The column types were read from the live database
  (`\d deedpoll_deedpoll`), not from the comment that had already been wrong twice.
- **Pre-fix behaviour, live.** With only the combined check removed and the service rebuilt,
  `/parentsdetails` **302s to `/minorsnewname`** carrying the 202-character fold.
- **Post-fix behaviour, live.** Same request → **200**, error summary, "Address line 2 and county must
  be 98 characters or fewer in total", anchored at `#parentsdetails_address_1-address_line_one`, both
  values still in the form so it is fixable.
- **Seven falsifications**, each failing the right test by name and nothing else: guard removed (3
  fail) · `>` off-by-one against the content limit (only "accepts the pair at exactly the limit") ·
  blocks swapped (only "still reports the PER-PART error first") · limit raised to 202 (6) ·
  separator unaccounted for (2) · mapper joining with `' | '` instead of the shared function (1).
  `git diff` clean after each.
- One falsification **found a weak test**: removing the `continue` after the per-part failure broke
  nothing, because `fail()` already keeps one message per field. The real ordering property is block
  order, and that is what the swap falsification pins.

`address-fold.spec.ts` (9 tests) additionally asserts the rule is **reachable** — two maximal valid
parts must exceed the limit — so if the per-part bounds are ever tightened, a test says the rule has
become dead code instead of leaving it to be assumed.

## RERUN-4 — MAJOR — ACCEPTED (reproduced) — FIXED 2026-08-06

`src/journey/journey-session.ts:183` with `journey.controller.ts:317`. **Clearing an optional field
never clears it.** `readPostedAnswers()` drops empty values (`if (value !== '') out[field] = value`)
and the writer is a merge (`Object.assign(state.answers, posted)`) — so **no code path can delete an
answer.**

Reproduced over HTTP: entered middle name `Withdrawn` on `/ajnewname`, returned and submitted the
field blank. The input still renders `Withdrawn`, and check-answers still shows it. A withdrawn
middle name persists into a legal name record.

Affects **7** optional scalar fields (`grep -c "required: false" src/journey/pages/*.ts` = 7 — the
reviewer's count is exact). Address composites are correctly unaffected: the parts branch rebuilds
the object rather than merging into it. The reviewer also produced a record asserting `Section1`
while carrying the free text for `NoneOfTheAbove` — two contradictory answers, both on check-answers.

Conformance AC I-1 passes because it checks the text is *present* when `NoneOfTheAbove` is chosen,
never *absent* when it is not — presence-not-count again, the same blind spot as the last four gates.

### The fix

`applyAnswers(state, posted, fields)` in `journey-session.ts` is now the single writer of answers on
the submit path, replacing `Object.assign` at `journey.controller.ts:352`. For each field the page
offered: present in `posted` → store it; absent → **delete** it. Nine unit tests.

Two things make deletion safe, and both are the reason this is a new function rather than a one-line
change:

- **Scoping to `fieldNames(page)`.** A blanket "delete anything not in this POST" would wipe the rest
  of the application, because the journey branches — the adult route passes through pages the minor
  route does not, and their answers are legitimately absent from every POST. One test asserts a page's
  write leaves another page's answers alone.
- **Absence meaning blank rather than "not asked".** True here because `form-page.njk` renders every
  field of a page unconditionally, so a submission always carries them. Radios are the one type a
  browser omits entirely when nothing is selected — harmless because every routing radio is required,
  so validation rejects the page before the writer runs. Both facts were checked in the templates and
  the page definitions, not assumed; if either stops holding, the scoping is what fails, and it fails
  loudly as a lost answer rather than silently.

Uploads are untouched: files live in `state.uploads`, never in `answers`, and no page mixes a
multiupload field with any other. Asserted, because "clearing now deletes" is exactly the change that
would destroy an applicant's evidence if that separation ever stopped holding.

Falsified twice, because the fix has two halves that fail differently. Reverting `applyAnswers` to the
merge fails **5 of the 9** new tests by name; the 4 that still pass are precisely the ones asserting
behaviour the merge shares (overwrite, fieldless no-op, uploads untouched), which is the right answer
rather than a weak one. Reverting the controller call site alone fails the new conformance AC I-8.
Restored, `git diff` clean, 392/392.

### The harness blind spot, closed — and my first attempt at closing it was vacuous

New AC **I-8** in `test/conformance/integrity/submission.test.js` asserts the absence half directly:
store a sentinel in the optional middle name, submit the field blank, then require it gone from both
the replayed input and check-answers. INTEGRITY is now **30/30**.

The first version of I-8 passed against a build with the defect deliberately reintroduced. Two
independent reasons, both worth recording because each is a trap the next test in this file can fall
into:

1. It asserted on `text($)`, which reads `$('main').text()`. A stored answer is replayed as
   `value="…"` — an **attribute**, which no text extraction can ever see. The assertion was
   unfalsifiable by construction.
2. Its check-answers assertion was satisfied by an **empty summary**. `walkRoute()` reconstructs the
   route by walking `next()` from `/journeytype`, so a session that answered only `/ajnewname` renders
   "You have not answered any questions yet". The sentinel was absent because nothing rendered, not
   because it had been deleted.

Fixed by reading the `value` attribute and by walking the adult route from the start so the summary
actually contains the page. This is the same failure the file already records under a different name:
I asserted on the *presence of an absence* without checking the assertion could observe the thing at
all. A test that cannot fail is worse than a missing test, because it reports coverage it does not
have — and I had already written "presence-not-count, the same blind spot as the last four gates" two
paragraphs above while committing a variant of it.

Caught only because falsification is mandatory here. Had I trusted the green run, RERUN-4 would be
recorded as fixed *and* guarded, with the guard measuring nothing.

## What the reviewer attacked and could not break

Recorded so this file is not one-sided. All four NEW-* fixes hold under attack — each falsified in
source, the *right* test confirmed failing by name (the NEW-3 bound fails 44 times, once per field),
then restored; `git diff` empty afterwards, and I re-ran 351/351 green myself.

Also held: transaction boundaries (RERUN-3 gave a genuine mid-transaction failure — counter and
insert both rolled back, no hole in the sequence) · reference collision under 8 truly concurrent
sessions (8 rows, 8 distinct references, no skip) · reference format character-identical to
`power_app_nest` · the schema-drift gate · every other `VarChar` bound, the fold being the only
overflow · note truncation · PII in logs and URLs · composite injection · date coercion.

One latent hazard the reviewer raised but correctly declined to file as a finding, having failed to
reach it through the app: a Prisma **validation** error echoes the whole `data` payload, and it
confirmed that payload leaks name, email and phone verbatim. `logger.error(error.message)` at
`journey.controller.ts:229` is therefore safe only by accident — unmapped enums yield `undefined`
rather than a bad string, which raises a *runtime* error (message safe) instead of a validation error
(message toxic). Worth hardening in Phase 6 rather than trusting.

## Probe data

15 probe cases (`KBDP2026-00022`–`00036`) and their child rows deleted; the 8 pre-existing cases
remain. `lastSerial` deliberately left at **36**, not rewound — those references were rendered on
confirmation pages and re-issuing them would be worse than a gap. Same call as the first review made
at 21.

## Consequence for the gate

Phase 3 does **not** pass. All four RERUN findings are now fixed — RERUN-1 (blocker, of my own
making), RERUN-2, RERUN-3 and RERUN-4 — but **NEW-2/NEW-4/NEW-5 are still `NOT TRIAGED`**, and that
alone holds the gate shut. They are unrecoverable, not resolved; the honest position is that this
surface has three findings of unknown severity outstanding, and clearing the four I can see does not
change that. RERUN-3 showed the NEW-3 fix was
the right mechanism aimed one level too low — a per-field bound cannot reach a constraint on a
concatenation.

Two of the four findings trace to a **comment of mine asserting something false** (RERUN-3 directly;
NEW-6 the same species) — that is now three occurrences across two gates (D7, NEW-6, RERUN-3), and it
is the pattern to act on, not the individual comments. Acted on twice here: the fold constants are
**derived** from each other rather than written down, and the column widths behind them were read from
the live database rather than from a comment.

Measurements after the RERUN-3 fix: unit **373/373** (16 suites, up 14 from 359 — 9 fold tests + 5
validator tests), `tsc --noEmit` clean, conformance **13/13 · 138/138 · 29/29 · 5/29** — unchanged, and
PARITY holding at 138 is the point worth stating: the new rule bounds a **column**, not a question, so
it adds no screen and changes no captured behaviour. Post-submission is NOT MEASURED, so the harness
cannot see this fix either way; the live pre/post repro above is the evidence, not the suite counts.
No schema or migration touched — `git status` is four files, all under `src/` (D1 holds).

Measurements after the RERUN-2 fix (2026-08-06): unit **384/384** (16 suites, up 11 from 373 — 10
RERUN-2 tests across the validator and the mapper, plus the double-submit correction below),
`tsc --noEmit` clean, conformance **13/13 · 138/138 · 29/29 · 5/29** — unchanged again, and for the
same reason: this bounds a *value*, so it adds no screen and changes no captured behaviour. The
evidence for RERUN-2 is the live `:4000` probe above, not the suite counts, because post-submission is
NOT MEASURED. No schema or migration touched.

Two transient single-test failures appeared during this work and were **not** flakes: both occurred on
the first suite run immediately after restoring a falsified file, i.e. a stale transpile cache.
`jest --clearCache` then 7 consecutive clean runs at 373/373. Also lost time to a **stale `dist/`** —
the running service was a build predating the fix, and a second run silently died on `EADDRINUSE`
while the old process kept answering. `npm run restart` and `npm run check:fresh` exist precisely for
this; use them instead of hand-rolling start/stop.

One honest note on the unit runs: a single run showed 358/359 with one failure, and four consecutive
runs since have been clean. That run overlapped a falsification restore, which is the likely cause, but
I did not capture the failure output and cannot prove it — recorded rather than dismissed.

### Correction: that unexplained failure was a real flake, and it was in the NEW-1 gate test

The note above was wrong to lean on the cache explanation, and leaving it as "probably stale cache"
would have buried the actual defect. Resuming this work on 2026-08-06 the failure recurred, was
captured this time, and turned out to be **`double-submit-e2e.spec.ts` failing roughly one run in
three** — the test guarding NEW-1.

`expect(submissions.calls).toBe(1)` passed every time: ONE case was created, so the guard was never
broken. What varied was the *loser's* response — `[302, 201]` instead of `[302, 302]`. The cause was
the test's own synchronisation: `await setTimeout(50)` before releasing the held winner. That sleep
orders nothing. On a loaded machine the winner finished, cleared the answers and saved the session
before request 2 loaded *its* session, so request 2 read an **empty** journey, took the
"not complete" branch and re-rendered check-answers — 201, Nest's default for a POST that renders.
Confirmed by setting the sleep to `0ms`, which failed deterministically 3/3.

Fixed in the test, not the app: a middleware counts submit POSTs that have reached the handler
(express-session has already deserialised by that point, so an arrival means that request is holding
its own copy of the complete journey), and `waitForArrivals(n)` yields to the event loop until the
race genuinely exists. The third site waits for **3**, not 2, because that test already sent one
submit POST — waiting for 2 there would be satisfied before either concurrent POST arrived.

Still guards the defect, which is the only thing that makes the tightened test worth having:
stubbing the `IN_FLIGHT` check out fails the two NEW-1 tests by name, and only those. Then
`jest --clearCache` and **5 consecutive clean runs at 384/384**.

The lesson is the same one this file already records about CSRF token rotation, arriving from the
other direction: **a wall-clock sleep in a concurrency test is not synchronisation.** Worse here than
elsewhere, because this file's own header warns against "a guard that passes its own test most of the
time" — and the guard's test was itself passing most of the time. A test that fails 1-in-3 trains
whoever sees it to re-run rather than to look, so the next real regression in that file gets one
shrug. I shrugged at it twice before capturing it.

## Measurements after the RERUN-4 fix (2026-08-06)

Unit **392/392** (16 suites, up 8 from 384 — the nine `applyAnswers` tests are 8 net, one having
replaced nothing). `tsc --noEmit` clean.

Conformance, never blended, against a rebuilt `dist/` on a server started after the build:

| Signal | Result | Change |
|---|---|---|
| SPEC GUARD | 13/13 | — |
| PARITY | 138/138 | — |
| INTEGRITY | **30/30** | +1 (new AC I-8) |
| IMPROVEMENTS | 5/29 | — |
| A11Y | 26/26 | — |

INTEGRITY is the only signal that moves, and only because the harness gained an assertion. PARITY
holding at 138 is the point worth stating: deleting a withdrawn answer restores what the captured
service does, so it adds no screen and changes no captured behaviour. IMPROVEMENTS stays at 5/29 —
those are Phase 4+ redesign ACs and nothing here was aimed at them.

No schema, migration or template touched. Four files: two source, one unit spec, one harness AC.

Process note: I killed my own shell twice with `pkill -f "dist/main.js"`, because the pattern matches
the agent's own command line (exit 144). `pgrep -f`, then `kill <pid>`, and confirm the listening pid
with `ss -ltnp | grep 4000` before trusting a run — the stale-`dist/` trap this file already records
has a sibling, which is a *stale process* serving an old build while the new one dies on `EADDRINUSE`.
