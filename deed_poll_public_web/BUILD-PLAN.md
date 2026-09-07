# Build deed_poll_public_web — NestJS + Nunjucks, TDD via the conformance harness

## Context

`.business_context/MoJ_forms/` holds a reverse-engineered spec of the live MoJ Forms deed-poll
service (25 pages, 43 fields, 4 journeys, 12 named defects) plus two redesign documents with 17
acceptance criteria. `test/conformance/` scores any target over HTTP against that spec, separating
**PARITY** (did we rebuild it?) from **IMPROVEMENTS** (did we fix what we said we'd fix?).

This plan builds the service the harness was written to measure: a public applicant journey in
`deed_poll_public_web/`, NestJS + Nunjucks + GOV.UK Frontend, writing into the Postgres database
`power_app_nest` owns.

The harness is the **outer** TDD loop. Its tests are the acceptance criteria and they already exist
and already fail — so the work is literally turning red to green in a known order.

### Decisions already taken (see `deed_poll_public_web/DECISIONS.md`)

| # | Decision |
|---|---|
| D1 | Direct Prisma writes into the shared DB. **Accepted for prototyping only** — recorded as technical debt requiring re-architecture before development begins. `power_app_nest` keeps sole ownership of migrations. |
| D2 | Missing fields (place of birth, `nationalitySubject`, provenance, parent details) added by `power_app_nest` as one **nullable-only** migration. |
| — | Two TDD loops: Jest inside the app (seconds), conformance harness as the acceptance gate. |
| — | WCAG **2.2** AA, not the 2.1 AA in the HMCTS standard — the harness already tests 2.2 and the brief asked for the highest standard. |

## Target scores

| Suite | Now | Target |
|---|---|---|
| SPEC GUARD | 13/13 | 13/13 (unchanged) |
| PARITY | 0/138 | **138/138** |
| INTEGRITY | 0/27 | **27/27** (24 currently unmeasurable against static fixtures; a real app makes them measurable) |
| IMPROVEMENTS | 0/29 | **29/29**, minus any AC blocked on legal review |
| A11Y | — | 26/26 at WCAG 2.2 AA |

## Phase 0 — Scaffold and prove the loop (no journey pages yet)

Goal: one page, one passing harness test, both loops working. Do not proceed until
`P-1` is green.

1. **`package.json`** — NestJS 11 to match `power_app_nest`; `nunjucks`, `govuk-frontend`,
   `@prisma/client`, `class-validator`, `class-transformer`, `express-session`, `helmet`,
   `csrf-csrf`, `@nestjs/config`, `@nestjs/throttler`. Dev: `jest`, `ts-jest`, `supertest`.
   **No `prisma:migrate` script** — D1 forbids it.
2. **`prisma/schema.prisma`** — copy from `power_app_nest`. **No `migrations/` directory.**
   Script: `prisma:generate` only.
3. **`src/nunjucks.setup.ts`** — port from `power_app_nest/src/nunjucks.setup.ts` verbatim,
   including the `PROJECT_ROOT` probe for `nest-cli.json` (probing `package.json` would resolve to
   the parent repo) and the `JEST_WORKER_ID` watch guard (chokidar keeps the event loop alive and
   hangs Jest).
4. **`src/views/layout.njk`** — extends `govuk/template.njk`. Service name "Change your name by
   deed poll", skip link, back link, footer.
5. **`main.ts`** — port 4000, helmet, session, CSRF, `ValidationPipe({ whitelist: true, transform:
   true })`.
6. **First page**: `GET /journeytype` rendering the adult/minor radios from the spec.
7. **Prove both loops**: Jest spec for the controller, then
   `npm run test:conformance:web` → `P-1` and `P-1h` green.

## Phase 1 — Parity: all 25 pages (138 tests)

Work in journey order so each page's predecessor exists. For each page:

1. Read its spec section in `journey-map.md` §4–§6 (exact field names, types, hints, options,
   validation).
2. Jest: controller renders, correct fields present, POST validates.
3. Implement controller + view.
4. Harness: `P-n`, `P-nh`, `F-n`, `C-n` green.

Order: entry (`/journeytype`, `/ajyourself`) → adult own-name → adult legal-rep → adult on-behalf →
minor incl. both conditionals → shared tail → check-answers.

**Journey state** lives in the session, not the DB — nothing is written until submission. Field
names must match the spec (`ajnewname_text_1` etc.); the harness matches by **suffix**, so any
envelope works.

`E1`–`E11` routing edges and `O-*` option-presence come green as branching lands.

## Phase 2 — Integrity (27 tests)

The 24 tests currently skipped against static fixtures become measurable against a real app.

- Every spec-required field rejects an empty POST with a `govuk-error-summary`
- `I-1`: no submission with an empty citizenship section
- `I-2`/`I-3`: upload limits enforced **server-side** — 7 340 032 bytes, 10 files, MIME allowlist
- `I-4`: age > 17 rejected on the minor path
- `I-5`: no 5xx on any page

## Phase 3 — Submission (D1/D2 apply here) — **DONE**

Scores are **unchanged** by this phase (13/13 · 138/138 · 29/29 · 5/29) and that is expected: the
spec captures no confirmation page, so `NOT MEASURED` covers all of it. Proved instead by
`npm run test:int` against the real database and a live HTTP walk of the full adult journey. See
DECISIONS.md **D10**, including three defects found while proving it — one of which made every
application unsubmittable.


1. **`power_app_nest` migration first** — nullable-only, adds `placeOfBirth`,
   `nationalitySubject`, `nationalitySectionProvenance`, `parentRelationship`, parent address
   fields, second-parent fields. Then `prisma generate` in both apps.
2. **`SubmissionService`** — maps session state to a `DeedPoll` row in one transaction:
   `postCounter: Online`, `dateOfApplication`, `dateReceived`, `state: Received`.
3. **Date coercion** — Prisma rejects ISO strings where it wants `Date`. Port the `DATE_FIELDS`
   coercion from `power_app_nest/src/deed-poll/deed-poll.service.ts`.
4. **Reference number** — format must match `KBDP{year}-{serial}` exactly (D1). Port
   `reference-number.service.ts`; the counter row is locked so a second implementation of the
   increment is safe, but a second *format* is not.
5. **CI schema-drift gate** — per D1's interim mitigation. Implemented as a **text comparison of
   the two schema files** (`scripts/check-schema-drift.js`, its own workflow), not
   `prisma migrate diff`: that answers whether the *owner's* schema matches the database, which is
   power_app_nest's business and needs one running. See D10.7.

## Phase 4 — Improvements: defects (12 tests)

Copy-only fixes first, all unblocked:

| ID | Fix |
|---|---|
| D1 | phone `type="tel"` + `autocomplete="tel"`, no numeric validation |
| D2 | `<title>` and `<h1>` agree on the minor DOB page |
| D4 | no double spaces in labels |
| D11 | `aria-labelledby`, **not** `aria-labelled-by` (the invalid attribute is silently ignored) |
| D5 | nationality gets a "none of these" route → explicit out-of-scope outcome |
| ~~I-1~~ | ~~escape hatch cannot yield an empty section~~ — **DONE in Phase 2** (`requiredWhen`), see DECISIONS.md D8 |
| D6 | minor-path nationality names the **minor**, never "applicant" |
| D9/D10 | distinguish the two declarations, and the two emails, on check-answers |
| D3/D7 | Act-section ordering; person-consistent copy |
| D8 | ask parent marital status and second-parent consent instead of assuming |
| D12 | `target-size` ≥ 24px — fails on all 25 captured pages, so fixing it improves on the original |

## Phase 5 — Improvements: redesign ACs (17 tests)

- **MIN-1…MIN-5** — copy-only, unblocked: fork the nationality pages for the minor path, drop the
  unreachable s.11(1), cut the always-satisfied date thresholds from the s.1(1) hint, replace the
  broken escape hatch, add the missing citizenship evidence.
- **NAT-1…NAT-8, MIN-6…MIN-9** — the derived-section flow: collect naturalisation, place of birth,
  date of birth, conditional parental status; derive the section; show it with a "how we worked
  this out" `<details>`; record provenance; let "I don't know" continue to submission.
- **`GET /__conformance/case`** — non-production route exposing `nationalitySubject` and
  `nationalitySectionProvenance`, without which NAT-5 and MIN-6 cannot be measured.

**Legal-review gate:** these assert *structure only* — that a section is derived, shown and
recorded — never that a date/place combination yields the legally correct section. Do not encode the
legal mapping before the sign-off described in `nationality-act-screen-redesign.md` §3.

## Phase 6 — Security and accessibility

- **helmet** with a CSP using per-request nonces; no `unsafe-inline`
- **CSRF** on every POST via `csrf-csrf`
- **Session**: `httpOnly`, `secure`, `sameSite: 'lax'`, rolling 24-minute idle timeout matching the
  captured service, regenerated on submission
- **Rate limiting** via `@nestjs/throttler`
- **No PII in logs or URLs** — journey state stays server-side
- **A11Y**: 26/26 at WCAG 2.2 AA. Fix `target-size` and use only valid ARIA. Works without
  JavaScript — the add-another-file affordance is a server round-trip.

## Verification

```bash
# inner loop
cd deed_poll_public_web && npm run test:watch

# outer loop (app on :4000)
npm run test:conformance:web

# submission against the real database (Phase 3; needs Postgres up and migrated)
cd deed_poll_public_web && npm run test:int

# the schema copy has not drifted from power_app_nest (no database needed)
cd deed_poll_public_web && npm run check:schema-drift

# accessibility
CHROMIUM_PATH=/.jbdevcontainer/ms-playwright/chromium-1217/chrome-linux/chrome \
  npm run test:conformance:a11y

# nothing regressed
npm test                          # expect 1059 / 1020 pass / 35 pre-existing failures
cd power_app_nest && npm test     # after the D2 migration
```

Definition of done: PARITY 138/138 · INTEGRITY 27/27 · IMPROVEMENTS 29/29 (less any legally
gated AC, explicitly listed) · A11Y 26/26 · spec guard 13/13 · no regression in either existing
suite.

## Risks

| Risk | Mitigation |
|---|---|
| Shared-DB coupling (D1) | Documented as debt; migrations owned solely by `power_app_nest`; CI drift gate |
| Legal mapping unvalidated | Structure-only ACs; derivation rules gated on §3 sign-off |
| Reference-number format drift | Port the service verbatim; format asserted in Jest |
| Spec is evidence, not truth | `map.js` records intentional divergence; spec guard forces deliberate edits |
| Scope: 6 phases is large | Each phase is independently valuable and separately committable — stop after any one |
