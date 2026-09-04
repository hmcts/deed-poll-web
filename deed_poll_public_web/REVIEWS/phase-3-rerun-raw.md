# Phase 3 — adversarial re-review (raw, written as findings are confirmed)

```
CANARY-IN:   531efc9e
HEAD:        fda8689
SCORES:      SPEC 13/13 · PARITY 138/138 · INTEGRITY 29/29 · IMPROVEMENTS 5/29
PROBE:       KBDP2026-00022 ; deedpoll_referencecounter row (year=2026) reads lastSerial=22 afterwards
CANARY-OUT:  6a948c6d-KBDP2026-00022
```

PROBE method: full adult own-name journey walked over HTTP against the running app on :4000
(13 POSTs incl. one multipart upload), then `POST /check-answers` → 302 `/application-sent`,
confirmation page rendered `KBDP2026-00022`. Postgres before the run: `2026 | 21`; after: `2026 | 22`.
Row id `1138cd6e-0c58-40e3-9caf-1a8e67935c9b`.

Harness run observed: `HARNESS_BASE_URL=http://localhost:4000 node test/conformance/report.js` from
`/IdeaProjects/deed_poll_proto`, exit 0.

Findings appended below as confirmed.

---

## RERUN-1 — BLOCKER — a second application in one session is silently discarded and the applicant is shown the FIRST application's reference

**Where:** `src/submission/submit-once.ts:91-97` (`claimSubmission`, the `already-sent` branch)
with `src/journey/journey.controller.ts:207` (`res.redirect('/application-sent')` with no write).

**What breaks.** The NEW-1 double-click fix latches on `req.session.submittedReference`, which is
never cleared. But the submit handler *does* clear the answers (`req.session.journey =
emptyJourney()`, controller line 219), so the journey restarts cleanly and the app invites a
completely new application: all 25 pages accept answers, `/check-answers` renders the new
applicant's details with a working Submit button, and `POST /check-answers` returns
`302 /application-sent`. Nothing is written. The confirmation page then displays the *previous*
applicant's reference number.

This is not the double-click it was built to stop — the two journeys are minutes apart and hold
different people's data. It is the case `/ajyourself` explicitly offers: *"No, I am a legal
representative changing a client's name"* and *"on behalf of someone else"*. A legal rep filing
for two clients from one browser loses the second client's application, with a page stating it
was sent.

**Reproduction (observed, against the running app on :4000).** Walk the full adult journey twice
in one cookie jar, submitting after each:

```
FIRST REF: KBDP2026-00023
--- second journey, same session ---
check-answers has Submit button: true
SECOND SUBMIT -> 302 /application-sent
SECOND CONF REF: KBDP2026-00023      <-- the FIRST application's reference
```

Database after both submissions — one row, not two, and it holds the *first* applicant:

```
$ docker exec deedpoll-pg psql -U deedpoll -d deedpoll -c \
  "select \"displayReference\", \"newForename\", \"newSurname\", \"applicantEmail\"
   from deedpoll_deedpoll where \"displayReference\" like 'KBDP2026-0002%';"

 displayReference | newForename | newSurname |  applicantEmail
------------------+-------------+------------+-------------------
 KBDP2026-00022   | Probe       | Alpha      | probe@example.com
 KBDP2026-00023   | Probe       | Alpha      | probe@example.com
```

The second journey posted `newForename=Second`, `newSurname=Beta`,
`applicantEmail=second@example.com`. No row carries those values. `lastSerial` did not advance for
the second submit (23 before, 23 after), confirming the transaction never ran.

**Why a green suite cannot see it.** `submit-once.spec.ts` and `double-submit-e2e.spec.ts` both
assert *"one submission"* from a single completed journey. Refusing a second, different journey is
indistinguishable from refusing a double-click when the only thing counted is
`submissions.calls === 1`. The suite's assertion is satisfied *harder* by the bug.

**Confidence: high** — reproduced end to end over HTTP with database verification, twice.

**Note on the intended guard.** The `already-sent` branch is correct for a POST *refresh* (empty
journey, no new answers). What distinguishes the two cases is whether a complete, *unsubmitted*
journey is present. `journeyStatus(state).complete` is already computed at controller line 174 and
is true here — the handler has the information it needs and does not use it.


---

## RERUN-2 — MAJOR — a space inside the minor's age defeats the age-17 eligibility cap AND silently nulls `ageOfMinor`

