# Decisions — deed_poll_public_web

Taken with Steve on 2026-08-04, **before** any code was written. Binding on the plan, the
implementation and the conformance harness. Where a downstream artefact conflicts with
anything here, this file wins.

---

## D1 — Shared-database integration is accepted for prototyping only

### ⚠️ TECHNICAL DEBT — MUST BE ADDRESSED BEFORE DEVELOPMENT BEGINS

**What was decided:** `deed_poll_public_web` writes **directly** into the same Postgres
database (`deedpoll`) that `power_app_nest` owns, using its own Prisma client and its own
connection pool. `power_app_nest` remains the **sole owner of migrations**; the public app
runs `prisma generate` only and never `prisma migrate`.

**What this is, named plainly:** shared-database integration between two applications. It
is a recognised anti-pattern. The database schema becomes an implicit public API with no
contract, no versioning and no single owner. Two apps bind to the same physical tables, so
a column rename in one breaks the other at runtime rather than at compile time.

**Why it is acceptable *now*:**

- **One bounded context.** A deed poll case is a single record with a single lifecycle. The
  public app captures it; the caseworker app processes it. Two views of one domain, not two
  domains.
- **Not independently deployed.** One repo, one team, one release cadence. The anti-pattern
  bites hardest when separate teams ship on separate schedules. CI currently deploys only
  the root Express prototype; `power_app_nest` is not deployed at all.
- **The schema is still moving.** `power_app_nest`'s own source comments reference
  "Phase 9" and "Phase 10". Putting a versioned API contract in front of an unstable schema
  would mean maintaining a contract nobody has stabilised.
- **Prototyping phase.** The goal is a working service to explore the journey, not a
  production architecture.

**Explicitly rejected for now, and why:**

| Option | Why not yet |
|---|---|
| Public app calls `power_app_nest` over HTTP | `api/deed-polls` has `@Post()` with **no `@Roles`** guard, and `RolesGuard` leaves un-annotated routes **open**. Service-to-service auth would have to be built first, plus a contract and handling for the caseworker app being unavailable mid-submission. |
| Extract shared logic into a workspace package | Removes code duplication but makes coupling *tighter*, not looser — the apps would then share a schema **and** a library. Does not address the actual problem. |
| Database-per-app with a handover | Correct long-term shape, but the applicant record would exist in two designs needing reconciliation. Too much ceremony for a prototype. |

### What must change when development begins

This decision **does not survive the prototyping phase.** A scalable architecture is
required before this goes near production. At minimum:

1. **Establish a single owner of the deed-poll domain.** One service owns the schema and
   the business rules — reference-number allocation, state transitions, type-conditional
   validation. Today ~726 lines of that logic live in `power_app_nest`
   (`deed-poll.service.ts`, `deed-poll-validation.service.ts`,
   `reference-number.service.ts`, `case-state.service.ts`) and the public app would either
   duplicate or bypass it.
2. **Replace direct writes with an explicit contract** — a versioned API, or an event/outbox
   boundary. The public app should hold no DB credentials and no Prisma client.
3. **Build the service-to-service auth that does not exist today**, and fix the fact that
   `RolesGuard` treats un-annotated routes as public.
4. **Decide the submission durability story.** Right now a failed write loses an
   applicant's ~15 pages of input. Production needs an outbox, a queue, or a resumable
   draft.
5. **Size the connection pools deliberately.** Two apps means two pools against one
   Postgres; nothing sets limits today.
6. **Reconsider the Dynamics-shaped schema.** It is a faithful port of
   `deedpoll_deedpoll`, including integer enum codes and migration-provenance columns. A
   public-facing service does not need that shape, and it is already missing fields the
   redesign requires (see D2).

### Interim mitigation while the coupling stands

- **CI schema-drift gate.** A `prisma migrate diff --exit-code` check must fail the build
  if either app's generated client diverges from the live database. Without this, a
  migration in `power_app_nest` that is not followed by `prisma generate` in the public app
  fails at *runtime*, and the conformance harness will not catch it.
- **`power_app_nest` owns migrations, exclusively.** Two apps running `prisma migrate`
  against one database will corrupt each other's migration history. The public app's
  `package.json` must not contain a `prisma:migrate` script.
