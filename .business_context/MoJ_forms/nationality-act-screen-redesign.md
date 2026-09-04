Co# Redesign: `/ajnationalityact` — British Nationality Act section

A design proposal for the highest comprehension risk in the "Change your name by deed poll" service.
Scope is the MoJ Forms service being duplicated (see [journey-map.md](journey-map.md) §6). Design-led:
the legal mapping in §4 is **indicative only** and must be validated before build — see §3.

## 1. The screen today

`/ajnationalityact`, `page.multiplequestions`, reached by **every** journey — all three adult branches
and the minor journey — immediately after `/ajnationality`.

| Field | Type | Legend / label | Required |
|---|---|---|---|
| `ajnationalityact_radios_1` | radios | Please choose a section | yes |
| `ajnationalityact_text_1` | text | If none of the above apply (optional) | no |

The five options, verbatim, in the order the service presents them:

| Option | Hint text |
|---|---|
| **Section 1 (1)** | Applicant was born in the UK on or after 1 January 1983, or in a British dependent territory or a Commonwealth country on or after 21 May 2002, and at the time of their birth, their mother or father was either: a British citizen; or settled in the United Kingdom or the country where they were born. |
| **Section 11 (1)** | Applicant was born on or before 31 December 1982 in the UK, a British Dependent Territory or a Commonwealth Country, and is either: a British Citizen; or a citizen with the right to remain in the UK under the Immigration Act 1971 (as then in force). |
| **Section 37 (1)** | Applicant is a citizen of a British dependent territory or a Commonwealth Country. |
| **Section 6 (1)** | Applicant has a naturalisation certificate. When prompted to upload supporting documents a copy of the naturalisation certificate must be included. |
| **None of the above apply** | Enter below which section of the British Nationality Act 1981 applies. |

The page `<h1>` is "Applicant's nationality" — identical to the previous page's `<h1>`. Two consecutive
screens carry the same heading.

## 2. Why it needs redesigning

**It asks the applicant to perform a legal classification.** This is the only question in the service
that requires the user to interpret primary legislation and apply it to themselves. Everything else
asks for facts they know: their name, their address, their date of birth.

Nine specific problems:

1. **The task is misassigned.** Determining which section of the British Nationality Act 1981 confers
   someone's citizenship is a legal determination. The applicant is the worst-placed party to make it —
   they have the facts but not the framework. The service already holds the framework.

2. **Every fact needed is already collected, or trivially collectable.** Section 1(1) and 11(1) are
   distinguished almost entirely by **date of birth** against two thresholds (1 January 1983,
   21 May 2002) — and the service already collects date of birth in the minor journey. Place of birth
   is one extra question. See §4.

3. **The reading level is far above the GOV.UK target.** GOV.UK content guidance targets age 9. The
   Section 1(1) hint is a single 57-word sentence containing two date thresholds, three place
   categories, a nested "either/or", and the undefined term "settled". Section 11(1) cites a *second*
   statute — the Immigration Act 1971 — with the qualifier "as then in force", which requires knowing
   the 1971 Act's historic text.

4. **The options are not mutually exclusive.** Radios enforce a single choice, but a naturalised
   British citizen born in a Commonwealth country could plausibly read 6(1), 37(1) *and* 1(1) as
   applying. Nothing tells them which takes precedence. Two applicants with identical circumstances
   will answer differently.

5. **The option order is arbitrary** — 1(1), 11(1), 37(1), 6(1). Neither numerical nor by
   prevalence. A user scanning for "the lowest number that applies" or comparing against a document
   gets no help from the ordering.

6. **The "None of the above" escape hatch is broken.** Selecting it reveals a free-text field which is
   `required: false`. An applicant can select "None of the above apply", type nothing, and continue —
   producing a record with **no section at all**. And the field asks the applicant to name a section of
   the Act unaided, which is strictly harder than picking from the list they just rejected.

