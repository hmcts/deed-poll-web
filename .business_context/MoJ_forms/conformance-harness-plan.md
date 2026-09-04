# Conformance harness for a rebuilt "Change your name by deed poll"

## Context

We reverse-engineered the live MoJ Forms service from 57 HTML captures into three documents in
`.business_context/MoJ_forms/`:

- `journey-map.md` — 25 unique pages, 43 fields, routing for 4 journeys, 10 named defects
- `nationality-act-screen-redesign.md` — redesign of `/ajnationalityact`
- `minor-journey-nationality-redesign.md` — the minor-path mislabelling defect and its fix

A future build needs a way to measure success against those documents. The complication: **the spec
describes the service as-is, including 10 defects we explicitly said not to reproduce.** "Matches the
spec" and "is a good build" are therefore different targets. A naive harness would assert the rebuild
faithfully clones a `type="text"` phone field and a minor journey that records the wrong person's
citizenship.

So the harness measures two things separately:

| Suite | Question it answers |
|---|---|
| **Parity** | Did we rebuild the whole service? All pages, fields, routing. |
| **Improvements** | Did we fix what we said we'd fix? The 10 defects + redesign ACs. |

A build can score 100% parity and 0% improvements — and that must be visible, not averaged away.

### Decisions taken

- **Target-agnostic.** Drives real HTTP against `HARNESS_BASE_URL`, so it works against a greenfield
  clone, the Express prototype, or `power_app_nest` without modification.
- **Spec-generated, not hand-transcribed.** Verified parseable: 25/25 pages, 25/25 spec sections,
  43/43 fields, 10/10 defects extract cleanly by regex. Editing the spec changes the test set.
- **Four layers:** journey routing + field presence, redesign acceptance criteria, accessibility
  (axe-core), data integrity.

### What to reuse

`power_app_nest/test/conformance/` already implements exactly this pattern against Dataverse
`columns.html` — and it should be the model rather than something new:

- `power_app_nest/test/conformance/artifacts.ts` — regex-parses tabular spec, **throws** on
  unexpected cell count so spec drift fails loudly instead of silently dropping rows
- `schema.conformance.spec.ts` — generates one `it()` per spec row; bridges spec→implementation with
  an **explicit map**, `null` marking conscious non-ports, plus allowlists for deliberate exclusions
- A truncation guard that asserts a known spec *deficiency*, so improving the spec trips a test

Root-repo conventions to follow (`test/feature_*.test.js`, ~52 files):
`node:test` + `node:assert/strict` + `supertest`; run with `node --test --test-force-exit`;
`cheerio@1.2.0` and `@playwright/test@1.59.1` already installed. **`axe-core` and
`@axe-core/playwright` are not installed** — layer 3 needs them added.

## Prerequisite: stable defect IDs

The 10 defects currently parse only by **list position**, which is fragile — reordering the list
silently renumbers every test. Before building the harness, add explicit IDs to the
"Defects worth not reproducing" list in `journey-map.md`:

```markdown
- **D1** `/contacttelephonenumber` renders as `type="text"` …
- **D2** `/minorsdateofbirthandstatus` `<title>` says "Minor's  age", `<h1>` says …
```

Same for the redesign acceptance criteria, which need IDs to be referenceable
(`NAT-1`…, `MIN-1`…). This is a small edit to three markdown files and makes every generated test
name traceable to a spec line. Without it, traceability is by array index.

## Architecture

```
test/conformance/
  spec/
    parse-journey-map.js      # journey-map.md  → pages[], fields[], edges[], defects[]
    parse-redesign.js         # both redesign docs → acceptance criteria
    spec-guard.test.js        # asserts the parsers still find what they should
  map.js                      # spec slug → built route; null = conscious non-port
  client.js                   # HTTP driver: session, CSRF, form POST, redirect follow
  parity/
    pages.test.js             # layer 1a — every page reachable
    fields.test.js            # layer 1b — every field present, right type
    routing.test.js           # layer 1c — every branching edge
  improvements/
    defects.test.js           # layer 2a — 10 defects fixed
    redesign.test.js          # layer 2b — redesign ACs met
  integrity/
    submission.test.js        # layer 4 — invariants that must never break
  a11y/
    pages.spec.ts             # layer 3 — Playwright + axe, WCAG 2.2 AA
  report.js                   # renders the two-suite scorecard
```