- Reference-number **format** must match `power_app_nest`'s `KBDP{year}-{serial}` exactly.
  Two independent implementations of the atomic increment are safe (the counter row is
  locked); two different *formats* are not.

---

## D2 — Missing schema fields are added by `power_app_nest`, nullable-only

The shared schema is a faithful port of the Dynamics entity and **cannot store what the
redesign acceptance criteria require**:

| Required by | Field | Present? |
|---|---|---|
| NAT-7 / MIN-7 | place of birth | **absent** |
| NAT-5 | `nationalitySectionProvenance` | **absent** |
| MIN-6 | `nationalitySubject` | **absent** |
| MoJ minor journey | parent relationship, parent address, second parent | only `parents String?` |

**Decision:** add them as a single **nullable-only** migration owned by `power_app_nest`.
Nullable additions are backward-compatible, so the caseworker app is unaffected and needs
no code change. The public app then runs `prisma generate` to pick them up.

Without this, `IMPROVEMENTS` in the conformance harness has a hard ceiling and the
redesign work cannot be completed.

---

## D3 — Deliberate deviations from the captured service

Recorded before Phase 1 because they set precedent for the remaining 24 pages. Each is a
departure from `journey-map.md`, made knowingly.

| # | Capture does | We do | Why |
|---|---|---|---|
| a | `/journeytype` back-links to the GOV.UK guidance page | **No back link** on the first page | A back link that leaves the service is not a back link. GOV.UK guidance is to omit it on the first page of a journey. |
| b | Minor radio carries `checked="checked"` | **No preselection** | A session artefact of the capture, not a design choice. Preselecting an answer to a routing question biases the applicant and is a known accessibility problem. |
| c | Continue button carries `formnovalidate` | Form carries `novalidate`, server validates | Same net effect — the server is the only gate — but expressed once on the form rather than per button. |
| d | No analytics restrictions | **No third-party analytics**, CSP forbids it | The capture loads Google Tag Manager and GA4. Adding them would require relaxing `script-src`. Out of scope for a prototype; revisit with a DPIA. |
| e | Session timeout modal with a countdown | 24-minute rolling session, **no modal yet** | The timeout duration matches (`data-minutes-idle-timeout="24"`). The warning modal is a Phase 6 item. |
| f | Legend uses `govuk-heading-xl` | `govuk-fieldset__legend--l` | The capture nests an `<h1 class="govuk-heading-xl">` inside the legend. We use the macro's `isPageHeading` with `--l`, which produces one h1 with Design-System-standard sizing. `xl` is reserved for service start pages. |
| g | An empty `govuk-caption-l` section-heading `<p>` on every page | **Omitted** | The capture renders it unconditionally, empty, because the MoJ Forms editor always emits the slot. An empty paragraph is noise for a screen reader. It will be added back per-page only where a real section caption exists. |
| h | Session timeout returns nothing (submission silently succeeded) | GOV.UK "problem with your session" page, HTTP 403 | Before CSRF was enforced, an expired-session POST just worked. Enforcing it correctly means the request must now fail — so the failure needs a real page, not the framework's raw JSON. See D4.5. |

## D4 — Security defects found by adversarial review of Phase 0

All four were real, verified over HTTP, and fixed before Phase 1. Recorded because each is a
trap the remaining 24 pages could fall into.

1. **CSRF was a decoy.** `form-page.njk` rendered a `_csrf` hidden input while nothing
   validated it — a POST with no token returned 302. Worse than no protection, because it
   looked protected. Now enforced with `csrf-csrf` double-submit bound to the session id.
   Three ordering traps had to be solved, each of which silently broke it:
   - **Body parsing must precede the CSRF middleware.** Nest registers its parser during
     `create()`, but `app.use()` middleware still runs ahead of it, so `req.body` was
     undefined and the token was never read.
   - **Validation must precede token generation.** `generateCsrfToken()` rewrites the cookie,
     so generating first meant validating against a cookie that had just changed.
   - **`saveUninitialized` must be `true`.** The token binds to the session id; without a
     session on the first GET, the POST arrived with a different id.
