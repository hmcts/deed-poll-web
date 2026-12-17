# Plan: show the citizen which section of the application they are in

## Overview

Every question page of the applicant journey gets a caption above its heading that says which section the citizen is
in and how many sections there are, for example "Section 2 of 6: Names". It follows the GOV.UK Design System's
question-pages guidance on progress indicators (a simple caption in `govuk-caption-l` above the heading, and a total
only where it is reliable). The journey branches (representative, on behalf of an adult, naturalisation, a second
parent, a 16 or 17 year old's consent letter), so a count of *questions* would change as answers change. Every route
passes through the same six *sections* in the same order, so a section count never does.

Every decision below was settled by Steve on 2026-12-17. It is a design improvement to try, not a response to research.

No api change, no route change, no change to any answer, field or validation.

## Context (read these before changing anything)

- The journey engine: `libs/deed-poll-journey/src/journey/` — `page-definition.ts` (`PageDefinition`), `page-registry.ts`,
  `engine.ts` (`getPageData`, `PageViewModel`, the route walk) and `pages/*.ts` (31 registered pages).
- The web glue and templates: `src/journey/journey-page.ts`, `src/journey/page-copy.ts` (`assertMirroredCopy`,
  `localeCopy`), `src/pages/(journey)/journey-question.njk`, `src/pages/(journey)/journey-fields.njk`, and the pages that
  override `page_heading` (more than one question: the page title is the h1) or render their own heading (the upload and
  information pages).
- Welsh: `docs/external-dependencies.md`, its "Welsh strings awaiting translation" headings, and the `// TODO(welsh)`
  convention.
- GOV.UK guidance: https://design-system.service.gov.uk/patterns/question-pages/ ("Using progress indicators").

## Decisions (implement these, do not revisit)

1. **Six sections, numbered 1 to 6, in this order.** Each registered page belongs to exactly one:

   | # | Section | Pages |
   |---|---|---|
   | 1 | About the application | `journeytype`, `ajyourself`, `consentlettertolodgeonbehalfofanadult`, `legalrepresentative`, `parentsdetails`, `additionalparentdetails` |
   | 2 | Names | `ajnewname`, `ajoldname`, `minorsnewname`, `minorsoldname` |
   | 3 | Applicant's details | `applicantsaddress`, `ajcurrentstatus`, `minorsmaritalstatus`, `minorsdateofbirthandstatus`, `minorsconsentletter` |
   | 4 | Nationality | `ajnationality`, `naturalisation`, `placeofbirth`, `dateofbirth`, `parentstatusatbirth`, `britishcitizen`, `citizenshipsection`, `cannot-use-this-service` |
   | 5 | Supporting documents and declaration | `onbehalfofminordeclaration`, `ajuploadsupportinginfo`, `supporting-documents-if-applying-to-change-the-name-of-a-minor`, `ajuploadsupporting`, `ajconsent` |
   | 6 | Contact details | `submittersemailaddress`, `contacttelephonenumber` |

   **No caption** on `check-answers`, `apply-as-an-adult` (an exit, not a registered page), the payment pages, the
   confirmation, the dashboard, sign-in, or any page outside the journey. Section 5 holds both declarations on purpose:
   a minor's route has "Make a declaration on behalf of the minor" before the documents and "Declaration" after them,
   and splitting them would make the number go backwards (Steve, 2026-12-17).

2. **The section is a property of the page definition**, in the journey library (for example `section: 1 | 2 | 3 | 4 |
   5 | 6`, required on every registered page except `check-answers`, with the total, 6, stated once as a constant). Web
   does not keep a second page-to-section list. The section *names* are copy and live in web, in one `en`/`cy` object
   held to `assertMirroredCopy`, not in each page file.

3. **The caption text** is "Section N of 6: {name}", for example "Section 2 of 6: Names". `govuk-caption-l`, directly
   above the page's h1:
   - on a page whose label or legend is the h1 (one question), inside the label or legend, before the heading text,
     so it is read with the question, as the Design System's caption examples do;
   - on a page whose title is the h1, a `<span class="govuk-caption-l">` immediately before that `<h1>`.
   Rendered once per page, in the shared templates (`journey-question.njk` / `journey-fields.njk` and the shared heading
   blocks), not written into each page's `.njk`. A page that renders its own heading gets it through the same macro or
   block, never a copied literal.

4. **The number never goes down along a route.** A test walks every route the journey can take (own name; legal
   representative; on behalf of an adult; each nationality branch including naturalisation and `cannot-use-this-service`;
   a minor with and without a second parent; a minor aged 16 or 17, with the consent letter) and asserts that the section
   of each page is never lower than the one before, that every route reaches all six, and that every registered page
   except `check-answers` has a section. Use the library's existing route-walk fixtures if they exist; otherwise build
   the answer sets in the test.

5. **Welsh**: the caption pattern ("Section N of 6: …") and the six names go into `cy` as the English text, each marked
   `// TODO(welsh)`, and are listed in `docs/external-dependencies.md` under a new heading "Welsh strings awaiting
   translation (section captions)" with `cy` "awaiting translation". The Welsh team will provide them later. Do not
   write Welsh.

6. **The page title** (`<title>`) is unchanged. The caption is not added to the error summary or to check-answers rows.

## Constraints

- Run every command in the foreground. If `yarn test` reports a failure in a file this plan did not touch, re-run once
  with `yarn test:force` before treating it as real, and record it if it persists.
- Do not change any page's copy other than adding the caption, any route, any field name or any validation.
- Do not loosen an existing accessibility or template test to make it pass; extend it.
- The captured MoJ pages in `.business_context/MoJ_forms/` have no caption, so the caption is an intended difference
  from them. Never edit `.business_context/` or `test/conformance/` to hide it; if a parity check compares headings
  and now differs, record the caption as an intended improvement wherever `docs/conformance.md` records those.

## Development Approach

- One task at a time, in order. Commit after each.

## Validation Commands

Run from this repository root, **in the foreground**, one at a time. They must be green after every task.

```bash
yarn lint
yarn build
yarn test
git diff --check
```

## Implementation Steps

### Task 1: Sections in the journey library
- [x] Decision 2's `section` property on every registered page (decision 1's table), the total as one constant, and
  `section` on the page view model so templates can read it.