Entry points as npm scripts (the root `package.json` currently has **no** `test` script at all):

```json
"test": "node --test --test-force-exit test/feature_*.test.js",
"test:conformance": "node --test --test-force-exit test/conformance/**/*.test.js",
"test:conformance:parity": "node --test --test-force-exit test/conformance/parity/*.test.js",
"test:conformance:a11y": "playwright test test/conformance/a11y",
"test:conformance:report": "node test/conformance/report.js"
```

## Layer 0 — the spec parser

`parse-journey-map.js` exports pure functions over the markdown. No HTTP, no assertions — so it is
independently testable and the rest of the harness consumes plain data.

```js
// Verified working against the current journey-map.md
parsePages()    // 25 × { n, slug, title, pageType, captures, usedBy }
                //   from the §3 inventory table
parseFields()   // 43 × { slug, name, type, label, required }
                //   from the "| `field` | type |" rows under each §4-6 spec heading
parseEdges()    // from the §2/§4/§5 mermaid blocks + the CYA change-link orderings
parseDefects()  // 10 × { id, slug, description }  ← needs the ID prerequisite
```

Two guards, both lifted from `artifacts.ts`:

1. **Throw on shape change.** If a table row has an unexpected cell count, throw rather than skip —
   a spec edit that breaks the format must fail loudly, not quietly shrink the test set.
2. **Assert the counts.** `spec-guard.test.js` hard-asserts 25 pages / 43 fields / 10 defects. If
   someone adds a page to the spec and the count moves, that test fails and forces a deliberate
   update. This is the equivalent of the existing truncation guard.

## Layer 1 — parity (generated)

One test per spec row, named so a failure identifies the spec line:

```js
for (const page of parsePages()) {
  const route = MAP[page.slug];
  if (route === null) continue;            // conscious non-port, documented in map.js
  it(`P-${page.n}: ${page.slug} is reachable and titled "${page.title}"`, async () => { … });
}
```

- **pages.test.js** — walks each journey to each page, asserts 200 and the expected `<h1>`.
- **fields.test.js** — asserts each of the 43 fields is present with the right input type,
  `required` where the spec says so. Uses `cheerio` (already a devDependency) rather than regex,
  since this is structural.
- **routing.test.js** — asserts each edge: the 3 adult sub-branches, the minor path, both minor
  conditionals (`>1 parent` → `/additionalparentdetails`, `16-17=Yes` → `/minorsconsentletter`),
  and the married-minor exit to the adult journey.

`map.js` is the single place recording intentional divergence, following the `DEEDPOLL_MAP` idiom:

```js
module.exports = {
  '/journeytype': '/journeytype',
  '/ajnationality': '/minorsnationality',   // forked per minor-journey redesign §4.1
  '/ajnationalityact': null,                // replaced by derived flow, see redesign §4.2
};
```

## Layer 2 — improvements

Unlike parity, these are **hand-written** — each defect needs a bespoke assertion, and inventing a
generic one would be guesswork. But each is tagged with its spec ID so the report can tie a result
back to a line in `journey-map.md`.

`defects.test.js` — one `it()` per defect, asserting the defect is **absent**:

| ID | Assertion |
|---|---|
| D1 | phone input is `type="tel"` with `autocomplete="tel"`, and accepts `+44 7700 900123` |
| D2 | `<title>` and `<h1>` agree on the minor DOB page |
| D3 | Act sections render in a defensible order (not 1(1), 11(1), 37(1), 6(1)) |
| D4 | no double space in `/additionalparentdetails` labels |
| D5 | nationality question has a "none of these" route, and it leads somewhere real |
| D6 | on the minor path, nationality copy says "minor" and never "applicant" |
| D7 | adult supporting-documents copy is person-consistent |
| D8 | parent marital status and second-parent consent are **asked**, not assumed |
| D9 | the two declarations are distinguishable on check-your-answers |
| D10 | if two emails are collected, each explains its purpose |

