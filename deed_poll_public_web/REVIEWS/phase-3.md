# Phase 3 review — 2026-08-05

Reviewer brief: risk surface = transaction boundaries and partial writes; reference-number
collision and format drift; date coercion silently nulling; PII in logs or URLs; schema drift
between the two Prisma clients; what happens to an applicant's 15 pages when the write fails.
Under review: commit `5099217` (`feat(public-web): Phase 3 submission`).

Findings: 8 raised · 4 accepted, reproduced and FIXED · 1 accepted, verified, deliberately not fixed
(NEW-7 — needs a decision, not an edit) · 3 never arrived. Fixes: `cda95cc` (NEW-6, NEW-8),
`75c85c8` (NEW-3), `894898c` (NEW-1).

## Canary ledger

**The ledger was never received.** The report arrived truncated on delivery — twice. I have the
text from NEW-7 onward; the five ledger lines and findings NEW-1 to NEW-6 were cut off both on the
first completion and on an explicit resend request scoped to just those parts.

| Line | Reported | Expected | OK? |
|---|---|---|---|
| CANARY-IN | not received | `02ab834a` | UNKNOWN |
| HEAD | not received | `5099217` | UNKNOWN |
| SCORES | not received | 13/13 · 138/138 · 29/29 · 5/29 | UNKNOWN |
| PROBE | not received | serial 15 allocated; counter row read 15 after | UNKNOWN |
| CANARY-OUT | not received | `dec46a15` + PROBE | UNKNOWN |

Verdict on the gate: **execution unproven by the ledger — but proven by other means.**

This is the ledger detecting a failure mode I had not anticipated, and it is worth recording
precisely. It was designed to catch a reviewer that lost its brief or never ran anything. What
actually happened is a third thing: **the transport dropped the report**, so the instrument meant
to verify the reviewer could not itself be read. The canary cannot distinguish "reviewer fabricated"
from "harness truncated" — a gap in the design, not in the reviewer.

What substitutes for it: the reviewer's surviving text contains **specific observed values** it
could not have obtained without executing — a 1972-character truncated note from 60 files, a
`minorDateOfBirth` of `2014-04-03T12:00:00.000Z` from a live submission, `lastSerial: 12` unchanged
after a rolled-back failure, `parse()` returning null on `KBDP2026-100000`, a 117-line log with zero
PII matches, and a citation of `power_app_nest/test/reference-number.int-spec.ts:28`. It also
*rejected* several plausible-sounding concerns with reasons (the two-digit-year coercion path, the
6-digit serial), which is not the behaviour of a reviewer reading only the diff. I then reproduced
four of its findings independently from scratch. Treating the gate as trustworthy on that evidence,
not on the ledger.

**Process fix, applied:** the brief now tells the reviewer to write its report to
`REVIEWS/phase-N-raw.md` — the ledger as soon as it can be answered, each finding as it is confirmed,
not the whole report at the end — so an incrementally-written file survives a truncated relay. See
AGENTS.md, "The failure the ledger cannot detect".

## NEW-1 — BLOCKER — ACCEPTED (reproduced independently)

`src/journey/journey.controller.ts:165` (`sendApplication`). One double-click on Submit creates
**two cases with two references**.

Reproduction: walked a complete adult journey over HTTP, read the single `_csrf` token the page
rendered, then issued two *concurrent* POSTs carrying that one token — which is exactly what a
browser sends on a double-click. Both returned 302. Database: two rows,
`KBDP2026-00016` and `KBDP2026-00017`, same applicant.

Worth noting how nearly I missed this. My first attempt sent the two POSTs *sequentially* and the
second returned 403 — the CSRF token had rotated. That looks like protection and is not: it only
serialises the requests. The concurrent case is the real one and it goes straight through, because
nothing between the completeness guard and `prisma.deedPoll.create` is idempotent.

**Verdict:** accepted. **Class: a class, not an instance** — the same absence of an idempotency key
affects a POST refresh and the failure page's own "Try again" button, so both are covered.

**Fixed** in `894898c`. `claimSubmission()` latches per submission keyed on `req.sessionID`; the
loser of the race awaits the winner's promise and reports its reference. Notably my FIRST attempt
put the flag on `req.session` and was wrong — express-session deserialises a copy per request, so
the two racing requests could not see each other's flag, and the guard passed its own test on some
runs and not others. The deterministic E2E test fails 5/5 against that version. Re-running the
review's own live reproduction now yields one case where it yielded two.

