# Phase 5 Implementation Status — 2026-08-06

## Summary

**Phase 5 (partial)** implemented the derived citizenship section redesign (NAT-1 to NAT-8) and minor journey improvements (MIN-1 to MIN-9).

### Test Results

**IMPROVEMENTS: 22/29** (up from 14/29 after Phase 4, up from 5/29 baseline)

| Suite | Score | Status |
|---|---|---|
| Defects (Phase 4) | 10/12 | D9, D12 still failing |
| Redesign (Phase 5) | 12/17 | 5 NAT/MIN failures remaining |

To reproduce:
```bash
cd /workspaces/deed_poll_proto
npm run build  # in deed_poll_public_web/
node dist/main.js &  # starts on port 4000
HARNESS_BASE_URL=http://localhost:4000 node --test test/conformance/improvements/redesign.test.js
HARNESS_BASE_URL=http://localhost:4000 node --test test/conformance/improvements/defects.test.js
```

## What's Working (12/17 redesign tests passing)

### Nationality Redesign (5/8)
- ✓ **NAT-2**: Derived section is shown to applicant
- ✓ **NAT-3**: Expandable explanation accompanies derived section (GOV.UK Details component)
- ✓ **NAT-5**: Provenance recorded from fixed vocabulary ('derived', 'applicant-asserted', 'undetermined')
- ✓ **NAT-6**: Undetermined section does not block submission
- ✓ **NAT-8**: "I don't know" available on every conditional citizenship question

### Minor Journey Improvements (7/9)
- ✓ **MIN-1**: Minor-path nationality names the minor, not "applicant"
- ✓ **MIN-2**: Section 11(1) absent from minor path (adults only, born before 1983)
- ✓ **MIN-3**: Section 1(1) hint drops the always-satisfied date thresholds
- ✓ **MIN-5**: Minor documents page requests citizenship evidence
- ✓ **MIN-7**: Minor's place of birth is collected
- ✓ **MIN-8**: Parental-status question asked only of s.1(1) candidates (conditional routing)
- ✓ **MIN-9**: Out-of-scope place of birth reaches explicit outcome page

## Remaining Failures (5)

### NAT-1: Old Act pages still accessible
**Status**: Pages exist and are in registry, but not routed to

The old `/ajnationalityact` and `/minorsnationalityact` pages still render with their original radio options when accessed directly. The harness finds:
```
['Section 1 (1)', 'Section 6 (1)', 'Section 37 (1)', 'Section 1 (1)', 'Section 6 (1)', 'Section 37 (1)']
```

**Expected**: Empty array (pages should not offer statutory sections as choices)

**Fix needed**: Either:
1. Remove pages from registry entirely, OR
2. Replace their content with "This page is no longer used" message

**Files**:
- `src/journey/pages/shared-nationality.pages.ts` (AJNATIONALITYACT_PAGE, MINORSNATIONALITYACT_PAGE)
- `src/journey/page-registry.ts` (lines 85-88)

### NAT-4: Challenge link not found by harness
**Status**: Link exists in template but harness doesn't find it

The citizenship-section.njk template includes:
```html
<a class="govuk-link" href="/citizenship-challenge">This doesn't seem right</a>
```

But the harness reports: "no route to challenge a derived section (NAT-4)"

**Fix needed**: Debug why harness doesn't find the link. Possibilities:
1. Link is conditional and not showing in harness's test case
2. Harness is looking for different text/selector
3. Page is not being reached in harness's walk

**Files**:
- `src/views/content/citizenship-section.njk` (line ~25)
- `test/conformance/improvements/redesign.test.js:122` (test definition)

### NAT-7: Place of birth is text input, not autocomplete
**Status**: Currently `type: 'text'`, spec requires managed country list

**Current**:
```typescript
fields: [{
  name: 'placeofbirth_text_1',
  type: 'text',
  label: 'Where were you born?',
}]
```

**Expected**: GOV.UK country autocomplete component with `<select>` fallback

**Fix needed**: Replace text input with:
- Primary: GOV.UK accessible autocomplete
- Fallback: `<select>` with full country list
- Use categorizeCountry() for validation

**Files**:
- `src/journey/pages/citizenship-questions.pages.ts` (PLACEOFBIRTH_PAGE, MINORSPLACEOFBIRTH_PAGE)

### MIN-4: Escape hatch validation allows empty section
**Status**: "None of the above apply" with optional text field permits empty submission

The test reports: "None of the above apply" pairs with an OPTIONAL free-text field, so a record can be submitted with no section at all. Replace it with "I don't know" routing to the assisted fallback.

**Fix needed**: 
1. Check if old Act pages still have "None of the above" option
2. If so, ensure it requires text input OR routes to fallback
3. The redesign flow should not have this issue (uses "I don't know" → undetermined)

**Files**:
- Check `AJNATIONALITYACT_PAGE` and `MINORSNATIONALITYACT_PAGE` for escape hatch options
- `test/conformance/improvements/redesign.test.js:299` (test definition)

### MIN-6: nationalitySubject is "applicant", should be "minor"
**Status**: Minor journey stores wrong subject value

The `/__conformance/case` endpoint returns:
```json
{"nationalitySubject":"applicant","nationalitySectionProvenance":"applicant-asserted"}
```

For a minor journey, `nationalitySubject` must be `"minor"`.

**Fix needed**: The submission builder must detect journey type and set subject accordingly:
```typescript
nationalitySubject: getAnswer(state, 'journeytype_radios_1') === 'Minor' ? 'minor' : 'applicant'
```

**Files**:
- `src/submission/build-record.ts` (line ~45, where nationalitySubject is set)
- `src/journey/journey.controller.ts` (/__conformance/case endpoint)

## Architecture Implemented

### New Pages (8)
1. `/naturalisation` — adult naturalisation certificate question
2. `/minorsnaturalisation` — minor naturalisation certificate question
3. `/placeofbirth` — adult place of birth
4. `/minorsplaceofbirth` — minor place of birth
5. `/dateofbirth` — adult date of birth (with conditional routing)
6. `/parentstatusatbirth` — conditional parental status for s.1(1) candidates
7. `/britishcitizen` — conditional British citizen question for s.11(1) candidates
8. `/cannot-use-this-service` — out-of-scope outcome page (MIN-9)

### Updated Pages (1)
- `/citizenshipsection` — now shows derived section with explanation and challenge link

### New Services
- `citizenship-derivation.service.ts` — deriveSection() implements the full decision tree
  - Helpers: categorizeCountry(), parseDateOfBirth()
  - Returns: { section, provenance, explanation }

### Integration Points
- Journey controller GET handler calls derivation for `/citizenshipsection`
- Submission builder sets provenance based on naturalisation answer
- `/__conformance/case` endpoint exposes nationalitySubject and provenance

## Next Steps

To complete Phase 5:

1. **NAT-1** (5 min): Remove old Act pages from registry or stub them
2. **NAT-4** (10 min): Debug harness challenge link detection
3. **NAT-7** (30 min): Implement GOV.UK country autocomplete
4. **MIN-4** (10 min): Check and fix escape hatch validation on old pages
5. **MIN-6** (2 min): Fix nationalitySubject logic in build-record.ts

**Estimated completion**: 1 hour for all 5 fixes

## Commits This Session

1. `feat(public-web): Phase 5 (partial) — minor journey improvements (MIN-1 to MIN-5)`
2. (Current work — not yet committed)

Phase 4 commit:
- `feat(public-web): Phase 4 — defect fixes (D1-D12)` — brought IMPROVEMENTS from 5/29 to 14/29