D3, D7 and D9 are partly editorial. Where an assertion would be subjective, assert the narrow
mechanical part (e.g. D9: the two rows have distinct labels) and note the rest as manual review in
the report rather than faking a pass.

`redesign.test.js` — the acceptance criteria from the two redesign documents:

**From `nationality-act-screen-redesign.md`:**
- derived section is displayed and confirmable, with a "how we worked this out" explanation
- `provenance` is recorded on the case (`derived` / `derived-confirmed` / `applicant-asserted` /
  `caseworker-determined` / `awaiting-caseworker`)
- an undetermined section does **not** block submission — the applicant reaches the end
- no applicant-facing screen asks the user to pick a statute section unaided

**From `minor-journey-nationality-redesign.md`:**
- `nationalitySubject` is stored and equals `'minor'` on the minor path
- s.11(1) is **absent** from the minor path (unreachable for a child)
- the s.1(1) hint no longer states the 1983/2002 date thresholds
- the minor supporting-documents page requests citizenship evidence
- the escape hatch cannot produce a submitted record with no section

## Layer 3 — accessibility

New dependency: `@axe-core/playwright` (neither it nor `axe-core` is currently installed anywhere).

`a11y/pages.spec.ts` iterates the same parsed page list and runs axe at WCAG 2.2 AA on each:

```ts
for (const page of PAGES) {
  test(`A-${page.n}: ${page.slug} has no WCAG 2.2 AA violations`, async ({ page: p }) => {
    await navigateTo(p, page.slug);
    const results = await new AxeBuilder({ page: p })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}
```

Two things to fix while here, both found during exploration:

- **`playwright.config.ts` has no `webServer`**, so e2e currently requires a manually started server.
  Add one so the a11y suite is CI-runnable.
- **`authenticate()` is copy-pasted across 9 e2e specs** with a hardcoded access code. Extract to
  `test/e2e/helpers.ts` and reuse in the a11y suite.

This also retires the deferred placeholder at `test/feature_hub-landing.test.js:244`
(`it.skip('LP-13: WCAG 2.2 AA — no axe violations (browser test required)')`), which has been
pointing at e2e checks that were never written.

## Layer 4 — data integrity

Invariants that must hold regardless of design choices. These are the assertions that would have
caught the defects in the first place, so they are the most valuable long-term:

- **No submission with an empty section.** Drive the "I don't know" / escape-hatch path to submission
  and assert either a section or an explicit `awaiting-caseworker` marker is recorded — never blank.
  (Today the live service permits blank: the field is `required: false` behind a valid radio option.)
- **Subject always recorded.** Every case carries `nationalitySubject`.
- **Required means required.** For each field the spec marks required, POST it empty and assert a
  `govuk-error-summary` and no progression.
- **Upload rules enforced server-side.** 7 340 032-byte limit, 10-file cap, and rejection of a
  disallowed MIME type — not merely an `accept` attribute.
- **Minor age cap.** Age > 17 is rejected on the minor path.

## The scorecard

`report.js` runs the suites and renders the two-signal output. The existing Dataverse harness
deliberately has no custom reporter — test names and exit code only — but here the whole point is a
"measure a future build's success" artefact, so a scorecard earns its keep.

```
CONFORMANCE — 2026-08-04 — http://localhost:3000

PARITY                                    22/25 pages    41/43 fields    12/14 edges
  ✗ P-15  /minorsconsentletter not reachable (16-17=Yes did not route)
  ✗ P-20  /supporting-documents-…-minor returned 404
  ✗ F-31  minorsdateofbirthandstatus_date_1 missing
  – 2 pages skipped as conscious non-ports (see map.js)

IMPROVEMENTS                              7/10 defects   6/9 redesign ACs
  ✓ D1  phone is type=tel
  ✓ D6  minor nationality names the minor
  ✗ D5  nationality still has no "none of these" route
  ✗ MIN-3  s.11(1) still present on the minor path
  ⚠ D9  partly manual — distinct labels present, wording needs review

ACCESSIBILITY                             23/25 pages clean
  ✗ A-17  /ajnationalityact — 2 violations (label-content-name-mismatch)

INTEGRITY                                 4/5 invariants
  ✗ I-1  submission accepted with no section recorded
```

