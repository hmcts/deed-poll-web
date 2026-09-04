# Conformance harness

Measures a rebuilt "Change your name by deed poll" against the reverse-engineered spec in
`.business_context/MoJ_forms/`.

## Why it lives at the repo root

It measures the **spec**, not any one implementation. It reads `.business_context/MoJ_forms/`, serves
the 57 captures as fixtures, and reaches its target purely over HTTP via `HARNESS_BASE_URL` — so the
same harness can score `deed_poll_public_web/`, `power_app_nest/`, or the Express prototype without
modification.

Putting it inside a service directory would couple a spec-measuring tool to one implementation and
force a second copy for any second implementation. (Contrast `power_app_nest/test/conformance/`, which
*does* live inside its project — but that one imports Prisma schema and NestJS services directly, so
it belongs there. This one never imports the build.)

Port convention: **3000** Express prototype · **3100** fixture mode · **4000** `deed_poll_public_web`.

## The two-signal design

The spec describes the live service **as-is, including 12 defects we said not to reproduce**. So
"matches the spec" and "is a good build" are different targets, and averaging them hides the thing
you most need to know.

| Suite | Question | Starts |
|---|---|---|
| **SPEC GUARD** | Do the parsers still read the spec correctly? | green |
| **PARITY** | Did we rebuild the whole service? | red |
| **IMPROVEMENTS** | Did we fix what we said we'd fix? | **red, and that's correct** |
| **INTEGRITY** | Do the invariants hold? | red |
| **A11Y** | WCAG 2.2 AA | red |

A build can score 100% parity and 0% improvements — that means it is a faithful clone of the
defects. The report says so explicitly rather than reporting a blended number.

## Usage

```bash
# 1. Offline — no server needed. Checks the parsers against the markdown.
npm run test:conformance:spec

# 2. Fixture mode — serves the 57 captures as a stand-in service.
npm run fixtures            # in one terminal (port 3100)
HARNESS_BASE_URL=http://localhost:3100 npm run test:conformance

# 3. Against a real build
npm run test:conformance:web      # deed_poll_public_web on :4000
npm run test:conformance:proto    # Express prototype on :3000
HARNESS_BASE_URL=http://host:port npm run test:conformance   # anything else

# Accessibility (browser). Manages its own fixture server.
CHROMIUM_PATH=/.jbdevcontainer/ms-playwright/chromium-1217/chrome-linux/chrome \
  npm run test:conformance:a11y
```

`CHROMIUM_PATH` is only needed in this dev container, where the installed `@playwright/test`
expects a newer browser build than the image provides. Omit it if `npx playwright install` has run.

## Fixture mode is the harness's own test

Running against the captures should produce this exact signature:

```
PARITY         138/138 100%     ← the captures ARE the service
IMPROVEMENTS     1/29    3%     ← they are the UNIMPROVED service
```

If parity drops, the harness or the spec is wrong. If improvements rises much above zero, an
assertion is passing vacuously. This is how three real false positives were caught during
development (see "Known traps" below).

## Layout

```
spec/parse-journey-map.js   journey-map.md  → 25 pages, 43 fields, 12 defects, 11 edges
spec/parse-redesign.js      both redesigns  → 17 acceptance criteria (NAT-1.., MIN-1..)
spec/spec-guard.test.js     asserts those counts — a spec edit must be deliberate
map.js                      spec slug → built route; null = conscious non-port
client.js                   HTTP driver (fetch + cheerio); no framework coupling
fixtures/server.js          serves the captures
parity/                     pages, fields, routing — GENERATED from the spec
improvements/               defects, redesign ACs — hand-written, id-tagged
integrity/                  invariants that outlive any screen design
a11y/                       axe-core, WCAG 2.2 AA
report.js                   the scorecard; writes last-run.json
```

## Adding to the spec

The generated suites grow automatically, but the guard will fail first — deliberately:

1. Add the page/field/defect to the relevant markdown table.
2. Run `npm run test:conformance:spec`. It fails, telling you the count moved.
3. Update `EXPECTED` in `spec/spec-guard.test.js`.
4. New defects get the next free id (`D13`…). **Never renumber** — ids are referenced by tests.

## Known traps

Each of these was a real bug in this harness, caught by fixture mode:

- **§7 rows look like field rows.** The capture-hygiene table has the same shape as a field table,
  so `parseFields()` returned 47 instead of 43 — and leaked a real email address into test names.
  It now cuts the source at `## 7.`.
- **Checkboxes are not radios.** Requiring 2+ options failed the two legitimate single-checkbox
  declarations. Radios still require 2+; a lone radio is a real defect.
- **The nationality page is not the Act page.** MIN-2/3/4 concern statutory sections, which live on
  `/ajnationalityact`. Resolving them to `/ajnationality` made all three pass vacuously.
- **D9 needs the minor CYA.** Only a minor application produces two rows both labelled
  "Declaration"; the adult page has one and passed vacuously.
- **Static captures cannot validate.** Fixture mode 302s every POST regardless of body, so the
  integrity suite reports SKIP there rather than 24 false failures.

## The captures were scrubbed once; the tool is gone

The captures were made by manually completing the live form, so they originally held the author's real
name, email, phone number and home address. A one-off scrubber replaced all 87 occurrences across 17 of
the 57 files, and **was then deleted** — its own pattern list *was* the personal data, so keeping it
meant storing the values it had removed. Do not go looking for `fixtures/scrub.js`; it was removed
deliberately.

`journey-map.md` §7 records what was replaced and with what. If you ever re-capture pages from the live
service, check them before committing:

```bash
grep -rniE '<your name>|<your email>|<your postcode>' .business_context/MoJ_forms/
```

## Not measured

Declared rather than hidden — a harness that conceals its blind spots is worse than one with
known gaps. These are printed by `report.js` on every run:

- post-submission confirmation page (never captured)
- error-state copy for every field
- save-for-later resume flow
- server-side rejection of a disallowed upload MIME type (needs multipart + writable target)
- whether a derived citizenship section is **legally correct** — deliberately out of scope; both
  redesign documents state the legal mapping is unvalidated, so the ACs assert structure only
