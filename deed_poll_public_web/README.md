# deed_poll_public_web

The rebuilt public-facing "Change your name by deed poll" service.

## How this project is measured

The conformance harness **lives at the repo root**, in `test/conformance/`, not in here. That is
deliberate: it measures the *specification*, not this implementation. It reads the reverse-engineered
spec in `.business_context/MoJ_forms/` and talks to whatever is serving `HARNESS_BASE_URL` over HTTP,
so it can be pointed at this service, at `power_app_nest/`, or at the Express prototype without
modification.

Keeping it neutral is the point. If it lived in here it would couple a spec-measuring tool to one
implementation, and a second implementation would need a second copy of it.

```bash
# from the repo root, with this service running on :4000
npm run test:conformance:web

# or explicitly
HARNESS_BASE_URL=http://localhost:4000 npm run test:conformance
```

Port convention: **4000** for this service, 3000 for the Express prototype, 3100 for fixture mode.

This project should still have its own unit and integration tests under `deed_poll_public_web/test/`.
The harness answers "does it match the spec and fix the known defects?" — not "is this function
correct?".

## What the harness measures

Four separate signals. See `test/conformance/README.md` for the full description.

| Suite | Question | Where a new build starts |
|---|---|---|
| **SPEC GUARD** | Do the spec parsers still read the spec correctly? | green (no build needed) |
| **PARITY** | Did we rebuild the whole service — 25 pages, 43 fields, 11 branching edges? | red |
| **IMPROVEMENTS** | Did we fix the 12 named defects and meet the 17 redesign criteria? | red, correctly |
| **INTEGRITY** | Do the invariants hold — required fields reject empty input, no record submits without a citizenship section? | red |
| **A11Y** | WCAG 2.2 AA via axe-core | red |

**Parity and improvements are never averaged.** A build can score 100% parity and 0% improvements —
that means it faithfully cloned the defects. The report states this outright rather than blending the
two into one reassuring number.

An improvements score of 0 on day one is the expected starting point, not a failure.

## Getting to green

Suggested order, cheapest and least contested first:

1. **Parity** — stand up the 25 pages with the right fields and routing. The spec gives the exact
   field names, types, hints, options and validation rules for every page
   (`.business_context/MoJ_forms/journey-map.md` §4–§6).
2. **Integrity** — required fields must actually reject empty POSTs; uploads must enforce
   7MB/10-files/virus-scan server-side, not just via an `accept` attribute.
3. **The copy-only defect fixes** — D1 (phone `type="tel"`), D2 (title/h1 agreement), D4 (double
   spaces), D11 (`aria-labelled-by` → `aria-labelledby`), and the minor-journey relabelling
   (MIN-1 to MIN-5). All are unblocked and need no policy decision.
4. **Accessibility** — D12 (`target-size`, WCAG 2.2 AA 2.5.8) fails on all 25 captured pages, so
   this is inherited rather than introduced. Fixing it is a genuine improvement on the original.
5. **The derived citizenship flow** — NAT-1 to NAT-8, MIN-6 to MIN-9. These need the legal review
   described in `nationality-act-screen-redesign.md` §3 first.

## Two things to expose for the harness

Two acceptance criteria (NAT-5 provenance, MIN-6 `nationalitySubject`) are server state, not markup,
so the harness cannot see them over HTTP. Expose read-only case state at:

```
GET /__conformance/case   →   { nationalitySubject, nationalitySectionProvenance, ... }
```

Guard it as a non-production route, the same way the prototype's `/__test/sandbox` helper routes work.
Without it those two criteria report as unmeasurable rather than passing.

## Deliberately out of scope for the harness

- Whether a derived citizenship section is **legally correct**. Both redesign documents state the
  legal mapping is unvalidated; the ACs assert structure only. Do not encode the legal rules into
  tests before policy sign-off.
- The post-submission confirmation page, error-state copy, and the save-for-later resume flow —
  never captured, so there is no spec to measure against. Design these freshly.