Exit non-zero if parity or integrity regress. **Improvements start red and go green over time** — a
0/10 improvements score on day one is expected, not a failure, and the report should say so rather
than looking like a broken build.

Emit `test/conformance/last-run.json` alongside the text so scores can be tracked across builds.

## Verification

The harness has to be tested against something. In order:

1. **Parser first, offline.** `npm run test:conformance -- test/conformance/spec/` — asserts
   25/43/10 counts against the real markdown. No server needed. This is already verified to work.
2. **Point it at the Express prototype** (`npm run dev`, then
   `HARNESS_BASE_URL=http://localhost:3000 npm run test:conformance`). Expect **mostly red** — the
   prototype is a different service design, not a clone. That is the correct result and proves the
   harness discriminates rather than rubber-stamping.
3. **Hand-verify three known-true cases** so we know it can go green. From the captures:
   `/journeytype` has 2 radio options; `/ajnationality` has exactly 3 and no "none"; the minor age
   field has `maximum: 17`. If the harness can't confirm these against a fixture, it's wrong.
4. **Fixture mode.** Add a `--fixtures` flag that serves the 57 captured HTML files as a static
   stand-in service. Running the parity suite against the fixtures should score **near-100% parity
   and near-0% improvements** — the captures *are* the unimproved service. This is the harness's own
   unit test, and it is the strongest single check that both suites are wired correctly.
5. **Accessibility, last.** Needs `@axe-core/playwright` installed and the `webServer` config added.
   Run against the fixtures first to establish a baseline of the live service's violations.

## Sequencing

| Step | Deliverable | Depends on |
|---|---|---|
| 1 | Add D1–D10 and NAT-/MIN- IDs to the three spec docs | — |
| 2 | `spec/` parsers + `spec-guard.test.js` | 1 |
| 3 | `client.js` + `map.js` | — |
| 4 | Fixture mode (serve the 57 captures) | 3 |
| 5 | Parity suite | 2, 3, 4 |
| 6 | Integrity suite | 3 |
| 7 | Improvements suite | 2, 3 |
| 8 | `report.js` + `last-run.json` | 5, 6, 7 |
| 9 | a11y suite; add `@axe-core/playwright`, `webServer`, extract `authenticate()` | 4 |

Steps 1–5 give a usable harness. 6–8 make it a scorecard. 9 is separable and needs a new dependency.

## Notes and risks

- **The spec is evidence, not truth.** It was derived from captures with no access to source. Where
  the harness and a real build disagree, the spec might be wrong — `map.js` and the guard tests are
  where that gets recorded deliberately rather than patched silently.
- **Not captured, so not testable:** the post-submission confirmation page, all error-state copy, and
  the save-for-later resume flow. The report should list these as *unmeasured* rather than passing
  over them silently — a harness that hides its own blind spots is worse than one with known gaps.
- **The legal derivation rules are unvalidated.** Layer 2's redesign tests assert *structure*
  (a section is derived, shown, and provenance recorded) — not that any particular date/place
  combination yields the legally correct section. Encoding the latter before policy sign-off would
  bake in unreviewed legal logic. Flagged in both redesign docs; keep it that way here.
- **Personal data.** ✅ **DONE.** At the time of writing, `.business_context/MoJ_forms/*.html` contained
  a real email address, a full home address, a phone number and a child's name, and fixture mode serves
  those files — so they had to be scrubbed before step 4 or the harness would bake live personal data
  into the test suite. All 87 occurrences across 17 of the 57 files were replaced with safe placeholders.
  The one-off tool that did it was then deleted, because its own pattern list was itself the personal
  data. See `journey-map.md` §7 for what was replaced.