2. **Error-summary links pointed at ids that did not exist.** `anchorFor()` guessed
   `#{name}-item-1` for radios, but the GOV.UK macro gives the first item the bare
   `idPrefix` (`radios/template.njk` line 21). A silent WCAG 2.4.3 / 3.3.1 failure: the link
   renders, returns 200, and does nothing. Guarded now by `error-anchors.spec.ts`, which
   asserts every summary `href` resolves to a real `id` on **every** page in the registry.
3. **Duplicated field values misrouted the journey.** Posting
   `answers[journeytype_radios_1]=Minor&answers[journeytype_radios_1]=Adult` produced an
   array, which `next()` compared against a string — sending a **minor into the adult
   journey**. Now rejected in `page-validator.ts`: a single-value field receiving multiple
   values is an error, not something to guess at.
4. **The token render path relied on `res.locals` alone.** The controller passes an explicit
   render model, which takes precedence in the Nunjucks/Express integration, so the token
   rendered empty. It is now passed explicitly and the generation call is deliberately not
   wrapped in `try/catch` — a misconfiguration must surface as a 500, never as a form that
   silently cannot be submitted.


## D5 — Defects introduced by the Phase 0 CSRF fix, and their remedies

Re-review of the Phase 0 fixes found two **new** majors, both created by the CSRF work
itself. Recorded because both are the kind of thing a security fix commonly causes.

**D5.1 — Anonymous requests could exhaust memory.**
Session middleware was mounted before the static-asset handler, so *every* request for a
CSS, JS or font file created a session record. `express-session`'s default `MemoryStore`
has no reaper: expired records persist until someone requests that exact id, which a
drive-by client never does. Measured at ~28KB retained per anonymous request; 5000 requests
to a favicon moved RSS by ~138MB, none reclaimable. `MemoryStore.length()` reports 0 while
leaking, so the store *looks* empty.

*Fix:* `setupStaticAssets()` split out of `setupNunjucks()` and mounted **before** the
session. Asset requests now set no cookie — asserted in `csrf-e2e.spec.ts`.
Also added `app.set('trust proxy', 1)` so the throttler keys on the client IP rather than
the load balancer's.

> ⚠️ **Prerequisite for any deployment:** `MemoryStore` is not production-viable regardless.
> A real store is required — `connect-pg-simple` is the obvious choice given a Postgres
> database already exists — before this app is exposed. `saveUninitialized: true` is
> necessary for CSRF (D4.1) and means one record per visitor.

**D5.2 — The session-timeout path returned raw JSON.**
Enforcing CSRF turned a silently-succeeding expired-session POST into a hard failure, which
surfaced as `{"statusCode":403,"message":"invalid csrf token"}` — no `<html>`, `lang`,
`<title>` or `<h1>`. On a **designed** path (D3e), that is a WCAG 2.2 AA failure against
3.3.1, 2.4.2 and 3.1.1, and it leaks the framework's error shape.

*Fix:* `csrf-error.handler.ts` renders `session-expired.njk`. It is **Express error
middleware, not a Nest exception filter** — `doubleCsrfProtection` throws before Nest's
routing layer and raises an `http-errors` `ForbiddenError`, not a Nest
`ForbiddenException`, so `@Catch(ForbiddenException)` never fires. The first attempt at this
fix used a Nest filter and did nothing at all.

**Known weakness in the test gates, recorded so it is not mistaken for coverage:** the unit
specs mount session and pipes but not CSRF, so their bare POSTs still reach the validator.
That is deliberate for speed, and `csrf-e2e.spec.ts` covers the real stack. But the harness
gate `I-req-*` accepts any 4xx as a valid rejection, so it would stay green even if every
page 403'd for the wrong reason. `I-req` is a weaker signal than it appears.

---

## D6 — Phase 1 findings

PARITY 138/138. Four defects found in my own scaffold while building the 24 pages; each would
have affected every page of its kind, so they are recorded rather than quietly fixed.

**D6.1 — `templateFor()` honoured `template` only for `content` pages.**
`check-answers` and the three upload pages declare a template AND have fields, so they fell
through to the generic `form-page` renderer and produced an empty `main_content` with no `h1`.
It presented as a template-inheritance bug; it was one condition. Now `template` is honoured
unconditionally — pages needing body copy above a field extend `form-page` and fill its
`intro` block, so there is no conflict.

