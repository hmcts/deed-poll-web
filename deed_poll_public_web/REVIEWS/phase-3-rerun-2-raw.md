# Phase 3 (Submission) — re-review #2, raw notes

```
CANARY-IN:   1b38da3d
HEAD:        c37dc18
SCORES:      SPEC GUARD 13/13 · PARITY 138/138 · INTEGRITY 30/30 · IMPROVEMENTS 5/29
PROBE:       A fresh adult submission allocated KBDP2026-00009; deedpoll_referencecounter afterwards reads (year=2026, lastSerial=9) and (year=2025, lastSerial=1).
CANARY-OUT:  33b539aa-KBDP2026-00009
```

Method: rebuilt `dist/` from HEAD (`npm run build`, exit 0), killed the stale pid 97069, restarted
`node dist/main.js` (pid 11148). Harness run against that build. All attacks below are over HTTP
against :4000 with a cookie jar and real CSRF tokens, with Postgres queried after each.

## Probe data to clean up

See the "rows allocated" section at the end of this file.

## Findings

(appended as confirmed)

---

### F1 — MAJOR — the NEW-6 fix gated five answers on `isMinorApplication()` but not the ROUTE: a married minor is still sent through `/onbehalfofminordeclaration`, and the parent columns are still written

**Files:** `deed_poll_public_web/src/journey/pages/shared-nationality.pages.ts:117-119` (the `next()` of `/ajnationalityact`); `deed_poll_public_web/src/submission/build-record.ts:165-188` (parent columns, ungated).

`cda95cc` (NEW-6) resolved the route once, in `isMinorApplication()`, and routed `type`, the name
source, `maritalStatus`, `ageOfMinor`/`minorDateOfBirth` and `nationalitySubject` through it. The
commit message says those "five answers cannot disagree about which journey ran". Two things it did
not touch still disagree:

1. **The page route.** `/ajnationalityact`'s `next()` reads the RAW answer, not the resolved route:

```ts
  next: (answers) =>
    answers['journeytype_radios_1'] === 'Minor'
      ? '/onbehalfofminordeclaration'
      : '/ajuploadsupportinginfo',
```

A married minor's `journeytype_radios_1` is still `Minor` (E8 changes the page route only — the
docstring of `isMinorApplication()` says so explicitly), so after `/ajnationalityact` the app sends
an applicant it has just classified as an **adult** case to *"Make a declaration on behalf of the
minor"*, and then to the **minor** supporting-documents page. The E8 exit is only half-applied.