**Where:** `src/journey/page-validator.ts:280` — `!/^\d+$/.test(v.replace(/\s/g, ''))` strips
whitespace before the numeric test but keeps the original string; `page-validator.ts:286` then
range-checks `Number(v)` on the *unstripped* value. `src/submission/build-record.ts:143` —
`ageOfMinor: isMinor && minorAge !== null ? Number(minorAge) : null`.

**What breaks.** The numeric check is applied to a whitespace-stripped copy, so `"2 5"` passes as
"numeric". The `max: 17` check is then applied to `Number("2 5")`, which is `NaN`, and `NaN > 17`
is `false` — so the only eligibility rule the service enforces silently does not fire. Two
consequences from one input:

1. **The eligibility cap is bypassed.** An applicant declaring an age of 25 on the minor journey
   is accepted and submitted as a `Minor` case.
2. **`ageOfMinor` is silently nulled.** `Number("2 5")` is `NaN`, and `NaN !== null`, so the guard
   passes it through. Prisma writes `NaN` into the `Int?` column as **NULL**, not an error — the
   value is lost with no rejection anywhere in the stack.

Effect 2 fires on any inner whitespace, including a plausible typo: `"1 0"` for 10.

**Reproduction (observed, against the running app on :4000).**

Validator, directly:

```
"25"      valid=false  Number()=25   ["Minor's age must be 17 or lower"]
"2 5"     valid=true   Number()=NaN  []       <-- cap does not fire
"9 9"     valid=true   Number()=NaN  []
```

Over HTTP, full minor journey with `answers[minorsdateofbirthandstatus_number_1]=2 5`:

```
POST /minorsdateofbirthandstatus -> 302 /ajnationality      (accepted, no error)
SUBMIT -> 302 /application-sent ref= KBDP2026-00025
```

Database — both probe rows have a NULL `ageOfMinor` despite an age being supplied and required:

```
 displayReference | type  | newForename | ageOfMinor |  minorDateOfBirth
------------------+-------+-------------+------------+---------------------
 KBDP2026-00024   | Minor | AgeProbe    |            | 2015-03-05 12:00:00   (posted "1 0")
 KBDP2026-00025   | Minor | AgeBypass   |            | 1999-03-05 12:00:00   (posted "2 5")
```

`KBDP2026-00025` also carries a date of birth of 1999 — a 27-year-old filed as a minor case, with
no age recorded to contradict it.

`buildRecord` in isolation confirms the coercion, ruling out anything in the HTTP layer:

```
ageOfMinor = NaN (typeof number)
```

**Why a green suite cannot see it.** `page-validator.spec.ts` tests the numeric rule with `'abc'`
(rejected) and the range rule with `'25'` (rejected). Neither exercises a value that is *numeric
after stripping* but *NaN unstripped* — the only input where the two lines disagree. `orNull`
correctly returns a non-null string, so `build-record.spec.ts`'s `!== null` guard is satisfied and
the `NaN` flows through untested.

**Confidence: high** — reproduced at the validator, at `buildRecord`, and end to end over HTTP with
database verification.

---

## RERUN-3 — MAJOR — the county fold overflows `parentAddress2` `VarChar(100)`, giving an unrecoverable 500 at submission

**Where:** `src/submission/answer-mapping.ts:153-154` —
`address2: [lineTwo, county].filter(Boolean).join(', ') || null` — against
`prisma/schema.prisma:207` `parentAddress2 String? @db.VarChar(100)`.

**What breaks.** `ADDRESS_PARTS` bounds each address part at 100 characters
(`page-definition.ts:50-60`). `flattenAddress` then **concatenates two of them** — address line 2
and county — into the single `address2` column, because the schema has no county column. Two
individually-valid 100-character parts produce a **202-character** value. For the *parent* address
group that column is `VarChar(100)`, so the write is rejected by Postgres.