**D6.2 — `govukDateInput`'s `namePrefix` breaks nested parsing.**
`namePrefix: "answers[field]"` appends `-day` OUTSIDE the brackets, giving
`answers[field]-day`, which Express parses as one literal key rather than a part of
`answers[field]`. **The date never reached the server.** Each item is now named explicitly as
`answers[field][day]` so `qs` nests it like every other composite, with explicit `id`s
matching `anchorFor()`.

**D6.3 — composites had to stop being flattened.**
`readPostedAnswers` originally flattened `{day,month,year}` to `['1','2','2010']`, losing which
value belonged to which part. That made per-part validation impossible and stopped an error
re-render restoring each input. Composites are now stored as keyed objects, and
`validatePage()` checks address and date **per part** — so an address missing only its postcode
is correctly rejected, where before the object's mere presence counted as answered.

**D6.4 — `setupNunjucks()` preferred `dist/views` under test.**
Tests rendered whatever was last built, so a template edit appeared to do nothing and a suite
could pass or fail on a stale copy. Under ts-jest it now always uses `src/views`.

> ⚠️ **Related operational trap, not yet automated.** `nest build` runs with
> `deleteOutDir: true`, so building while the app still holds `dist/` can leave a **stale
> template** being served. This cost several false diagnoses during Phase 1: the harness
> reported routing and composition failures that were really an old `form-page.njk`. Always
> stop the app, then build, then start. If this recurs, make it impossible rather than
> remembered — a prestart check comparing `src/views` and `dist/views` mtimes would do it.

### Deliberately reproduced defects, and one fixed early

Phase 1's job is PARITY, so the spec's defects are reproduced except where reproducing then
undoing them would mean writing code specifically to delete:

| Spec defect | Phase 1 |
|---|---|
| D1 phone typed `number` | **Fixed early** — `type="tel"`, `autocomplete="tel"`, no numeric rule. Reproducing it meant writing a validation rule purely to remove it in Phase 4. |
| D4 double space in labels | **Fixed** — single-spaced. A whitespace defect has no parity value. |
| D9/D10 ambiguous check-answers rows | **Fixed** — `LABEL_OVERRIDES` in `check-answers.ts` disambiguates the two declarations and the two emails. |
| D2 title/h1 disagree | Fixed by construction: one `title` field serves both. |
| D3 Act-section order, D5 no "none of these", D6 minor path says "Applicant", D8 unasked consent | **Reproduced.** These carry real journey behaviour and are the subject of the Phase 4/5 redesign. |
| Optional text behind "None of the above apply" | **Reproduced.** This is integrity test I-1, which correctly fails: a record can still submit with no citizenship section. Phase 4. |

---

## D7 — Defects found by adversarial review of Phase 1

Four found; all fixed. The reviewer also judged my harness change legitimate — see the note at
the end, which matters more than the defects.