- [x] Tests: decision 4's route walk, and that every registered page except `check-answers` has a section between 1
  and 6.

### Task 2: The caption in web
- [x] Decision 2's section-name copy (`en`, and `cy` per decision 5) and decision 3's caption in the shared templates.
- [x] Tests: a single-question page (label as h1), a fieldset page (legend as h1), a page whose title is the h1, an
  upload page and a minor-copy page each show the right caption once, above the heading; `check-answers` and a
  payment page show none; the Welsh page renders the placeholder and boots (the mirror check passes).

### Task 3: e2e and docs
- [x] Extend an existing journey e2e spec in `e2e-tests/` to see the caption on the first page ("Section 1 of 6: About
  the application") and on the contact telephone page ("Section 6 of 6: Contact details"). Run `yarn test:e2e
  --workers=1` by hand and record the result here. Check ports 3000 and 3200 first: if 3200 is held by another
  worktree's mock, run this worktree's mock on 3201 (`DEED_POLL_API_MOCK_PORT=3201 yarn mock:api`), start the app with
  `DEED_POLL_API_URL=http://127.0.0.1:3201 REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false` and
  `AZURE_CONFIG_DIR` set to an empty directory (`docs/PIPELINES.md`), run the suite with
  `DEED_POLL_API_MOCK_URL=http://127.0.0.1:3201`, and stop every server you started afterwards. Never stop a server you
  did not start.
  Result (2026-12-17): `yarn test:e2e --workers=1` 34 passed, against this worktree's mock on 3200 (both ports free).
  The caption sits inside the label or legend on a one-question page, so it is now part of that h1's text and of the
  field's accessible name. The walk's exact label match and the exact h1 checks on `/journeytype` failed until
  `walk-journey.ts` allowed for it (`SECTION_CAPTION_PREFIX`, `FIRST_PAGE_HEADING`); no assertion was dropped.
- [x] Decision 5's Welsh list, and a short note in the journey's docs (wherever the journey's page list is described)
  that a new page must be given a section, and why the count is of sections, not questions.

## Success criteria

- Every journey question page shows "Section N of 6: {name}" once, above its heading; no other page shows a caption.
- The section number never goes down on any route, and every route reaches section 6.
- Every validation command green.