7. **No definitions, no examples, no help.** "Settled in the United Kingdom" is a term of art with a
   statutory meaning. It appears in a hint with no link, no expandable detail, no worked example.

8. **Failure is silent and downstream.** A wrong answer isn't a validation error — it's a plausible
   answer that is legally incorrect. It surfaces at casework, generating a request for further
   information, a delay, and rework. The cost lands on both the applicant and the caseworker.

9. **The heading is duplicated.** `/ajnationality` and `/ajnationalityact` share the `<h1>`
   "Applicant's nationality", so back-navigation and screen-reader page announcements are ambiguous.

### The accessibility case

This screen disproportionately excludes the people most likely to need it: applicants with lower
literacy or numeracy, applicants for whom English is a second language, applicants with cognitive
impairments or learning disabilities, and applicants under stress. It's also the point in the journey
where an assisted-digital user most needs a helper — and the helper cannot answer it either, because
it's a legal question about someone else's circumstances.

### What it costs

A user who cannot answer has three options: guess, abandon, or seek help. All three are bad. Guessing
generates downstream casework. Abandonment is invisible in the data (the service has no progress
indicator and no analytics on this specific field beyond page-level GA). Seeking help moves cost to
the phone line.

## 3. Prerequisite: policy validation

> ⚠️ **The derivation logic in §4 is a design proposal illustrating a pattern. It has not been
> validated against the British Nationality Act 1981 and must not be built as written.**

This document was produced from the captured HTML alone. No policy or legal source was consulted. The
mapping in §4 is reverse-engineered from the service's own hint text, which is itself a summary — so
any error in the hints is reproduced here.

**Secure a named policy owner before implementation.** The value of derivation is that it moves legal
determination from the applicant to the service; that only works if the service's rules are right. A
wrong derivation is worse than a wrong self-selection, because it is applied consistently at scale and
carries the service's authority.

### Questions for the policy owner

Ordered by how much they affect the design:

1. **Is the section actually needed on the application at all?** The strongest possible redesign
   deletes the screen. Who consumes this field, and for what — is it printed on the enrolled deed, used
   for eligibility, or recorded for statistics? If a caseworker re-derives it from the evidence anyway,
   the applicant should never be asked.
2. **Is the field legally required to be the *applicant's* declaration?** If the section must be
   asserted by the applicant rather than determined by the service, derivation is ruled out and the
   fallback design in §6 becomes the primary design.
3. **Precedence when multiple sections apply.** A naturalised citizen born in a Commonwealth country:
   6(1) or 37(1) or 1(1)? Is there a defined order of precedence, or is any applicable section
   acceptable?
4. **Is the hint text an accurate summary of each section?** Specifically: does s.1(1) require the
   parent to have been a British citizen *or* settled, at the time of birth, with no further
   conditions? Does s.11(1) turn on right of abode under the Immigration Act 1971 as at 1 January 1983?
5. **"Settled in the United Kingdom"** — what is the operative definition, and can it be reduced to a
   question a member of the public can answer about their parent's status decades ago?
6. **The 21 May 2002 threshold** applies to British dependent territories and Commonwealth countries in
   the s.1(1) hint. Is that correct, and does it apply to both categories equally?
7. **Which countries count** as a "British dependent territory" and a "Commonwealth country" for this
   purpose, and as at which date? A list is needed to build any place-of-birth question.
8. **What happens when the service cannot determine a section?** Is an application with an
   undetermined section acceptable for casework triage, or must a section be recorded before submission?
9. ~~**Is the section required for a minor?**~~ **RESOLVED (2026-08-04): the minor journey's nationality
   refers to the minor.** The shared screens are therefore mislabelled on that path — every hint says
   "Applicant" while the subject is the minor and the person answering is a parent. Handled separately in
   [minor-journey-nationality-redesign.md](minor-journey-nationality-redesign.md); the fix requires
   **forking these pages**, since minor-specific copy cannot live on shared `aj*` page objects. Factor
   that into any change here.