**D7.1 — BLOCKER: four pages rendered two `<h1>` elements.** WCAG 1.3.1 / 2.4.6.
`/consentlettertolodgeonbehalfofanadult`, `/minorsconsentletter`, `/onbehalfofminordeclaration`
and `/ajuploadsupporting` each wrote an `h1` in their `intro` block *and* set
`legendIsPageHeading` (or, for the declaration, took `form-page`'s multi-question `h1`).

I named this as "the obvious risk" when introducing the `intro` block, then shipped it. Neither
gate could see it: the harness reads `$('h1').first()`, and the anchor guard only checks link
targets. Now guarded by a `has exactly one h1` assertion over **all 25 pages** — verified to
fail when the bug is reintroduced.

**D7.2 — check-answers showed abandoned-branch answers.**
Rows were filtered on "does an answer exist", but answers persist when a routing answer changes.
Answering Adult → "changing my own name", then switching to Minor, left *"Are you applying to
change your own name?"* on the summary — a question the minor journey never asks, which
submission would then carry.

`answeredPages()` now walks `next()` from the start to reconstruct the route the answers imply,
so the summary always matches the journey actually taken. Answers are deliberately **not**
deleted when a branch is abandoned: an applicant who switches back should find them intact,
which is the GOV.UK change-answer expectation. Guarded by `check-answers.spec.ts`.

**D7.3 / D7.4 — composites skipped every content rule.** One root cause.
The composite branch in `page-validator.ts` `continue`d straight after its presence check, so
length, numeric and range rules never ran. Consequences:
- **address lines were unbounded all the way into Postgres** — no `maxLength` at all;
- **a date of 99/99/99999 was accepted**, as was 31 February.

Fixed together, since the next composite type would have inherited the same hole.
`ADDRESS_PARTS` now carries per-part `maxLength` mirroring the shared schema's `VarChar(100)`,
and `validateDateParts()` rejects non-numeric parts, out-of-range values, impossible calendar
dates (via a Date round-trip, since the constructor silently rolls 31 February over to 3 March)
and future dates of birth.

**Still deliberately reproduced:** the age/DOB non-cross-check. The captured service asks for
both an age in years and a date of birth and never reconciles them. That is a genuine spec gap,
not a validation bug, and the reviewer agreed it may stand.

### On changing the harness

I modified `routing.test.js` to fill a page's other required fields before posting a branching
answer, and flagged it for scrutiny because weakening a test to make it pass is exactly the
failure mode to guard against. The reviewer judged it independently and confirmed it: the four
affected edges are precisely the ones on multi-question pages, and the old assertion would only
have passed if validation were **broken**. It verified the test still catches a real routing
break by deliberately mis-pointing an edge and seeing that edge alone fail.

Worth recording as a pattern: when a harness change makes a failing test pass, prove the test
still fails for the right reason before accepting it.

### Re-review outcome: PASS to Phase 2

All four D7 fixes verified by attack. Notably the reviewer confirmed the **E8 route-walk** — the
case I flagged as least certain — is correct: a married minor who is redirected into the adult
journey sees their minor answers *and* their adult answers, because they genuinely answered both
en route. The `seen` set terminates the loop without duplicate rows.

It also found two things worth recording beyond the defects themselves.

**My justification for the address limits was false.** I wrote that `maxLength: 100` mirrored the
shared schema's `VarChar(100)`. It does not: the address columns are unbounded `text`, and it is
the **name** columns that are `VarChar(1000)` — while the form's name fields carry no
`maxLength` at all, so the mismatch runs both ways. The limits are defensible on their own
merits and stand; the comment was corrected, because a Phase 3 author would have trusted it.
Being wrong in a comment is worse than being silent.

**An incomplete application still offered a Submit button.** Changing an earlier answer can
*insert* a page: flipping "aged 16 or 17" from No to Yes adds `/minorsconsentletter`, which has
no answer. The route-walk correctly truncated the summary from 15 rows to 14, but the button was
unconditional. Latent today — `POST /check-answers` re-renders — which is precisely why it was
fixed now rather than after Phase 3 wires up a real write. `journeyStatus()` reuses the existing
walk and the template offers a link to the first unanswered page instead.

Also done from the reviewer's non-blocking list: `mustBePast` is now a per-field flag rather than
an unconditional rule guarded by a comment (a forward-looking date on some later page would
otherwise be silently rejected), and the duplicated address test now actually omits the optional
parts instead of re-asserting the complete-address case.

**One observation from the reviewer worth carrying into every later phase:** every defect found
across three reviews was invisible to a green suite, and always for the same reason — the
assertion looked at the *first* match, or at *presence* rather than *count*, or at one page
rather than all 25. New assertions belong in the loop that already iterates every page.

---

## D8 — Phase 2: integrity

INTEGRITY 27/27, then **29/29** after strengthening the harness. Jest 188/188.

### Upload handling was entirely absent

Four upload fields existed and a POST carrying files did nothing at all. Worse, it returned
**403**: `doubleCsrfProtection` reads the token from `req.body`, and only `urlencoded`/`json`
parsers were mounted — so a multipart body had no parsed `_csrf` and every upload was rejected as
a forgery. Adding `multer` before the CSRF middleware fixed both.

`upload-rules.ts` enforces the spec's constraints **on the server**: 7 340 032 bytes, 10 files,
and the 13-entry MIME allowlist. The `accept` attribute is a client hint a crafted request
ignores, so a check relying on it enforces nothing.

Design decisions worth recording:

- **Partial acceptance.** A batch with one oversized file keeps the others and names the failure
  ("huge-scan.pdf must be smaller than 7MB"). "One of your files is too large" is unactionable
  when ten were selected.
- **Metadata only, never bytes, in the session.** An abandoned or rejected application leaves no
  file behind. Phase 3 decides storage.
- **Uploads accumulate; every other answer replaces.** So `validatePage()` takes a `heldUploads`
  count: a required upload is satisfied by files sent on an *earlier* request. Without it,
  pressing Continue reported "Select a file to upload" for files the service was already holding.
- **Removal is POST, never GET.** A GET link would let a browser prefetch or a crawler delete an
  applicant's evidence — the same reasoning recorded for the Express prototype's
  `remove-document` (root CLAUDE.md, D3).

### I-1 fixed: no record can submit without a citizenship section

The captured service pairs "None of the above apply" with an **optional** free-text box, so an
applicant could select it, type nothing, and submit a record with no section at all. Added
`requiredWhen` to `FieldDefinition`: the text field is optional unless the escape hatch is
chosen.

**Fidelity to the spec stops at data integrity.** Reproducing a hole that lets an unusable record
reach the database is not parity, it is a bug — so this one defect is fixed in Phase 2 rather
than waiting for Phase 4.

### An oversized upload returned HTTP 500

multer enforces `limits` itself and throws before the route handler, so `checkUploads()` never
saw the file and could not produce a message. A user selecting an 8MB scan got a raw 500 — the
same class of failure as the Phase 0 CSRF 403.

The fix is a Nest **filter**, and the reason is worth recording because it is the exact mirror of
the CSRF case:

| Error source | Where it surfaces | Correct handler |
|---|---|---|
| `doubleCsrfProtection` | throws BEFORE Nest routing | Express error middleware |
| `multer.any()` | surfaces INSIDE a Nest route | Nest exception filter |

The tell was the log prefix: `[Nest] ERROR [ExceptionsHandler] MulterError`. `[ExceptionsHandler]`
means Nest owns the error, so Express middleware mounted afterwards is never reached. My first
attempt used Express middleware and did nothing — the same dead end as Phase 0's first CSRF fix,
in the opposite direction.

multer's `limits` are deliberately kept rather than removed to let `checkUploads()` handle
everything: the limit is a **defence** as well as a validation. Without it an arbitrarily large
body is buffered into memory before anything checks it.

### The harness now proves enforcement, not just intent

I-2/I-3 only asserted the page *stated* its limits. The original I-3 carried a comment saying
server-side rejection "cannot be proven without uploading one" and listed it as unmeasurable.
That was too pessimistic: added `Session.postFile()` (hand-rolled multipart, so the harness keeps
its no-dependencies property) and two tests that actually upload — **I-6** a disallowed MIME
type, **I-7** an oversized file. I-7 also asserts the response is not 5xx, since a size rejection
must be an ordinary form error.

**Verified I-6 is a real guard**, not a passing decoration: disabling the MIME check leaves 28
tests passing and fails I-6 alone.

### The stale-build trap is now structurally prevented

`nest build` uses `deleteOutDir`, so building while the app holds `dist/` can leave a stale build
being served. This produced **four separate false diagnoses** across Phases 1 and 2 — the harness
reporting routing, composition and validation failures that were really an old template or an
un-recompiled page definition. Each cost real time to trace back to the build rather than the code.

`scripts/check-build-fresh.js` fails if `dist/` is older than `src/`, wired into `start:prod`.
Recorded in D6 as "if this recurs, make it impossible rather than remembered" — it recurred twice
more, so now it is impossible.

## D9 — Defects found by adversarial review of Phase 2

**D9.1 — BLOCKER: `remove-file` deleted the applicant's first file when `index` was empty.**

```js
const index = Number(body['index']);
if (field && Number.isInteger(index)) { removeUpload(...) }   // WRONG
```

`Number('')` is `0` and `Number.isInteger(0)` is `true`, so one blank form field silently
destroyed evidence — no message, no confirmation. `'1e0'` and `'0.0'` coerced the same way.
`Number.isInteger` *reads* like a guard but is not one for strings: the coercion happens first.

Now validated as a digit string **before** any coercion, then bounds-checked against the array.
Guarded by `remove-file.spec.ts` — 16 tests, 8 malformed indexes, verified to fail (6 tests) when
the original expression is restored.

The reviewer also noted the handler **ignored** `body['field']` and resolved the field from the
page. That is deliberate and now documented: trusting a posted field name would let one page
delete from another's uploads. Safe today because every upload page has exactly one such field;
a two-upload page would need the body value *and* a check that it belongs to the page.

**D9.2 — 11 files in one request lost all 11.**
`checkUploads()` implements partial acceptance, but multer's `limits.files: 10` aborted the whole
request before it ran — so selecting 11 scans discarded every one. The limit is now `MAX_FILES * 2`:
still a DoS bound, but `checkUploads()` gets to keep the first 10 and name the rest.

**D9.3 — content-type spoofing was accepted.**
An `.exe` declared `application/pdf` was accepted and listed as evidence. Added magic-byte
checking for the nine binary types we accept. Text formats (CSV, plain text, RTF) have no reliable
signature and are checked by declared type only — they cannot carry an executable payload the way
a mislabelled binary can. The check can only reject a *positively contradicted* file, never a
merely unrecognised one.

> ⚠️ **`virus_scan: true` is in the spec and remains UNIMPLEMENTED.** Magic bytes are the cheap
> 80%; scanning is the rest. Not a Phase 2 blocker because no bytes persist — the reviewer's point
> stands that it becomes one the moment Phase 3 introduces storage, since an unscanned file with a
> lying content type would then sit in storage headed for a caseworker's desktop. **Explicit
> Phase 3 item, not an unticked spec line.**

**D9.4 — the freshness guard has two blind spots, now documented.**
It compares mtimes, so an edit preserving mtime slips through (verified with `utime`). And it
cannot see an **orphaned process**: if `pkill` fails, the new server dies with `EADDRINUSE` while
the old build keeps serving — the same stale-build failure wearing a different hat, which produced
a false result in the reviewer's own testing. Added `scripts/check-port-free.js`, and both are
wired into `start:prod`.

### On fixing I-1 in Phase 2: the reviewer agreed with the reasoning, not the process

Its objection was not the fix but that I changed three things about the scoreboard in one pass —
fixed a Phase 4 item, and added I-6/I-7 — so "29/29" now means something different from last
phase's "26/27" and nothing in the number says so. That is a fair criticism. The fix is correct
and stays; the lesson is to record a scope change when moving work between phases, so a later
phase does not "implement" something already done.

**Phase 4 no longer needs to fix I-1.** It is done, and `requiredWhen` is used exactly once, on
one field — verified not to be doing more than I-1 needs.

---

## D10 — Phase 3: submission

**D10.1 — the write is one transaction, and `buildRecord()` cannot see it.**
Reference allocation and the case insert share a `$transaction`, so a failure cannot consume a
serial with no case attached — a hole in the sequence reads as a lost application. `buildRecord()`
is pure and deliberately sets **no** `referencenumber`, `displayReference` or `state`: leaving them
out means the mapping code physically cannot write a reference outside the transaction that
allocated it.

**D10.2 — the reference FORMAT is a contract; the increment is not.**
`KBDP{year}-{serial}` is asserted from literals in
`reference-number.service.spec.ts`, not derived from the service, so a change to the format fails a
test rather than quietly producing a second reference scheme in a database the caseworker app also
reads. Two *implementations* of the atomic increment are safe (the counter row is locked; proved
under 50 concurrent transactions in `power_app_nest`'s own integration test); two formats are not.
Only the create path was ported — no `parse()`, no `reprefixForUpdate()`.

**D10.3 — a date of birth is stored at UTC midday, not midnight.**
A date-only value at 00:00 UTC renders as the **previous day** anywhere behind UTC. This is a date
of birth on a legal document, so the off-by-one is not cosmetic. Midday is correct in every
timezone the service is used from.

**D10.4 — uploads are recorded as a note, not as `DeedPollSupportingDocument` rows.**
Those rows require a `documentTypeId`, and the journey never asks which *type* a file is. Inventing
one would put a guess in the caseworker's evidence list; a note is honest about what is known. The
note is bounded to the column's 2000 characters and names how many files were omitted rather than
silently dropping them. Still **metadata only, never bytes** — so D9.3's unimplemented
`virus_scan` does not become a live exposure, and Phase 3 does not introduce the storage that would
have made it a blocker.

**D10.5 — a failed submission keeps the applicant's answers.**
The error page invites a retry without retyping 15 pages. Stated plainly as a limit, not a feature:
a session expiry or a closed browser still loses everything, which is item 4 on D1's list of what
must change before development begins (an outbox, a queue, or a resumable draft).

**D10.6 — the confirmation reads the reference from the session, never a query parameter.**
A reference in a URL is guessable, so a query parameter would let anyone render a confirmation page
for someone else's application. Landing on `/application-sent` with no session reference redirects
to the start instead of rendering an empty panel.

**D10.7 — the CI drift gate compares two FILES, not a schema against a database.**
The build plan named `prisma migrate diff --exit-code`. That answers a different question — whether
the *owner's* schema matches the database, which is `power_app_nest`'s business and needs a
reachable database. The drift D1 is actually about is between two files, so
`scripts/check-schema-drift.js` compares them textually (banner excluded) and needs no database or
`npm ci`. It runs as its own workflow, `.github/workflows/schema-drift.yml`, rather than a step in
`deploy.yml`: that workflow deploys the Express prototype, and a public-web schema concern must not
block a prototype deploy. Falsified in both directions — a copy that leads and a changed column
attribute — and it names the differing lines rather than saying "the files differ".

### Three defects found while proving Phase 3, none of which any unit test caught

**D10.8 — every application was unsubmittable.**
`walkRoute()` decided a page was answered by testing `state.answers[field.name]`, but uploaded
files live in `state.uploads` (they accumulate across requests where every other answer replaces
its predecessor). So `/ajuploadsupporting` was **permanently unanswered**, and
`journeyStatus().complete` was permanently false. This was invisible for two phases because
`complete` only chose between two blocks of copy. The moment Phase 3 gated the write on it — in
both the template and the POST handler — an applicant who had filled in everything was told "you
still have questions to answer" and had **no way to submit at all**. Found by walking the live
journey end to end over HTTP; the fix is `journeyStatus`-level, with tests in both directions.

**D10.9 — check-answers said "Not provided" while holding the applicant's evidence.**
The same `answers`-only assumption in `buildAnswerGroups()`. On the one page whose entire purpose
is confirming what you are about to send, it reported the evidence missing and invited a second
upload. Upload rows now list the attached filenames. An **empty** upload page is off the summary
entirely rather than showing a "Not provided" row: `walkRoute()` stops there and the inset points
the applicant at it, so "outstanding" has one mechanism, not two.

**D10.10 — the unit suite silently required a live Postgres, and `dist/` moved.**
Two consequences of Phase 3's wiring, both of which would have failed on CI while passing locally:

1. Importing `SubmissionModule` into `JourneyModule` made Nest instantiate `PrismaService`
   eagerly, so `$connect()` ran in four full-app specs that only ever issue a GET. They appeared
   to pass because a container happened to be running. `prismaStub()` overrides **PrismaService**
   (overriding `SubmissionService` would leave Prisma in the graph and still connect); its
   `$transaction` throws rather than faking a result, so a spec that reaches a real submission says
   so loudly. Verified by running the whole suite against an unreachable `DATABASE_URL`.
2. Adding `test/submission.int-spec.ts` gave the TypeScript program two root directories, so `tsc`
   inferred a common root of `.` and emitted to `dist/src/`. `node dist/main.js` then failed with
   `MODULE_NOT_FOUND` and the conformance harness reported the service as simply **down**. Fixed
   with `tsconfig.build.json` excluding tests — which also keeps specs and their sourcemaps out of
   what gets deployed.

**D10.11 — post-submission is NOT MEASURED by the harness, so it is proved separately.**
The spec captures no confirmation page, so there is no PARITY or INTEGRITY test for any of this and
the four suite scores are **unchanged** by Phase 3 (13/13 · 138/138 · 29/29 · 5/29). Two things
stand in for the missing outer-loop coverage: `test/submission.int-spec.ts` against the real
database (`npm run test:int`), and a live HTTP walk of the full adult journey confirming the submit
button renders, the POST redirects, and `/application-sent` shows a well-formed reference. Both
were falsified — dropping `state: INITIAL_STATE` failed the integration assertion on the right
line. The confirmation and error pages were **designed fresh** rather than ported, because nothing
was captured to port.