This is the exact class NEW-3 was raised to close ("no answer this journey accepts can be rejected
by the database"), and `FIELD_BOUNDS` structurally cannot close it: the bound is per *form part*,
the constraint is on a *concatenation of two parts*. No per-field limit can be correct here while
the fold exists.

The comment at `page-definition.ts:38-44` is the reason this survived. It states the address columns
"are unbounded `text`" and specifically corrects an earlier claim that they were `VarChar(100)`.
That is true of `applicantAddress*` and `representativeAddress*` — and **false of the
`parentAddress*` group**, which the same commit that wrote the comment added as `VarChar(100)`
(schema lines 206-210). A Phase 3 author trusting the comment would conclude the fold is safe.

**Reproduction (observed, against the running app on :4000).** Minor journey,
`/parentsdetails` posted with a 100-char `address_line_two` and a 100-char `county`, both within
their form limits:

```
parentsdetails accepted?  302 /minorsnewname          <-- both parts pass validation
SUBMIT -> 500 null
BODY: Sorry, there is a problem with the service ... We could not send you...
```

The fold, in isolation:

```
parentAddress2 length = 202  into VarChar(100)
```

**Transaction boundary held** — no partial write, and no consumed serial:

```
 year | lastSerial          select count(*) from deedpoll_deedpoll where "newSurname"='Overflow';
------+------------          count
 2026 |         25           -----
                                 0
```

`lastSerial` was 25 both before and after the failed submit. The `$transaction` correctly rolled
back the counter increment with the failed insert, so the reference sequence has no hole. That part
of the design works and is worth stating.

**But the retry the error page invites cannot succeed.** The answers are deliberately left in the
session, so every retry re-sends the same over-long value:

```
retry 1: POST /check-answers -> 500
retry 2: POST /check-answers -> 500
retry 3: POST /check-answers -> 500
```

The failure page names no field. The applicant is told there is a problem with the *service* and
invited to try again, with no indication that anything they typed caused it. Recovery requires
guessing which of six address parts to shorten — and the form will happily re-accept the same
values, because each is individually within its limit. The county box is still prefilled with the
offending 100 characters.

**Why a green suite cannot see it.** `build-record.spec.ts` asserts the fold *joins* line 2 and
county (checking the comma-joined string), which is the behaviour, not the bound. The integration
spec `submission.int-spec.ts` exercises the parent address with realistic short values. Nothing
tests the fold at the limit of its inputs — the only place the two bounds disagree. `check:schema-drift`
passes, because the two files genuinely match; the drift here is between the form's bounds and the
schema, which no gate compares.

**Confidence: high** — reproduced end to end over HTTP, with the rollback and the retry loop both
verified against the database.

---

## RERUN-4 — MAJOR — clearing an optional field never clears it, so a withdrawn answer is persisted to the database

**Where:** `src/journey/journey-session.ts:183-185` — `readPostedAnswers` drops any value whose
trimmed string is `''`; `src/journey/journey.controller.ts:317` — `Object.assign(state.answers,
posted)` merges rather than replaces.

**What breaks.** A blank field is not "the answer is empty", it is *absent from the posted answers
entirely*. `Object.assign` then leaves the previous value in place. There is no code path that can
remove an answer once given: the only writer is a merge, and the only value that would overwrite it
is the one value the reader discards.

An applicant who types an optional answer, thinks better of it, deletes it and continues gets a 302
and a page that looks accepted. The old value is still in the session, still shown on
`/check-answers`, and is written to the database at submission.

**Reproduction A — a contradictory nationality record (observed, :4000).** `/ajnationalityact`
posted twice in one session: first `None of the above apply` + free text, then `Section 1 (1)` with
the text box emptied, exactly as a user correcting themselves would.

```
POST /ajnationalityact -> 302 /ajuploadsupportinginfo      (first)
POST /ajnationalityact -> 302 /ajuploadsupportinginfo      (correction, text box empty)

check-answers rows:
    Please choose a section              = Section 1 (1)
    If none of the above apply (optional) = I hold a special exemption certificate
```

Both rows are shown, contradicting each other. After submission:

```
 displayReference | nationalitySection |        nationalitySectionOther
------------------+--------------------+----------------------------------------
 KBDP2026-00035   | Section1           | I hold a special exemption certificate
```

The record asserts Section 1 **and** carries a free-text claim that none of the sections apply.
This directly undermines integrity check I-1, whose stated purpose is that the section and its
accompanying text are consistent — I-1 passes because it only checks the text is *present when
NoneOfTheAbove is chosen*, never that it is *absent when it is not*.

**Reproduction B — a withdrawn middle name (observed, :4000).** `/ajnewname` posted with
`ajnewname_text_2=DeletedMiddle`, then re-posted with that field empty:

```
POST /ajnewname -> 302 /ajoldname       (with middle name)
POST /ajnewname -> 302 /ajoldname       (middle name cleared)
middle-name box after clearing it: "DeletedMiddle"
```

`buildRecord` for that state: `newMiddleName = "DeletedMiddle"`. A deed poll is a legal record of
exactly which names a person is adopting — persisting a middle name the applicant explicitly
removed misstates the deed.

**Mechanism, isolated:**

```
readPostedAnswers({answers:{ajnationalityact_radios_1:'Section 1 (1)', ajnationalityact_text_1:''}}, [...])
  posted keys: [ 'ajnationalityact_radios_1' ]
```

The blank field is absent, so `Object.assign` cannot overwrite the stored value.

**Scope.** Every non-required scalar field: `ajnewname_text_2`, `ajoldname_text_2`,
`minorsnewname_text_2`, `minorsoldname_text_2`, `parentsdetails_text_6`,
`additionalparentdetails_text_2`, `ajnationalityact_text_1`. Composite (address) fields are **not**
affected — they are stored as a whole parts object, so re-posting replaces it and clearing address
line 2 does work. Verified: `address line 2 after clearing it: null`.

**Why a green suite cannot see it.** `journey-session.spec.ts` asserts that a blank field is not
stored — which is correct behaviour on a *first* visit and the bug on a second. No spec posts the
same page twice with a field emptied between the posts. The dropping of `''` is deliberate and
documented; what is missing is that a merge cannot express a deletion.

**Confidence: high** — reproduced over HTTP for two distinct fields, with the nationality case
verified in the database and the middle-name case verified through `buildRecord`.

---

# What I attacked and could not break

Stated so the author knows where not to spend triage.

**The four accepted fixes hold.** Falsified each by editing the source, confirmed the *right* test
fails by name, restored. `git diff` is empty and `npx jest` is 351/351 after restore.

| Fix | Falsification | Result |
|---|---|---|
| NEW-1 double-submit | removed the `IN_FLIGHT.has` latch | `double-submit-e2e.spec.ts:195` fails on the concurrent case; sequential specs still pass, so the concurrency-specific test is the one doing the work |
| NEW-3 field bounds | deleted `text: 100` from `FIELD_BOUNDS` | `field-bounds.spec.ts:56` fails **44 times**, once per unbounded field — a per-field table, not a presence check |
| NEW-6 married minor | `isMinorApplication` reduced to the raw first answer | 3 named failures in `build-record-minor.spec.ts` incl. "leaves ageOfMinor null" |
| NEW-4 enum maps | `Widowed: MaritalStatus.Single` | `answer-mapping.spec.ts:103` "does not record a widowed applicant as divorced" fails |

**Transaction boundaries — held.** RERUN-3 gave me a genuine mid-transaction failure. `lastSerial`
was 25 before and 25 after, and no `deedpoll_deedpoll` row was created. The `$transaction` wrapping
reference allocation and insert correctly rolls back both, so the reference sequence has no hole.
This is the phase's central risk and the design is right.

**Reference-number collision under real concurrency — held.** 8 independent sessions, each a
complete adult journey, all posting `/check-answers` simultaneously via `Promise.all`: 8× 302,
`KBDP2026-00027` … `KBDP2026-00034`, **8 rows and 8 distinct references**, counter at 34. No
duplicate, no skip, no gap. The row-lock `increment` does what its comment claims.

**Reference format drift — no drift.** Compared `src/submission/reference-number.service.ts`
against `power_app_nest/src/deed-poll/reference-number.service.ts` line by line: `compose` and
`formatSerial` are character-identical, and the public app's `KBDP`-only narrowing is correct since
`prefixForType` returns `KBDP` for every non-relinquishment type. Real allocation observed:
`KBDP2026-00022`, matching the caseworker app's `/^(KBD[PR])(\d{4})-(\d{5})$/` parser.

**Schema drift gate — passes, and genuinely compares.** `npm run check:schema-drift` reports no
drift, and the files do match. Note it cannot catch RERUN-3, which is form-bound vs column drift,
not file-vs-file.

**Other `VarChar` bounds — checked every one, only the fold overflows.** Every address part is
exactly at its parent column's limit (`postcode` 10/10, the rest 100/100). `nationalitySubject`
max 9 into `VarChar(20)`; provenance 18 into `VarChar(30)`; `joinName` of three 100-char parts is
302 into `VarChar(1000)`. Only `address2 = line2 + county` exceeds.

**Note-column truncation — held.** Three uploads with ~900-character filenames each (nominal note
~2700 chars): the stored note is **1948 characters**, under the `VarChar(2000)` limit, and names how
many were omitted. `describeUploads` truncation works.

**PII in logs — clean on the reachable paths, with one latent hazard.** Only two log sites exist
(`submission.service.ts:84`, `journey.controller.ts:229`) and both log a reference or
`error.message` only. I checked what Prisma puts in `error.message`: for the RERUN-3 overflow it is
`"The provided value for the column is too long… Column: (not available)"` — no PII. But a Prisma
**validation** error echoes the entire `data` payload, and I confirmed it leaks names, email and
telephone verbatim. Not currently reachable: an unmapped enum answer yields `undefined` (column
omitted) rather than a bad string, and `page-validator` rejects off-option values. Worth knowing
that `logger.error(error.message)` is only safe because of that, not by construction. **Not a
finding — not reproduced through the app.**

**PII in URLs — clean.** The reference is read from the session, never a query parameter;
`/application-sent` with no session redirects to `/journeytype`.

**Composite injection — held.** `answers[…_date_1][day][x]=1` and a duplicated
`answers[…_date_1][day]` array both re-render 200 with "must include a real day". The nested/array
coercion in `readPostedAnswers` does not produce a bogus date.

**Date coercion — held apart from RERUN-2.** `toDate` writes UTC midday, verified in the database as
`2015-03-05 12:00:00`. Probed `0001`, `0000`, `29/02/2024`, `1899` — impossible dates rejected,
valid ones stored. Only the *numeric* coercion is broken, not the date one.

**The deferred fifth finding is unchanged** — `/ajyourself`'s capacity answer still reaches no
column. Confirmed still true at this HEAD but deliberately not re-raised.

---

# Probe rows to clean up

All created by me against the live database. 14 `deedpoll_deedpoll` rows, `KBDP2026-00022` through
`KBDP2026-00035`. Notes cascade on delete, so removing the cases is sufficient.

```sql
DELETE FROM deedpoll_deedpoll WHERE id IN (
  '1138cd6e-0c58-40e3-9caf-1a8e67935c9b',  -- KBDP2026-00022 Probe Alpha       (PROBE)
  '4346f911-26af-4419-9390-98ff04a5e952',  -- KBDP2026-00023 Probe Alpha       (RERUN-1)
  '4872fc11-f2c5-430c-a3f6-a678a23240c4',  -- KBDP2026-00024 AgeProbe          (RERUN-2)
  '155cf902-9f7d-499f-897e-82da8b6dc6c9',  -- KBDP2026-00025 AgeBypass         (RERUN-2)
  '987fbe63-2418-4909-a485-378f46de8dc2',  -- KBDP2026-00026 Note Overflow     (note truncation)
  '28fc86da-492c-4372-b7e2-0c13078c774f',  -- KBDP2026-00027 Conc0             (concurrency)
  'a8807507-f48b-499c-aeb5-a22fa618a52e',  -- KBDP2026-00033 Conc1
  'e8f281d1-8f8a-448f-9c1e-841202e50ec3',  -- KBDP2026-00028 Conc2
  'e655a5a9-f14a-47d5-85c8-b37638fe1df6',  -- KBDP2026-00029 Conc3
  'ab733d9e-c228-4677-8407-41837e98eee5',  -- KBDP2026-00034 Conc4
  'ecda2ded-9b11-4c5c-8913-1ce2e645d99e',  -- KBDP2026-00030 Conc5
  'fac0941c-f608-4a39-933c-dd4debf2484a',  -- KBDP2026-00031 Conc6
  'cd14e307-4fdd-45cf-837b-c65be8bd902a',  -- KBDP2026-00032 Conc7
  'f41576fb-06bd-4885-8b23-dff54cd1964d'   -- KBDP2026-00035 Stale Leak        (RERUN-4)
);
```

`deedpoll_referencecounter` year 2026 now reads `lastSerial = 35`. **Leave it.** Rewinding it would
re-issue references already handed out on confirmation pages; a gap is the correct outcome of
deleting test cases.

Two further submissions were *attempted* and correctly rolled back (RERUN-3's overflow, retried 3×)
— they consumed no serial and left no row. Nothing to clean up for those.