Until questions 1 and 2 are answered, treat the rest of this document as conditional.

## 4. Recommended approach: derive, don't ask

**Replace one legal question with two or three factual ones, and determine the section server-side.**

The applicant is asked only things they know from their own life and documents. The service applies the
legal rule. This inverts the current allocation of work, and it is the standard GOV.UK pattern for any
question where the user holds facts but not the framework.

### The insight

Read the four hints as a decision table rather than as prose, and the sections are distinguished almost
entirely by **date of birth** and **place of birth** — plus one status question:

| Section | Date of birth | Place of birth | Additional condition |
|---|---|---|---|
| **1(1)** | on or after 1 Jan 1983 | UK | parent was a British citizen or settled, at time of birth |
| **1(1)** | on or after 21 May 2002 | British dependent territory or Commonwealth country | parent was a British citizen or settled, at time of birth |
| **11(1)** | on or before 31 Dec 1982 | UK, British dependent territory or Commonwealth country | is a British citizen, or had right to remain under the Immigration Act 1971 |
| **37(1)** | any | — | is a citizen of a British dependent territory or Commonwealth country |
| **6(1)** | any | — | holds a naturalisation certificate |

Date of birth is **already collected** in the minor journey (`/minorsdateofbirthandstatus`). The adult
journey does not currently collect it — adding it is a single field, and a date of birth is standard on
an identity-adjacent application anyway.

### The replacement questions

Three screens, or one `multiplequestions` screen, in place of the current one:

**Q1 — Do you have a certificate of naturalisation or registration?**
Radio: Yes / No.
Asked first because it is the cleanest discriminator: it's a document the applicant either holds or
doesn't. Yes → section 6(1), and the existing requirement to upload the certificate is carried forward
into the supporting-documents guidance.

**Q2 — Where were you born?**
Not free text. A grouped select or an autocomplete over a **managed country list**, with the three
categories (UK / British overseas territory / Commonwealth country / elsewhere) derived from the
selection rather than presented to the user. The applicant answers "Nigeria", not "a Commonwealth
country" — they should never have to know which category their birthplace falls into.

**Q3 — Date of birth**
Standard `govukDateInput`. Reuse the minor journey's existing field for minors rather than asking twice.

**Q4 — conditional, only when Q2+Q3 imply s.1(1) or s.11(1):**
- For s.1(1) candidates: *"When you were born, was either of your parents a British citizen, or settled in the UK or in the country where you were born?"* — Yes / No / I don't know.
- For s.11(1) candidates: *"Are you a British citizen?"* — Yes / No / I don't know.

Q4 is the only question that retains real difficulty, and it is asked of a **subset** of applicants
rather than all of them. "I don't know" is a first-class answer — see §6.

### Worked examples

| Applicant | Q1 | Q2 | Q3 | Q4 | Derived |
|---|---|---|---|---|---|
| Born Manchester 1990, mother British | No | United Kingdom | 12/04/1990 | Yes | **s.1(1)** |
| Born Leeds 1975, British citizen | No | United Kingdom | 03/11/1975 | Yes | **s.11(1)** |
| Naturalised 2015, born Poland | **Yes** | — | — | — | **s.6(1)** |
| Born Jamaica 1968, Commonwealth citizen | No | Jamaica | 22/07/1968 | No | **s.37(1)** |
| Born Bermuda 2010, father settled | No | Bermuda | 09/09/2010 | Yes | **s.1(1)** |
| Born Kenya 1979, unsure of status | No | Kenya | 14/02/1979 | I don't know | **undetermined → §6** |

Note the fourth row: a "No" to the s.11(1) parent/citizenship question with a Commonwealth birthplace
falls through to s.37(1). The fall-through order matters and is exactly what needs policy sign-off
(§3, question 3).

### What the applicant sees at the end

Not nothing — a derived answer should be **shown and confirmable**, never silently assumed:

> **Your citizenship under the British Nationality Act 1981**
>
> Based on your answers, your application will record **section 1(1)** of the British Nationality
> Act 1981.
>
> You do not need to do anything else. We work this out from the answers you have given.
>
> [Details: How we worked this out ▸]

The expandable detail restates the applicant's own answers and the rule applied, in plain language. This
preserves transparency and gives an applicant who *does* know the law a way to spot an error — without
requiring the rest to engage with it at all.

## 5. Replacement screen specifications

Two viable shapes. Recommendation: **one page per question** (5.1), consistent with the service's
existing style — 15 of its 25 pages are `singlequestion`.

### 5.1 One question per page

```mermaid
flowchart TD
    NAT["/ajnationality<br/>Applicant's nationality<br/>(unchanged)"] --> Q1["/naturalisation<br/>Do you have a certificate of<br/>naturalisation or registration?"]
    Q1 -->|Yes| DERIVED
    Q1 -->|No| Q2["/placeofbirth<br/>Where were you born?"]
    Q2 --> Q3["/dateofbirth<br/>What is your date of birth?"]
    Q3 -->|"UK, on/after 1 Jan 1983<br/>or territory/Commonwealth<br/>on/after 21 May 2002"| Q4A["/parentstatusatbirth<br/>Was either parent a British<br/>citizen or settled?"]
    Q3 -->|"on/before 31 Dec 1982"| Q4B["/britishcitizen<br/>Are you a British citizen?"]
    Q3 -->|"elsewhere"| DERIVED
    Q4A --> DERIVED
    Q4B --> DERIVED
    DERIVED["/citizenshipsection<br/>Confirmation of derived section<br/>(read-only, expandable detail)"]
    DERIVED -->|"derivation succeeded"| NEXT["continue to<br/>supporting documents"]
    DERIVED -->|"undetermined → §6"| FALLBACK["/citizenshipsectionhelp<br/>Assisted fallback"]
    FALLBACK --> NEXT
```

Screen count: **3 minimum** (naturalised applicants: Q1 → confirmation), **5 maximum**. The current
design is 1 screen, so this trades screen count for cognitive load per screen — the correct trade. GOV.UK
service assessments consistently favour more, simpler pages over fewer, denser ones.

#### `/naturalisation` — Do you have a certificate of naturalisation or registration?

| Field | Type | Required |
|---|---|---|
| `naturalisation_radios_1` | radios | yes |

- Legend as `<h1>`: "Do you have a certificate of naturalisation or registration?"
- Hint: "This is a document issued by the Home Office confirming you became a British citizen. You will need to upload a copy of it later in this application."
- Options: **Yes** / **No** / **I'm not sure**

"I'm not sure" routes to Q2 and is recorded, so casework knows to check. Do not omit it — an applicant
who has a certificate but doesn't recognise the term will otherwise answer No.

#### `/placeofbirth` — Where were you born?

| Field | Type | Required |
|---|---|---|
| `placeofbirth_country_1` | country autocomplete | yes |

- Legend as `<h1>`: "Where were you born?"
- Hint: "Select the country. If the country's name has changed since you were born, select the name it has now."
- Component: **accessible autocomplete over a managed country list**, with a `<select>` fallback for
  no-JS. Use the GOV.UK country register as the source, not a hand-maintained list.
- The UK / British overseas territory / Commonwealth / other categorisation is applied **server-side**
  from the selection. Never shown to the user.

The "name has changed" hint matters: an applicant born in Southern Rhodesia, Ceylon or Burma needs to
know which entry to pick. The country list must include historic names as **synonyms** that resolve to
the current entry — this is a real data-modelling requirement, not a nicety.

#### `/dateofbirth` — What is your date of birth?

| Field | Type | Required |
|---|---|---|
| `dateofbirth_date_1` | date (`govukDateInput`) | yes |

- Legend as `<h1>`: "What is your date of birth?"
- Hint: "For example, 27 3 1982"
- Validation: required, valid date, not in the future, plausible upper age bound.