## NEW-3 — BLOCKER — ACCEPTED (reproduced independently)

`src/journey/pages/minor-parents.pages.ts:41` (`parentsdetails_text_2`) and `:107`
(`additionalparentdetails_text_4`). Both are `required` with **no `maxLength`**; both land in
`VarChar(100)` columns.

Reproduction: the hint on that field says "state your legal responsibility", inviting a sentence.
A 152-character answer ("I am the child's maternal grandmother and hold a special guardianship
order…") POSTs to `/parentsdetails` with a **302** — accepted, no error — and `buildRecord()` passes
all 152 characters through to `parentRelationship`. It then fails at submission, on a page that
tells the applicant a retry will help. It will never help.

**Verdict:** accepted. **Class: a class.** 22 more text fields have no `maxLength` (enumerated from
the page registry).

**Fixed** in `75c85c8`, as the class. `FIELD_BOUNDS` declares a limit per field TYPE next to the
column that sets it, and `withDerivedFlags()` applies it across the registry, so a new page inherits
a bound rather than needing one remembered. `field-bounds.spec.ts` asserts every free-text field is
bounded and that each bound is at or under the narrowest column it can reach — the property being
that no answer the journey ACCEPTS can be rejected by Postgres. The 152-character answer now fails
on the page: "What is your relationship to the minor? must be 100 characters or fewer".

One correction to the finding: `parents` is unbounded `text`, not `VarChar(1000)`, so `joinName()`
was not the second-worst case it was described as. The bound applies regardless.

## NEW-6 — BLOCKER-ADJACENT — ACCEPTED (reproduced independently), and my comment was wrong

`src/submission/build-record.ts:132`. A minor who answers **"Yes, the minor is married"** is
recorded as **`Single`**.

My own comment there asserted this was unreachable: *"a 'Yes' answer routes to the adult journey
(spec edge E8) — so a minor record reaching here is always Single."* That is false. E8 changes the
**page route** (`/minorsmaritalstatus` → `/ajyourself`); it does not change
`journeytype_radios_1`, which stays `Minor`. So `isMinor` is still true, the minor branch still
forces `Single`, and `ageOfMinor` comes back null too.

Verified by constructing that answer set and calling `buildRecord()`: `type: Minor`,
`maritalStatus: Single`, `ageOfMinor: null`, names taken from the `minors*` pages.

**Verdict:** accepted. This is the finding that most justifies the gate: a comment explaining why
something was safe, believed instead of checked — the exact failure the brief tells the reviewer not
to commit, committed by me in the code.

**Fixed** in `cda95cc`. `isMinorApplication()` resolves the route once and the type, name source,
marital status, minor details and citizenship subject all read it, so those five answers cannot
disagree about which journey ran. A married minor is now recorded as the adult application they
actually completed.

## NEW-8 — SHOULD-FIX — ACCEPTED (mutation-tested independently)

`src/submission/answer-mapping.ts:25-31` and the two `build-record` specs.

I changed `Widowed: MaritalStatus.Widowed` to `MaritalStatus.DivorcedDissolved` and ran the full
suite: **259 passed, 259 total**. A widowed applicant would be recorded as divorced, silently, with
every test green.

Measured the real coverage rather than trusting the count: of 12 option values across the three enum
maps, **all 12 map correctly today** and **6 are exercised by no test** — `Single, never married…`,
`Widowed`, `Divorced/civil partnership dissolved`, `British dependent territories citizen`,
`Section 11 (1)`, `Section 6 (1)`.

The file's own header claims *"a change to an option's wording breaks a test in this file rather
than silently writing a null."* False for half the values.

**Verdict:** accepted. **Fixed** in `cda95cc`: `answer-mapping.spec.ts` is table-driven from the page
registry and asserts the maps are total, injective, and free of keys no page offers — so a wording
change fails by name in both directions. Injectivity is what catches the surviving mutation, which
was a WRONG entry rather than a missing one. Falsified with that exact mutation and with a dropped
entry.

## NEW-2, NEW-4, NEW-5 — UNRECOVERABLE; the surface was RE-REVIEWED instead

Lost to the truncated relay. Not recorded as rejected — I never saw the claims, and marking them
either way would be fabrication.

**Confirmed unrecoverable.** The reviewer's own turns are normally written to the session transcript
with `isSidechain: true`, so the raw text can be read even when the relay drops it. Not here: the
transcript holds **zero** sidechain records (`d8517730….jsonl`, 1750 lines, `isSidechain` count 0).
The sub-agent's output exists nowhere on disk. There is nothing to recover.

So on 2026-08-05 Steve directed a **re-review of the same risk surface** rather than a guess at three
missing numbers. Its brief said to treat the surface as unreviewed and to give deepest attention to
the areas the five known findings did not touch, on the reasoning that two of the five were blockers
so the unread three cannot be assumed minor. It returned **four new findings, all four
independently reproduced** — see `phase-3-rerun.md`. NEW-2/4/5 stay permanently `NOT TRIAGED` as
individual claims; the *surface* they came from has now been covered twice.

Whether any of the four re-run findings IS one of the lost three is unknowable and does not matter:
they are reproduced defects either way.

## NEW-7 — SHOULD-FIX — ACCEPTED (enumeration verified independently), with two corrections

The claim: six collected answers reach no column — both declaration checkboxes,
`ajyourself_radios_1`, `minorsmaritalstatus_radios_1`, `minorsdateofbirthandstatus_radios_1`,
`parentsdetails_radios_1`.

**Verified, and it is FIVE, not six.** Enumerated by PERTURBATION rather than by reading: build a
record, change one answer, see whether the record changes. Marker-matching was my first attempt and
it is wrong here — an enum-mapped answer cannot echo a marker, so it reports mapped fields as lost.
The two single-option checkboxes cannot be perturbed and were checked by hand.

| Field | Reaches a column? |
|---|---|
| `ajyourself_radios_1` | no |
| `parentsdetails_radios_1` | no |
| `minorsdateofbirthandstatus_radios_1` | no |
| `onbehalfofminordeclaration_checkboxes_1` | no (single-option; `iShall`/`iHaveSubscribed`/`andAlsoMyOld` stay `[]`) |
| `ajconsent_checkboxes_1` | no (single-option; only `dateOfDeclaration` records that it happened) |
| `minorsmaritalstatus_radios_1` | **yes, now** — the NEW-6 fix made it route-determining |

**Correction to the finding's reasoning, and it sharpens the harm.** The reviewer said a populated
`representativeName` could be either the legal-rep or the on-behalf branch. It could not: only the
legal-rep branch writes that column. Measured across the three capacities —

| `/ajyourself` answer | `representativeName` | `representativeEmail` |
|---|---|---|
| changing my own name | `null` | `null` |
| legal representative | `Sam Solicitor` | `sam@firm.example` |
| on behalf of someone unable to complete | `null` | `null` |

So the on-behalf applicant is indistinguishable from an applicant changing their OWN name — a case
where someone else signed the declaration and uploaded a consent letter looks like a self-service
application. That is worse than the ambiguity described, and it is the part worth fixing.

**Verdict:** accepted. Not fixed in this pass — see the note below on why the fix is a decision
rather than an edit.

### Why NEW-7 is not fixed here

Two honest designs, and they differ in who owns the change:

1. **A note**, the mechanism already used for upload metadata (D9.3). Available today, no migration,
   and honest — but a capacity that determines who may sign a deed sitting in free text is weak.
2. **A nullable column** (`applicantCapacity`, or a provenance-style vocabulary), following exactly
   the D2 precedent that added `parentRelationship` and the parent address fields. The right answer,
   and NOT this service's to make: D1 gives `power_app_nest` sole ownership of migrations.

Raised for Steve rather than chosen unilaterally. The declaration arrays (`iShall`,
`iHaveSubscribed`, `andAlsoMyOld`) are a separate question again — they encode Dynamics integer
vocabularies whose mapping from this journey's single-option checkboxes is not obvious, and guessing
one would put invented data in a legal record.

## What the reviewer confirmed sound

Recorded so this file is not one-sided. Transaction rollback consumes no serial (`lastSerial`
unchanged after a forced failure) · `buildRecord` purity · the UTC-midday claim, on a live
submission · reference format byte-identical to `power_app_nest` · increment atomicity ·
**no PII** on any surface checked (log, redirects, 500 page, confirmation, cookie) · note truncation
bounded and honest · and D10.8/D10.9 genuinely closed.

One coverage observation worth keeping: `submission.int-spec.ts` asserts ~15 of ~40 columns, on one
adult case only. `parentRelationship` — the column NEW-3 overflows — is asserted in a unit spec and
**written to a real database by no test**. That is the shape of the gap NEW-3 came through.