2. **The parent columns.** `buildRecord()` gates `ageOfMinor` and `minorDateOfBirth` on `isMinor`
   but writes `parents`, `parentRelationship`, `parentAddress1/2/TownCity/Postcode/Country`,
   `secondParentName` and `secondParentRelationship` unconditionally — the same class of defect the
   NEW-6 comment describes for `ageOfMinor` ("an adult case carrying an `ageOfMinor` would tell a
   caseworker there is a child involved when there is not").

**Reproduction** (`/tmp/rv/a4_e8submit.js`, run against the HEAD build on :4000): Minor →
`/parentsdetails` (Pamela Q Parent, mother, 9 Parent Road, "more than one person" = Yes) →
`/additionalparentdetails` (Peter Parent, father) → minor names → `/minorsmaritalstatus` = **Yes**
(E8) → adult journey, marital status Married/civil partnership. Route observed:

```
/minorsmaritalstatus -> /ajyourself          (E8, correct)
/ajnationalityact    -> /onbehalfofminordeclaration   <-- h1 "Make a declaration on behalf of the minor"
```

Submitted as `KBDP2026-00010`. The row:

```
type                     | Adult
maritalStatus            | MarriedCivilPartnership
newForename              | E8Adult                  <-- adult names, correct
ageOfMinor               | (null)                   <-- gated, correct
minorDateOfBirth         | (null)                   <-- gated, correct
parents                  | Pamela Q Parent          <-- NOT gated
parentRelationship       | mother                   <-- NOT gated
parentAddress1           | 9 Parent Road            <-- NOT gated
parentCountry            | Wales                    <-- NOT gated
secondParentName         | Peter Parent             <-- NOT gated
secondParentRelationship | father                   <-- NOT gated
```

So an **Adult**-typed case reaches the caseworker naming two people with parental responsibility
over a minor who, per the same record, does not exist. That is precisely the contradiction NEW-6 set
out to remove, surviving in the six columns the fix did not enumerate. The applicant also signed a
declaration made "on behalf of the minor" for an adult application — `dateOfDeclaration` is set from
it and `check-answers` shows the row "Declaration on behalf of the minor" on an adult case.

**Why green tests missed it:** `build-record-minor.spec.ts` asserts the E8 case for `type`, names,
`maritalStatus`, `ageOfMinor`, `minorDateOfBirth` and `nationalitySubject` — the six things the fix
changed. It asserts nothing about `parents*`/`secondParent*` on that path, and nothing walks the E8
route past `/minorsmaritalstatus` to check which page comes after `/ajnationalityact`. This is the
"checked presence, not the whole set" shape.

**Confidence:** high — both halves reproduced over HTTP and read back out of Postgres.

---

### F2 — MINOR — `check-answers` for an E8 applicant shows BOTH journeys' answers, so the summary contradicts itself and the applicant confirms a minor's name change they are not making

**File:** `deed_poll_public_web/src/journey/check-answers.ts:118-160` (`walkRoute`).

Consequence of F1's route bug rather than an independent defect, but it is what the applicant sees,
so it is worth separating. `walkRoute()` reconstructs the route by following `next()`, so it faithfully
follows the same half-applied E8 exit and produces a 29-row summary carrying **two sets of names and
two marital-status answers**:

```
Minor's new forenames        | MinorNew
Minor's new surname          | MinorSur
Minor's marital status       | Yes
Applicant's new forenames    | E8Adult
Applicant's new surname      | AdultSur
Applicant's legal marital status | Married/civil partnership
Declaration on behalf of the minor | Confirmed
```

Observed on the same run as F1 (`/tmp/rv/a4_e8submit.js` prints the summary keys). An applicant
reviewing this cannot tell which name change they are applying for, and only the adult set is stored.

**Confidence:** high — reproduced; it is the printed summary above.

---

### F3 — MAJOR — the applicant's and representative's **country** is collected as a REQUIRED field, shown on check-answers, and then silently discarded at submission

**Files:** `deed_poll_public_web/src/submission/answer-mapping.ts:128-131` (the comment that
authorises the drop); `deed_poll_public_web/src/submission/build-record.ts:134-145` (applicant and
representative address writes, no `country`); `deed_poll_public_web/src/journey/page-definition.ts:60`.

`ADDRESS_PARTS` marks country **required**, with the stated reason *"Country is required because the
captured service asks for it and the deed is posted to this address"* (page-definition.ts:41-42). The
mapper's comment then says:

```
 * a slightly denormalised line. `country` maps only for the parent group, the one place the
 * schema has a country column.
```

That schema claim is **true** — I checked: `grep -n -i country prisma/schema.prisma` returns only
`183` (`placeOfBirth`'s doc comment) and `210: parentCountry String? @db.VarChar(100)`. But the
conclusion drawn from it is the wrong one. The `county` part, in the same function, has no column
either and is **folded onto line 2 rather than dropped**, with the reasoning spelled out two lines
above: *"losing part of a postal address to which the deed is sent would be worse than a slightly
denormalised line."* `country` is treated the opposite way for the same problem, and the file
contains both arguments.

`FlatAddress.country` exists and `flattenAddress()` populates it (`answer-mapping.ts:196`), so it
looks handled; only the parent group ever reads it. `grep -rn "\.country" src/ --include=*.ts` finds
exactly one non-spec write: `build-record.ts:177  parentCountry: parentAddress.country`.

**Reproduction** (`/tmp/rv/a5_country.js`): adult own-name journey, applicant address country =
`REPUBLIC OF IRELAND`. check-answers renders it (`summary shows country? true`). Submitted as
`KBDP2026-00011`. Searching **every** address column on that row for the string:

```sql
select count(*) ... where "displayReference"='KBDP2026-00011' and (
  "applicantAddress1" ilike '%IRELAND%' or "applicantAddress2" ilike '%IRELAND%' or
  "applicantTownCity" ilike '%IRELAND%' or "applicantPostcode" ilike '%IRELAND%' or
  "parentCountry" ilike '%IRELAND%' or "applicantBuildingNoName" ilike '%IRELAND%');
-->  cols_with_ireland = 0
```

Row: `applicantAddress1 | 77 Country Lane`, `applicantTownCity | Overseasville`,
`applicantPostcode | ZZ1 1ZZ`, `applicantAddress2` and `parentCountry` both NULL. The country is
gone. The caseworker posts the enrolled deed to "77 Country Lane, Overseasville, ZZ1 1ZZ" with no
indication it is not in the UK. `applicantAddress2` is unbounded `text` (schema.prisma:152), so the
fold that already exists for `county` had room for it.

Same for the legal-representative group (`legalrepresentative_address_1`) — `build-record.ts:142-145`
writes address1/2/townCity/postcode and no country.

**Why green tests missed it:** `address-fold.spec.ts` and `answer-mapping.spec.ts` assert
`flattenAddress()` returns the country in `FlatAddress`, which it does — the loss is at the *caller*.
`build-record.spec.ts` asserts the columns it writes, and a column that is never written has no
assertion to fail. This is "asserted presence in the intermediate value, not in the row".

**Confidence:** high — reproduced, and the absence verified by searching every candidate column
rather than the one I expected.

---

### F4 — BLOCKER — after a real double-click, the LOSER's `session.save()` clobbers the durable half of the latch **and restores the cleared answers**, so the next Submit creates a SECOND case for the same application

**Files:** `deed_poll_public_web/src/journey/journey.controller.ts:218-222` (the in-flight branch's
`req.session.save()`); `:237-244` (the winner's `recordSubmission` / `emptyJourney` / `save`).

The RERUN-1 fix correctly moved the in-flight latch out of the session into a process-local map,
*because* express-session deserialises a separate copy per request — that reasoning is in
`submit-once.ts:36-48` and it is right. But the fix left **both** requests calling
`req.session.save()`, and the durable half of the latch (`submittedReferences`) plus the answer
clearing (`req.session.journey = emptyJourney()`) are still session state. The loser's copy of the
session was deserialised *before* the winner ran, so it contains:

- no `submittedReferences[journeyId]` entry, and
- the **full 15 pages of answers**, with the journey id intact.

The loser then writes that stale copy back over the winner's. Whichever finishes last wins, and the
loser is the one that finishes last by construction: it `await awaitSubmission(journeyId)` (line 219),
i.e. it deliberately blocks until the winner has published — so its `save()` is *always* after the
winner's. The precaution that makes the loser show the right reference is the same thing that makes
it overwrite.

Net effect: `IN_FLIGHT` correctly holds the double-click to one write, and then the session is
returned to the pre-submit state — latch cleared, answers restored, Submit button rendered again.

**Reproduction** (`/tmp/rv/a8_isolate.js`, HEAD build on :4000, row counts from Postgres):

```
tag=Iso73905
  concurrent pair: 302 /application-sent | 302 /application-sent
  rows: 13 -> 14  (pair created 1)                     <-- NEW-1 still fixed
  answers survive in session? true  Submit present? true   <-- session restored
  rows after a further submit: 15  (created 1)          <-- SECOND case, same applicant

 displayReference | createdOn
 KBDP2026-00014   | 2026-08-06 09:39:34.075
 KBDP2026-00015   | 2026-08-06 09:39:34.132
```

Deterministic: 3/3 consecutive runs identical (rows 16→17→18, 18→19→20, 20→21→22).

**Contrast that isolates the mechanism** (`/tmp/rv/a9_single.js`) — a **single** submit behaves
correctly:

```
single submit -> 302 /application-sent  rows + 1
answers survive? false   Submit present? false
```

So the session clearing works; only the concurrent path loses it. Earlier full run
(`/tmp/rv/a7_double.js`) produced `KBDP2026-00012` and `KBDP2026-00013`, both
`newForename=DblNew, oldForename=DblOld, applicantEmail=probe@example.com` — two cases, one
applicant, which is verbatim the NEW-1 defect the whole latch exists to prevent, merely displaced
by one click.

**Severity:** BLOCKER. It is the original NEW-1 outcome (two cases, two references, one applicant)
reachable by an entirely ordinary interaction — double-click Submit, then press Submit again on the
page the app itself renders with the button still live. It also means the applicant's personal data
is *not* cleared from the session after a successful submission on this path, which contradicts the
stated privacy position at `journey.controller.ts:239-242`.

**Why the gate test cannot see it:** `double-submit-e2e.spec.ts:238-257` asserts
`submissions.calls === 1` and `[302, 302]` for the pair — both still true — and then the test ends.
Nothing after the concurrent pair inspects the session or POSTs again. The adjacent test that *does*
re-POST after success (`:285`) runs the **single**-submit path, so it never has a loser to clobber
its session. Two tests each covering half the scenario, with the defect living only in the
combination. This is the "one page, not all 25 / first match, not the count" shape applied to
sequencing.

Note also that this is a fix-introduced regression in the same family the brief warns about: the
`await awaitSubmission()` added by `894898c`/`25315b3` for a good UX reason is what guarantees the
stale write lands last.

---

### F5 — MINOR — a `displayReference` collision is an unrecoverable retry loop: the rollback that protects the sequence also guarantees the retry re-allocates the *same* colliding reference forever

**Files:** `deed_poll_public_web/src/submission/submission.service.ts:55-81` (allocation inside the
transaction); `deed_poll_public_web/src/submission/reference-number.service.ts:46-56`
(`allocateSerial` via `upsert`/`increment`).

The transaction boundary is **correct** and I verified it (see the positive result below). But the
two properties combine badly. The counter increment is *inside* the transaction that inserts the
row, so a failed insert rolls the counter back too — deliberately, so "a failure cannot leave a
consumed serial with no case attached to it". The consequence is that the *next* attempt allocates
the identical serial, and if the reason for the failure was a `displayReference` uniqueness
collision, every retry collides identically. The applicant is invited to "try again" on a page that
can never succeed, indefinitely.

`displayReference` is `@unique` (schema.prisma:76 — `displayReference String? @unique`, verified) and
this database is **shared** with `power_app_nest` (DECISIONS.md D1), whose own reference service is
a second implementation of the same allocation. The comment at reference-number.service.ts:43-44
argues the two cannot collide because the counter is keyed by year alone and both apps lock the row
— which is sound for two apps that both use the counter. It does not cover a row created any other
way: a caseworker-entered case, a migrated record (`migratedRecord` exists in the schema for exactly
that), a data fix, or a restore that rewinds the counter but not the rows.

**Reproduction** (`/tmp/rv/a10_txn.js` then `/tmp/rv/a11_retry.js`). I simulated a foreign row
holding the reference the app would next allocate:

```sql
-- counter was 22, so the app will next allocate KBDP2026-00023
insert into deedpoll_deedpoll (id,"displayReference","referencenumber","createdOn","modifiedOn")
values (gen_random_uuid(),'KBDP2026-00023',23,now(),now());
```

Then a complete adult journey → Submit:

```
submit -> 500 (submission-failed page rendered)
counter: 22 -> 22   (ROLLED BACK, good)
rows for tag: 0     (no partial write — good)
answers retained? true  Submit present? true
```

The good half is real: **no partial write and no hole in the sequence**. Then the retries:

```
  attempt 1: 500  counter=22
  attempt 2: 500  counter=22
  attempt 3: 500  counter=22
  attempt 4: 500  counter=22
```

Four attempts, all 500, counter never moves. Removing the squatted row restores service immediately
(next submit → 302, `KBDP2026-00023`), which confirms the collision was the sole cause and the latch
release (`decision.claim.fail()`) is working.

**Severity MINOR** because it needs a reference to exist that this app did not create — I have not
demonstrated a path by which the two apps collide unaided, and I do not claim one. Recording it
because the *shape* is what D1 warns about, the failure mode is total for the affected applicant,
and a single `catch` that retried on unique-violation (or allocating the serial in its own committed
transaction) would remove it.

**Positive result worth recording:** the phase's headline transaction requirement holds. A failure
inside `$transaction` left no `DeedPoll` row, no orphan note, and no consumed serial; the answers
stayed in the session and the latch released for a genuine retry.

---

### Guard falsification results

Break-and-confirm, each restored afterwards (`git status --porcelain src/ prisma/` = 0 lines at the
end of each):

1. **RERUN-3 fold check** — replaced `if (county)` with `if (false && county)` in
   `page-validator.ts:256`. Full suite: **3 failed, 389 passed**, all three in
   `journey/page-validator.spec.ts` by name (e.g. line 161). Load-bearing, and the *right* test
   fails. ✓

2. **RERUN-4 call site** — replaced `applyAnswers(state, posted, fieldNames(page))` with
   `Object.assign(state.answers, posted)` in `journey.controller.ts:352`, rebuilt, restarted, ran
   the harness: **`✖ I-8: clearing an optional field deletes the stored answer`**. So the new
   harness AC is genuinely load-bearing — the "assertion that cannot fail" the author describes
   fixing in `c37dc18`'s message really was fixed. I checked this rather than believing it. ✓

3. **CI schema-drift gate** — changed `parentPostcode` to `VarChar(12)` in the copy.
   `npm run check:schema-drift` → `✗ SCHEMA DRIFT … line 195: copy : parentPostcode String?
   @db.VarChar(12)`, exit 1. Wired into CI at `.github/workflows/schema-drift.yml:36-38` on
   `push`/`pull_request`. Load-bearing. ✓

4. **RERUN-2 `parseWholeNumber` regex** — I could not falsify it by reintroducing the old
   whitespace-stripping check, because the `Number.isInteger` guard that follows now catches `"2 5"`
   on its own; the 49 tests stayed green. That is *not* a vacuous-test finding: I checked whether the
   regex is load-bearing for anything else and it is — without it, `''`→0, `'-1'`→-1, `'0x11'`→17,
   `'1e2'`→100 and `' +5'`→5 would all be accepted as ages. The regex and the `isInteger` check are
   redundant for the specific RERUN-2 input and each necessary for different inputs. No finding. ✓

---

### F6 — MINOR — `minorDateOfBirth` is bounded only by "not in the future", so a minor case stores a date of birth in the year 0100 alongside `ageOfMinor = 10`

**Files:** `deed_poll_public_web/src/journey/page-validator.ts:115-150` (`validateDateParts` — no
lower bound); `deed_poll_public_web/src/submission/build-record.ts:56-63` (`toDate`).

`validateDateParts()` enforces `/^\d{4}$/` on the year, a real calendar date, and `mustBePast`. There
is no lower bound, so any four-digit year from `0100` onward is accepted for a minor's date of birth.
(`0001`–`0099` *are* rejected, but incidentally: `new Date(1, 0, 1)` maps two-digit years to 1901, so
the round-trip check fails. That is the right outcome for the wrong reason, and it means the
rejection boundary is 0100 rather than anything considered.)

I am deliberately **not** filing the age/DOB non-cross-check: `DECISIONS.md:289-291` records it as a
reproduced spec gap that a previous reviewer agreed may stand, and I agree. This is a different
point — the absence of *any* plausibility bound on the date itself, on the one page where the service
does enforce an eligibility rule (`max: 17` on the age).

**Reproduction** (`/tmp/rv/a12_dob.js`, `/tmp/rv/a13_dobstore.js`): minor journey,
`minorsdateofbirthandstatus_number_1 = 10`, date `1 / 1 / 0100`. The page accepts it (302 to
`/ajnationality`). check-answers renders `1 January 100`. Submitted as `KBDP2026-00024`:

```
displayReference | ageOfMinor |  minorDateOfBirth   | type
KBDP2026-00024   |         10 | 0100-01-01 12:00:00 | Minor
```

A `Minor`-typed case with a date of birth 1,926 years before submission. `toDate()`'s only guard is
`Number.isNaN`, which this passes. Also observed accepted: `age=10, dob=1950` and `age=0, dob=1900`.
A future DOB *is* correctly rejected ("Minor's date of birth must be in the past"), so the guard that
exists works — there is simply no floor.

**Severity MINOR** — needs a deliberately absurd entry, and the caseworker would see it. Recording it
because a `mustBeAfter`-style bound is the same one-line shape as the `mustBePast` field the codebase
already has, and because 0100 being the boundary is an accident of JS date semantics rather than a
decision anyone made.

---

### What I attacked and could not break

Recorded so the author knows where not to look again, and because a held guard is a result.

1. **RERUN-3 fold bound, boundary-probed over HTTP** (`/tmp/rv/a6_fold.js`). Exact boundary
   behaviour, all correct:
   ```
   line2=100 county=100 (fold 202): 200  "Address line 2 and county must be 98 characters or fewer in total"
   line2=98  county=""  (fold 98):  302
   line2=100 county=""  (fold 100): 302   <-- county absent, line2 at its own limit: correctly allowed
   line2=98  county=1   (fold 101): 200  rejected
   line2=97  county=1   (fold 100): 302  accepted
   ```
   Off-by-one clean at both 100 and 101, and the `if (county)` narrowing does not create a hole
   because line 2 alone is capped at 100 by its own part limit. The schema claim in the comment
   (`parentAddress2` is `VarChar(100)` at schema.prisma:207) is **true** — verified by grep, quoted:
   `207:  parentAddress2   String? @db.VarChar(100)`.

2. **NEW-3 `FIELD_BOUNDS` completeness.** Enumerated `maxLength` for all 31 fields across the whole
   registry from the built code. Every `text`/`email`/`tel`/`number` field carries a bound; the 17
   without one are radios, checkboxes, multiuploads, addresses and dates — none of which reach a
   scalar column unbounded (options are set-validated, address parts have per-part limits, dates are
   parsed). No unbounded free-text path to the database found.

3. **`applyAnswers` deletion scope (RERUN-4).** Tried to clear a *routing radio* by POSTing
   `/ajnationalityact` with only the free text and no radio (`/tmp/rv/a1_clear.js`). The POST was
   correctly rejected 200 with an error summary; the stored radio and free text both survived. The
   docstring's argument ("every radio that routes is required, so validation rejects the page before
   this is reached") holds. I also checked the premise it rests on — that every field is rendered
   unconditionally — against `form-page.njk:45` (`{% for field in page.fields %}`, no conditional)
   and against all six `content/*.njk` templates: four extend `form-page.njk`, and the two that
   extend `layout.njk` are the zero-field content pages, where `applyAnswers` iterates nothing.

4. **Transaction boundary / partial write.** Forced a real failure inside `$transaction` (see F5).
   No `DeedPoll` row, no orphan `deedpoll_notes` row, counter unchanged at 22, answers retained in
   session, latch released. The phase's headline requirement holds.

5. **PII in logs.** Grepped `/tmp/rv.log` across ~15 submissions for every distinctive value I
   posted (`Probe`, `Dbl`, `Iso`, `Txn`, `Pamela`, `probe@example`, `7946`, `MinorNew`,
   `Country Lane`, `IRELAND`): **zero matches**. The success log is `Submission stored:
   KBDP2026-00023` — reference only. I also checked the failure path specifically, since it logs
   `error.message` from Prisma, which can echo a payload: the unique-violation message names only
   the column, and a deliberately-provoked value-too-long error rendered `Column: (not available)`
   with none of the three sensitive values I planted in it. No PII in logs on either path.

6. **PII in URLs.** The reference is never a query parameter; `/application-sent` reads
   `req.session.lastSubmittedReference` and redirects to `/journeytype` without one
   (`journey.controller.ts:127-141`). Confirmed live: every submission redirected to a bare
   `/application-sent`.

7. **Note-column bound (`describeUploads`, VarChar(2000)).** Probed the truncation arithmetic
   directly with adversarial inputs: 10 files at name lengths 50/100/200/255/500/1000 (max 1845
   chars), the boundary region where one huge line meets the footer (1890–1940-char names, all 80
   chars out), and 30 files (3 upload fields × 10) at 60-char names with the longest real MIME type
   (1944 chars). Never exceeded 2000. Held.

8. **CI schema-drift gate.** Exists, is wired into CI on push and PR, passes today, and fails on real
   drift with the offending line named (falsified above). The phase deliverable is genuinely
   delivered. Independently verified the drift script's premise: the copy really is the original plus
   a banner, and `check:schema-drift` compares post-banner.

9. **Reference-number format.** All 16 references allocated during this review matched
   `KBDP{year}-{5-digit}` exactly. No `KBDR` and no format variation from this journey.