**Reuse, don't duplicate.** The minor journey already collects this at
`/minorsdateofbirthandstatus`. If this screen is added, that page's date field should be the single
source and this screen skipped for minors — and while there, the redundant self-declared
"Is the minor aged 16 or 17?" question should be derived from the date of birth rather than asked
(see [journey-map.md](journey-map.md) §7).

#### `/parentstatusatbirth` — conditional, s.1(1) candidates

| Field | Type | Required |
|---|---|---|
| `parentstatusatbirth_radios_1` | radios | yes |

- Legend as `<h1>`: "When you were born, was either of your parents a British citizen or settled in the UK?"
- Options: **Yes** / **No** / **I don't know**
- Below the radios, a `govukDetails` — "What 'settled' means":
  > Someone is 'settled' if they have permission to live in the UK permanently, with no time limit on
  > their stay. This includes indefinite leave to remain, settled status, and right of abode.
  > It does not include a visa with an expiry date.

This is the hardest remaining question and the one to usability-test first. The wording above is a
starting point, not a validated definition — see §3, question 5.

#### `/britishcitizen` — conditional, s.11(1) candidates

| Field | Type | Required |
|---|---|---|
| `britishcitizen_radios_1` | radios | yes |

- Legend as `<h1>`: "Are you a British citizen?"
- Options: **Yes** / **No** / **I don't know**

#### `/citizenshipsection` — confirmation

`page.content`, no input. Renders the derived section with an expandable explanation, as drafted at the
end of §4. Include a way to challenge it — a "This doesn't look right" link routing to §6 — so a
confidently-informed applicant is never trapped by a wrong derivation.

### 5.2 Alternative: single grouped page

One `page.multiplequestions` carrying naturalisation, place of birth, date of birth, with the
conditional question revealed by `govuk-radios__conditional`. Fewer round-trips, but the conditional
reveal depends on client-side logic driven by a date comparison — fragile without JavaScript, and the
service explicitly supports a no-JS path (`/journeytype` renders fine with `js-enabled` absent). If this
shape is chosen, the conditional question must still be a server round-trip.

## 6. When derivation fails

Derivation will not always succeed. Three failure modes, each needing a defined response.

| Mode | Cause | Response |
|---|---|---|
| **Ambiguous** | Facts satisfy more than one section and no precedence rule is defined | Apply the documented precedence order (§3 q3). If none exists, treat as undetermined. |
| **Undetermined** | Applicant answered "I don't know" to a conditional question | Assisted fallback, below |
| **Out of scope** | Place of birth outside UK / territories / Commonwealth, no naturalisation | Eligibility question, not a section question — see §7 |

### The assisted fallback

**Do not fall back to the current screen.** Falling back to "pick a section of the Act" reintroduces
exactly the problem being solved, for precisely the users least able to handle it.

Instead, `/citizenshipsectionhelp`:

> **We need to check your citizenship details**
>
> From your answers we cannot yet confirm which part of the British Nationality Act 1981 applies to you.
> This is common and does not mean there is a problem with your application.
>
> **What happens next**
>
> You can continue with your application now. When you upload your supporting documents, include
> anything that shows your citizenship — for example a passport, birth certificate or certificate of
> naturalisation. A caseworker will confirm the details for you.
>
> [Continue]

This is the key move: **an undetermined section must not block submission.** The applicant continues, the
case is flagged, and a caseworker — who has the framework, the evidence and the training — makes the
determination. That is the correct allocation of the work, and it is what the current design's broken
"None of the above" escape hatch is accidentally already doing, except silently and without telling
anyone.

Record on the case: `nationalitySection: null`, `nationalitySectionStatus: 'awaiting-caseworker'`, plus
the raw answers that produced the ambiguity, so the caseworker starts from what the applicant said
rather than from nothing.

### Provenance

Whatever the outcome, store **how** the section was arrived at, not just the value:

| Value | Meaning |
|---|---|
| `derived` | Determined by the service from the applicant's answers |
| `derived-confirmed` | Derived, and the applicant explicitly confirmed it |
| `applicant-asserted` | Applicant overrode or supplied it directly |
| `caseworker-determined` | Set by a caseworker after review |
| `awaiting-caseworker` | Undetermined at submission |

Provenance is what makes the derivation auditable. If the rule is later found wrong, provenance
identifies exactly which cases were affected. Without it, a rule change is unauditable — and given §3's
warning that the logic is unvalidated, assume the rule *will* change.

## 7. Open issues this redesign surfaces

Things the redesign exposes but does not itself resolve.

### The minor journey problem — resolved, and now a separate workstream

The minor journey passes through `/ajnationalityact`, where all five options are phrased about "the
applicant" — a term that journey never defines, with a parent doing the answering.

**Resolved (2026-08-04): the nationality refers to the minor.** So on the minor path these shared screens
are straightforwardly mislabelled, and the derivation inputs are the *minor's* place of birth plus
parental status at the minor's birth. Date of birth is already collected there; place of birth is not
collected anywhere in the service.

Two consequences for the work in this document:

1. **These pages must be forked.** `/ajnationality` and `/ajnationalityact` are single page objects shared
   by all four journeys (identical component UUIDs across four captures). Minor-specific copy is
   impossible without splitting them into `aj*` and `minors*` variants. Any redesign here should assume
   the fork happens.
2. **The minor derivation is simpler than the adult one** and could ship first as a smaller proving
   ground: s.11(1) is unreachable for a child and the s.1(1) date thresholds are always satisfied, so it
   reduces to two questions. If a phased rollout is wanted, the minor path is the lower-risk place to
   start.

Full analysis, replacement copy and a historic-record audit:
[minor-journey-nationality-redesign.md](minor-journey-nationality-redesign.md).

### Eligibility versus classification

`/ajnationality` offers exactly three options — British citizen, British dependent territories citizen,
Commonwealth citizen — with **no "none of these"**. So the service already refuses anyone outside those
categories, silently, one screen earlier: they simply cannot proceed.

That means the eligibility gate is real but invisible. A redesign should make it explicit — a proper
"you may not be able to use this service" outcome with a route to guidance — rather than leaving people
stuck on a radio list that doesn't describe them. This is arguably a more urgent fix than the section
screen itself, since it fails users completely rather than merely confusing them.

### Heading duplication

`/ajnationality` and `/ajnationalityact` share the `<h1>` "Applicant's nationality". Under this
redesign the second heading disappears anyway, but if the screen is kept in any form, the headings must
differ.

### Two overlapping fields on the current screen

The `ajnationalityact_text_1` free-text field is `required: false` while its parent radio option
("None of the above apply") is a valid selection — so a submission can carry a section of literally
nothing. Whatever else changes, that combination is a data-integrity defect and should be fixed even in
a minimal-change scenario: either make the text field conditionally required, or remove the escape hatch
and replace it with the §6 fallback.

## 8. Alternatives considered

Briefly, and why they were not recommended.

| Alternative | Why not |
|---|---|
| **Keep self-selection, improve the copy** | Cheapest, and worth doing as an interim. But it does not change who performs the legal classification — it just makes an inappropriate task slightly more legible. Ceiling on how good it can get is low. |
| **Guided branching questions, applicant still picks** | Walks the applicant through the decision tree but has them select the section at the end. Better than today, but if the service can walk the tree it can also evaluate it — asking the applicant to state the conclusion is theatre. |
| **Move determination entirely to casework, remove the screen** | Arguably the *best* option and the one to pursue if §3 question 1 reveals nobody needs the field at submission. Not recommended as the primary proposal only because it depends on a policy answer this document cannot supply. If the answer is favourable, prefer this over §4. |
| **Ask for a document and extract the section from it** | Naturalisation certificates state the section; birth certificates do not. Only helps one of four cases, and adds OCR/manual-review cost. |

Note the third row honestly: **deleting the screen may beat redesigning it.** §4 is the best design that
does not require a policy decision. If a policy owner confirms the field isn't needed from the applicant,
delete rather than derive.

## 9. What to validate before building

In order.

1. **Policy sign-off on §3** — questions 1 and 2 are blocking. Everything else in this document is
   conditional on them.
2. **Analytics on the current screen.** The service has GA4 (`G-H2X4P7GXNR`) and GTM. Before redesigning,
   measure: distribution of the five options, how often "None of the above" is selected, how often its
   text field is left empty, drop-off rate at this page versus adjacent pages, and time-on-page. If
   "None of the above" is being selected frequently with an empty text field, that alone justifies the
   work — and quantifies it.
3. **Casework data.** How often is a submitted section wrong or queried? This is the downstream cost the
   redesign is meant to remove, and it is the number that makes the business case.
4. **Usability-test the parent-status question** (`/parentstatusatbirth`). It is the hardest surviving
   question and the most likely to fail. Test with applicants born before 1983 and with applicants born
   abroad.
5. **Country list decisions.** Source register, historic-name synonyms, and the UK / overseas territory /
   Commonwealth categorisation as at which date.
6. **Accessibility review of the autocomplete.** Country autocompletes are a known screen-reader risk.
   The `<select>` no-JS fallback must be tested, not assumed.

### Success measures

| Measure | Now | Target |
|---|---|---|
| Applicants who must interpret legislation | 100% | 0% |
| Hardest question asked of | all applicants | s.1(1)/s.11(1) candidates only |
| Submissions with no section recorded | possible, silently | impossible |
| Undetermined cases | invisible | explicit, flagged, unblocked |
| Screens in this step | 1 dense | 3–5 simple |

The first row is the point of the whole exercise.

## 9a. Acceptance criteria

Machine-readable summary of what a rebuild must satisfy. IDs are **stable and consumed by the
conformance harness** ([conformance-harness-plan.md](conformance-harness-plan.md)) —
`test/conformance/improvements/redesign.test.js` asserts each. Do not renumber; append as NAT-9 onward.

These assert **structure, not legal correctness** — that a section is derived, shown and recorded with
provenance, not that a given date/place combination yields the right section. Encoding the latter before
the §3 policy sign-off would bake in unreviewed legal logic.

| ID | Acceptance criterion | Source |
|---|---|---|
| NAT-1 | No applicant-facing screen asks the user to select a British Nationality Act section unaided | §2, §4 |
| NAT-2 | The derived section is displayed to the applicant before submission | §4 |
| NAT-3 | An expandable "how we worked this out" explanation accompanies the derived section | §4 |
| NAT-4 | The applicant can challenge a derived section and reach the assisted fallback | §5.1, §6 |
| NAT-5 | Provenance is recorded from the fixed vocabulary (`derived`, `derived-confirmed`, `applicant-asserted`, `caseworker-determined`, `awaiting-caseworker`) | §6 |
| NAT-6 | An undetermined section does **not** block submission — the applicant reaches the end | §6 |
| NAT-7 | Place of birth is collected from a managed country list, not free text | §5.1 |
| NAT-8 | "I don't know" is an available answer on every conditional citizenship question | §5.1, §6 |

## 10. Summary

The current screen asks members of the public to classify themselves under the British Nationality Act
1981 — using a 57-word single-sentence hint, non-exclusive options in arbitrary order, a second statute cited "as then in
force", and an escape hatch that permits submitting nothing at all.

Almost every fact needed to determine the section is already collected or is one simple question away.
The recommendation is to ask two or three factual questions the applicant can actually answer, derive the
section server-side, show the result with a plain-language explanation, and let anyone the service cannot
place continue to submission with the determination deferred to a caseworker.

Two caveats, both important. The legal mapping in §4 is unvalidated and must not be built as written
(§3). And if a policy owner confirms the section isn't needed from the applicant at all, **deleting the
screen beats deriving it** (§8).
