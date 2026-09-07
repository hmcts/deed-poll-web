# Redesign: nationality in the minor journey — whose citizenship is it?

Addresses the "minor journey problem" raised in
[nationality-act-screen-redesign.md](nationality-act-screen-redesign.md) §7. Scope is the MoJ Forms
service being duplicated (see [journey-map.md](journey-map.md) §5).

> ✅ **Resolved (2026-08-04): the nationality refers to the MINOR.** Confirmed by the service team — see
> §3. This turns the suspected ambiguity into a **confirmed mislabelling defect**: the screens ask about
> the minor but every hint says "Applicant", in a journey where the person answering is a parent.
>
> Two fixes are now unblocked and copy-only — relabel the screens (§4.1) and add the missing citizenship
> evidence (§4.3). The derivation rules (§4.2) still need legal validation. The option of deleting the
> screens (§5) is **closed**.

## 1. What the minor journey does today

Two screens are shared verbatim with the adult journey, reached immediately after
`/minorsdateofbirthandstatus`:

| Slug | `<h1>` | Field | Options / label |
|---|---|---|---|
| `/ajnationality` | Applicant's nationality | `ajnationality_radios_1` (radios, required) | British citizen · British dependent territories citizen · Commonwealth citizen |
| `/ajnationalityact` | Applicant's nationality | `ajnationalityact_radios_1` (radios, required) | Section 1 (1) · Section 11 (1) · Section 37 (1) · Section 6 (1) · None of the above apply |
| | | `ajnationalityact_text_1` (text, **optional**) | If none of the above apply (optional) |

Both slugs carry the `aj` — "adult journey" — prefix. Both are the *same page objects* used by all three
adult branches: four captures each, identical component UUIDs. Nothing about either screen was
authored for the minor case.

All four Act-section hints are phrased about **"Applicant"**:

> *Applicant was born in the UK on or after 1 January 1983…*
> *Applicant was born on or before 31 December 1982…*
> *Applicant is a citizen of a British dependent territory or a Commonwealth Country.*
> *Applicant has a naturalisation certificate…*

The word "applicant" appears nowhere else in the entire minor journey — not on `/parentsdetails`, not on
any `minors*` page, not in the minor declaration. It appears only on these two reused screens and in one
line of the minor supporting-documents page ("Upload the applicant's supporting documents on the next
page").

## 2. The problem: "applicant" is undefined in the minor journey

In the adult journey "the applicant" is unambiguous — it's the person whose name is changing, and
`/ajyourself` establishes explicitly whether that's the submitter or someone they're acting for.

**The minor journey never establishes who "the applicant" is.** There is no `/ajyourself` equivalent. It
opens on `/parentsdetails` — "Name of person with parental responsibility", hinted "Enter the name of the
person submitting the application" — and proceeds directly to the minor's details. Two people are in
play throughout, and the journey names them precisely everywhere *except* these two screens:

| Screen | Whose data | Naming |
|---|---|---|
| `/parentsdetails` | parent | "Forenames", "your relationship to the minor", "Address" |
| `/additionalparentdetails` | second parent | "Additional parent or guardian's forenames" |
| `/minorsnewname` | minor | "Minor's new forenames" |
| `/minorsoldname` | minor | "Minor's old forenames" |
| `/minorsmaritalstatus` | minor | "Minor's marital status" |
| `/minorsdateofbirthandstatus` | minor | "Minor's age", "Minor's date of birth" |
| **`/ajnationality`** | **?** | **"Applicant's nationality"** |
| **`/ajnationalityact`** | **?** | **"Applicant"** |
| `/onbehalfofminordeclaration` | minor (by parent) | "on behalf of the minor" |

Every other screen in the journey uses "Minor's…" or "parent or guardian's…". These two use a term the
journey never defines.

### The evidence says it is being answered about the parent

Four independent signals, all pointing the same way:

**1. Position in the journey.** The nationality screens sit directly after six screens of the minor's
details. A user in that context reasonably reads "Applicant" as *"me, the person applying"* — the parent.
The preceding screen is literally "Is the minor aged 16 or 17?", so the switch from "Minor's…" to
"Applicant's…" reads as a deliberate change of subject.

**2. The hints are impossible to answer about a minor.** Section 11(1) covers people born **on or before
31 December 1982** — by definition never a minor in 2026, and the service caps the minor's age at 17
(`validation: {maximum: "17"}`). Section 6(1) requires a naturalisation certificate, which a child
rarely holds in their own right. So two of four options can only sensibly apply to an adult, and a user
trying to read them as being about their child will conclude the questions must be about themselves.

**3. The minor journey never collects citizenship evidence for the minor.** This is the strongest signal.
Compare the two supporting-documents pages:

| | Adult page (`/ajuploadsupportinginfo`) | Minor page (`/supporting-documents-…-minor`) |
|---|---|---|
| Citizenship evidence | **Yes** — "evidence that the applicant is a British, Commonwealth or British dependent territories citizen… birth certificate, an in date and valid passport or your certificate of naturalisation" | **No such item** |
| Mentions "citizen" | 3 times | **0 times** |
| Mentions "naturalisation" | 3 times | **0 times** |
| Mentions "passport" | 3 times | **0 times** |

The minor page asks only for a birth certificate, adoption documents, a family court order, and
parent-status documents. **A minor application asserts a citizenship section but is never asked to
evidence it for anybody.** Meanwhile `/ajnationalityact`'s Section 6(1) hint promises "When prompted to
upload supporting documents a copy of the naturalisation certificate must be included" — and on the
minor path, that prompt never comes. The service makes a promise it does not keep.

**4. The captured session confirms it in practice.** The saved minor CYA shows a real completed session:
minor's date of birth **01 February 2010** (age 15), and `Please choose a section` = **Section 1 (1)**.
Section 1(1) requires birth in the UK on or after 1 January 1983 — which is true of both a 15-year-old
and the parent, so it happens to be consistent either way. But row 18 reads "Applicant's nationality =
British citizen" sandwiched between the minor's date of birth (row 17) and the minor's declaration
(row 21), with no indication of whose citizenship it is. **The stored record is ambiguous.** A caseworker
reading it cannot tell which person was assessed, and neither can a data migration.

### Why it matters

1. **The field may be legally wrong on every minor application.** If the section is meant to be the
   minor's and users are answering about themselves, every minor record is wrong — silently, plausibly,
   consistently.
2. **Nobody can detect it after the fact.** There is no provenance, no subject marker. The answer is a
   bare section number attached to a case with two people in it.
3. **A wrong section cannot be corrected from the evidence**, because the evidence to check it against
   was never requested (signal 3).
4. **Two users with identical circumstances will answer differently** depending on how they read
   "applicant" — so the field isn't even consistently wrong.
5. **The `required: false` escape hatch makes it worse.** As in the adult journey, an applicant can
   select "None of the above apply", type nothing, and submit — producing a minor record with no section
   at all. See [nationality-act-screen-redesign.md](nationality-act-screen-redesign.md) §2, problem 6.

### The compounding factor

`/ajnationality` offers three options and **no "none of these"**. On the minor path this is sharper than
on the adult path: if the question *is* about the minor, a child who is not yet a citizen of any of the
three categories — a common situation for children born abroad to non-British parents, or mid-application
for registration — cannot be described at all, and the parent must either misrepresent the child or
abandon. If the question is about the parent, a non-citizen parent with a British child hits the same
wall despite the child being straightforwardly eligible.

Either reading produces a hard stop for a real, non-exotic family situation.

## 3. Resolved: the nationality is the minor's

> ✅ **Confirmed by the service team (2026-08-04): the nationality and Act section refer to the
> MINOR, not the parent.**

This resolves the blocking question and settles the design direction. Three consequences follow
immediately:

**1. The screens are mislabelled, and the defect is confirmed rather than suspected.** The subject is the
minor, but every hint says "Applicant" in a journey where that word is undefined and the preceding six
screens are about the minor while the submitter is a parent. §2's four signals now describe a **known
mislabelling**, not an ambiguity to investigate. §4.1 is a confirmed bug fix.

**2. The evidence gap is confirmed as a gap.** Since the minor's citizenship is what's recorded, the
minor supporting-documents page requesting **no** citizenship evidence — zero mentions of "citizen",
"naturalisation" or "passport" — is an oversight, not a signal that the field is unnecessary. §4.3 moves
from "worth adding" to **required**: the service records an assertion about the minor's citizenship and
asks for nothing to support it.

**3. Deleting the screens (§5) is off the table.** That option rested on the possibility that the field
wasn't needed for minors. It is needed, about the minor. §5 is retained below only as a record of an
option now closed.

### What remains open

Resolving the subject does not validate the legal mapping. The derivation rules in §4.2 are still
**indicative only** — reverse-engineered from the service's own hint text, which is itself a summary.
Still needed before build:

1. **Precedence when multiple sections apply.** A naturalised minor born in a Commonwealth country:
   s.6(1) or s.37(1) or s.1(1)? The fall-through order in §4.2's table is a proposal, not a rule.
2. **Is the hint text an accurate summary of each section** as it applies to a child? Specifically, does
   s.1(1) turn solely on the parent having been a British citizen *or* settled at the time of the
   minor's birth?
3. **"Settled in the UK"** — the operative definition, and whether it can be reduced to a question a
   parent can answer about their own status at their child's birth.
4. **Which countries count** as a British overseas territory and a Commonwealth country for this
   purpose, and as at which date. Needed to build the place-of-birth question at all.
5. **Whose citizenship for a minor whose parents differ?** If one parent is British and the other is
   not, s.1(1) is satisfied by either — but does the deed record which?
6. **Married minors.** `/minorsmaritalstatus` = Yes routes into the adult journey, where the same
   questions are asked about "the applicant" — who is then the minor themselves. Worth confirming the
   subject stays the minor across that transition, since it is the one place the two journeys meet.
7. **Historic records.** Existing minor applications were collected under the mislabelled screens. Given
   the subject is now known to be the minor, any record where the parent answered about themselves is
   wrong. See §7.

Items 1–4 gate §4.2 (derivation). None of them gate §4.1 or §4.3, which are copy-only and should
proceed now.

## 4. Recommended approach

**Name the minor as the subject, add the missing evidence, and derive rather than classify.**

Now confirmed by §3: the subject is the minor. §4.1 and §4.3 are bug fixes that can proceed
immediately; §4.2 awaits the legal mapping.

Three changes, in priority order. The first two are copy-only and unblocked — ship them without waiting
for the legal review.

### 4.1 Name the minor as the subject — ship immediately

Every screen in the minor journey names its subject except these two. With the subject now confirmed,
this is a straightforward defect fix. Full replacement copy:

#### Nationality screen

| | Current | Replace with |
|---|---|---|
| `<h1>` / legend | Applicant's nationality | **What is the minor's nationality?** |
| Options | British citizen · British dependent territories citizen · Commonwealth citizen | *(unchanged wording, but see §4.4 on the missing "none of these")* |

#### Act section screen

| | Current | Replace with |
|---|---|---|
| `<h1>` | Applicant's nationality | **The minor's citizenship under the British Nationality Act 1981** |
| Legend | Please choose a section | **Which section of the British Nationality Act 1981 applies to the minor?** |
| s.1(1) hint | *Applicant was born in the UK on or after 1 January 1983, or in a British dependent territory or a Commonwealth country on or after 21 May 2002, and at the time of their birth, their mother or father was either: a British citizen; or settled in the United Kingdom or the country where they were born.* | **The minor was born in the UK, a British overseas territory or a Commonwealth country, and when the minor was born, at least one of their parents was either a British citizen, or settled in the UK or in the country where the minor was born.** |
| s.11(1) hint | *Applicant was born on or before 31 December 1982…* | **Remove this option** — it requires birth on or before 31 December 1982 and cannot apply to a minor. |
| s.37(1) hint | *Applicant is a citizen of a British dependent territory or a Commonwealth Country.* | **The minor is a citizen of a British overseas territory or a Commonwealth country.** |
| s.6(1) hint | *Applicant has a naturalisation certificate. When prompted to upload supporting documents a copy of the naturalisation certificate must be included.* | **The minor has a certificate of naturalisation or registration. You will need to upload a copy of it when you upload your supporting documents.** |
| Escape hatch | None of the above apply → optional free text | **Replace with "I don't know"** routing to the §6 fallback — never an optional free-text box (see below) |

Note the s.1(1) rewrite drops the two date thresholds entirely. They are **always satisfied for a
minor** (1 January 1983 and 21 May 2002 are both long past), so stating them adds only noise — a parent
should not have to check their child's birth date against a 1983 threshold. This alone removes most of
the reading burden from the hardest hint, and it is available without any derivation work.

Three further points:

**Fix the broken escape hatch at the same time.** Today "None of the above apply" pairs with an
`required: false` text field, so a minor record can be submitted with **no section at all**. Replace it
with "I don't know", which routes to the §6 fallback and is recorded honestly. This is a data-integrity
fix, not a copy change, and should not wait for §4.2.

**This also resolves the duplicate-`<h1>` defect** flagged in [journey-map.md](journey-map.md) §7 — the
two consecutive screens currently share the heading "Applicant's nationality".

**Because the pages are shared with the adult journey, this requires forking them.** In MoJ Forms these
are the same page objects (identical component UUIDs across four captures), so minor-specific copy means
new pages — `/minorsnationality` and `/minorsnationalityact` — leaving the `aj*` pages for the adult
branches. Two audiences, two sets of copy. This is the right structure regardless, and it also renames
the slugs into the journey's own `minors*` convention.

What this does **not** fix: records already collected (§7), the missing evidence (§4.3), or the
underlying problem that a parent is still being asked to classify their child under primary legislation
(§4.2).

### 4.2 Derive the section instead of asking

Apply the pattern from
[nationality-act-screen-redesign.md](nationality-act-screen-redesign.md) §4, with one significant
advantage: **for a minor, the derivation is much simpler.**

Because the minor is by definition aged 0–17, they were born on or after 2008 or so. That means:

- **Section 11(1) is unreachable** (requires birth on or before 31 December 1982) — drop it.
- **The s.1(1) date thresholds are always satisfied** (1 January 1983 and 21 May 2002 both long past) —
  no date comparison needed.
- What remains is **place of birth** and **parental status at birth**, plus the naturalisation check.

So the minor derivation collapses to a two-question decision:

| Q1: Does the minor have a certificate of naturalisation or registration? | Q2: Where was the minor born? | Q3: At the minor's birth, was either parent a British citizen or settled there? | Derived |
|---|---|---|---|
| Yes | — | — | **s.6(1)** |
| No | UK / British overseas territory / Commonwealth | Yes | **s.1(1)** |
| No | British overseas territory / Commonwealth | No | **s.37(1)** |
| No | UK | No | **undetermined → fallback** |
| No | elsewhere | — | **eligibility question → §4.4** |
| No | any | I don't know | **undetermined → fallback** |

Q3 is the only hard question, and here the minor journey has a real advantage over the adult journey:
**the person answering is usually the parent in question.** "When your child was born, were you or the
other parent a British citizen or settled in the UK?" is a question about the respondent's own status at
a date they remember well — far more answerable than the adult journey's version, which asks a
50-year-old about their parents' status in 1975.

`/parentsdetails` already captures the relationship ("mother", "father", "guardian"), so the wording can
adapt: a guardian gets "was either of the minor's parents…" rather than "were you…".

**Q2, place of birth, is a genuinely new field** — place of birth is collected nowhere in the service
today (verified across all 57 captures). It needs the same managed country list, historic-name synonyms
and accessible autocomplete described in the adult document §5.1.

**Q3 does double duty.** The minor supporting-documents page already conditions requirements on the
parent's circumstances ("if you are widowed…", "if you are divorced…") without ever asking. Capturing
parent status at birth starts closing that gap.

### 4.3 Fix the evidence gap — ship immediately

**Now a confirmed defect.** The service records an assertion about the *minor's* citizenship and asks for
nothing to substantiate it: the minor supporting-documents page mentions "citizen", "naturalisation" and
"passport" zero times, against three each on the adult page. With the subject confirmed as the minor,
that is an unambiguous oversight.

Add to `/supporting-documents-if-applying-to-change-the-name-of-a-minor`, in the **Supporting documents**
list:

> - evidence that the minor is a British citizen, a citizen of a British overseas territory, or a
>   Commonwealth citizen. This could be the minor's birth certificate (which you are asked for above),
>   the minor's in-date passport, or the minor's certificate of naturalisation or registration. Driving
>   licences will not be accepted.

Wording deliberately parallels the adult page's equivalent item, including its "driving licences will not
be accepted" exclusion, so the two journeys are consistent.

For a UK-born minor this is close to a no-op — the birth certificate is already requested — which is
itself a useful signal: for the common case the service already holds what it needs, reinforcing the
derivation argument in §4.2. The addition matters for minors born abroad and naturalised minors.

It also makes good on a promise the service currently breaks: the s.6(1) hint states "When prompted to
upload supporting documents a copy of the naturalisation certificate must be included", and on the minor
path that prompt never comes.

### 4.4 Handle the out-of-scope case honestly

If the minor's place of birth is outside the UK, British overseas territories and the Commonwealth, and
they hold no naturalisation certificate, the current service simply traps them: `/ajnationality` offers no
option that describes the child.

Replace the trap with an explicit outcome — a "you may not be able to use this service" page stating the
eligibility rule plainly and linking to guidance, rather than a radio list that cannot be answered
truthfully. This is a service-wide fix (the adult journey has the same trap) but it bites harder here,
because the parent is being asked to misdescribe their child in order to proceed.

## 5. Closed option: deleting the screens

**No longer available.** This section is retained as a record of the option and why it closed.

Before §3 was resolved, deleting `/ajnationality` and `/ajnationalityact` from the minor journey was the
cheapest candidate fix. The argument rested on the service's own behaviour implying the field wasn't
needed for minors — chiefly that **no citizenship evidence is requested for a minor** (§2 signal 3), plus
the reused `aj*` page objects, the adult-phrased hints, and two of four options being unreachable for a
child.

That argument is now inverted. The nationality *is* the minor's, so the missing evidence is a gap to fill
(§4.3), not a signal that the field is surplus. The screens stay; they get fixed.

One observation survives the closure and is worth carrying forward: **the minor's birth certificate is
already collected**, and for a UK-born minor it establishes nationality more reliably than a
self-selected section number. That is an argument for derivation (§4.2), not deletion.

## 6. Recommended sequence

With the subject confirmed, the sequencing simplifies: two copy-only fixes ship now, two changes wait on
the legal review.

```mermaid
flowchart TD
    R["§3 RESOLVED<br/>nationality = the minor's"] --> S1["§4.1 — Fork pages, relabel to 'minor',<br/>drop s.11(1), simplify s.1(1) hint,<br/>replace broken escape hatch"]
    R --> S2["§4.3 — Add minor citizenship<br/>evidence to supporting-<br/>documents page"]
    S1 --> AUDIT["§7 — Audit existing minor<br/>records; add nationalitySubject"]
    S2 --> AUDIT
    R --> LEGAL["Legal review:<br/>§3 items 1–4<br/>precedence, hint accuracy,<br/>'settled', country list"]
    LEGAL --> S3["§4.2 — Add minor's place of birth,<br/>derive the section"]
    S3 --> S4["§4.4 — Explicit<br/>out-of-scope outcome"]
    classDef now fill:#e8f4ea,stroke:#00703c,stroke-width:2px
    classDef wait fill:#fff7bf,stroke:#946c00,stroke-width:2px
    classDef done fill:#dbe9f6,stroke:#1d70b8,stroke-width:2px
    class S1,S2 now
    class LEGAL,S3,S4 wait
    class R done
```

| Step | Change | Effort | Blocked by |
|---|---|---|---|
| **1** | §4.1 — fork the two pages, relabel to the minor, drop s.11(1), simplify the s.1(1) hint, replace the broken escape hatch with "I don't know" | Low, mostly copy | **nothing — ship now** |
| **2** | §4.3 — add minor citizenship evidence to the supporting-documents page | Low, copy-only | **nothing — ship now** |
| **3** | §7 — add `nationalitySubject` to the data model; audit existing minor records | Low–medium | nothing |
| **4** | §4.2 — collect the minor's place of birth; derive the section | Medium — new field, country register, rules | legal review (§3 items 1–4) |
| **5** | §4.4 — explicit out-of-scope outcome | Low–medium | eligibility policy |

Steps 1 and 2 are the confirmed-defect fixes. They remove the mislabelling, delete a dead option, cut the
hardest hint roughly in half, close the "no section recorded" hole, and make good on the naturalisation
promise — without touching routing or waiting on anyone. Do them first.

## 7. Data model

Whatever the outcome, the stored record must name its subject. The current model cannot.

| Field | Purpose |
|---|---|
| `nationalitySubject` | `'minor'` \| `'parent'` — **who the citizenship answers describe.** Non-optional. |
| `nationality` | The citizenship category |
| `nationalitySection` | The Act section, or `null` |
| `nationalitySectionProvenance` | `derived` \| `derived-confirmed` \| `applicant-asserted` \| `caseworker-determined` \| `awaiting-caseworker` |
| `placeOfBirth` | Country code of the subject's birth, from the managed register |
| `parentStatusAtBirth` | `yes` \| `no` \| `unknown` — for s.1(1) determination |

`nationalitySubject` is the field whose absence caused this whole problem. On the minor journey it is now
always `'minor'` — but store it explicitly rather than implying it from the journey type. A field that is
currently constant is cheap; reconstructing intent later is not, as §7's audit problem demonstrates.

Provenance values match the adult document
([nationality-act-screen-redesign.md](nationality-act-screen-redesign.md) §6) — use one shared vocabulary
across both journeys.

### Existing records — now a known problem, not a hypothetical

With the subject confirmed as the minor, **every historic minor record where the parent answered about
themselves is wrong.** The screens said "Applicant" while meaning the minor, so this is not a remote
possibility — §2's four signals argue it is the likely default reading.

The records carry no subject marker, so they cannot be repaired from the stored data alone. But they are
not entirely opaque either — the minor's date of birth **is** stored, which gives a usable detection
heuristic:

| Stored section | Minor's DOB implies | Verdict |
|---|---|---|
| **s.11(1)** | requires birth on or before 31 Dec 1982 | **Definitively wrong** — impossible for a minor. Answered about the parent. |
| **s.6(1)** | minor holds a naturalisation certificate | Suspect — rare for a child; check whether one was uploaded. It won't have been requested. |
| **s.1(1)** or **s.37(1)** | plausible for a minor | Indeterminate — consistent with either subject. |
| empty (via the broken escape hatch) | — | No section recorded at all. |

**Any minor record carrying s.11(1) is proof the question was answered about the parent.** That makes it
both a correction list and a measurement: the s.11(1) rate across historic minor cases is a lower bound on
how often the mislabelling changed the answer. Run that query early — it sizes the problem and, per §9,
supplies the evidence for the fix.

Recommended handling:

1. Query the s.11(1) rate on minor cases. It quantifies the defect and cannot be argued with.
2. Set `nationalitySubject: 'unknown'` on all pre-fix minor records — do not backfill `'minor'`, which
   would assert something not known to be true.
3. For records where the section is impossible or unevidenced, re-derive at casework from the birth
   certificate already on file. For UK-born minors this is usually straightforward.
4. Decide with policy whether already-enrolled deeds carrying a wrong section need any action, or whether
   the correction is forward-only. That is a legal question about issued deeds, outside this document's
   scope, but it should be asked explicitly rather than defaulted.

## 8. Also worth fixing while in this area

Two adjacent defects in the same part of the minor journey, both from
[journey-map.md](journey-map.md) §7.

### Derive "Is the minor aged 16 or 17?" from the date of birth

`/minorsdateofbirthandstatus` asks three overlapping age questions on one screen: age in years, date of
birth, **and** "Is the minor aged 16 or 17?". The third is fully derivable from the second, and the first
is derivable too. Only the age field carries validation (`maximum: "17"`).

The 16-or-17 answer gates a conditional screen (`/minorsconsentletter`, the minor's own letter of
consent), so a wrong answer skips a legally significant step. Self-declaring a fact the service can
compute is an avoidable failure mode — derive it, and keep the date of birth as the single source. The
captured session shows a minor born 01 February 2010, age 15, "16 or 17" = No: consistent, but only
because the user answered all three consistently.

This matters for the nationality work too: derivation in §4.2 depends on the date of birth being reliable.

### The unasked consent question

The minor supporting-documents page says: *"if one person with parental responsibility has not provided
consent, you must include a court order from your local family court"*. But `/additionalparentdetails`
collects only the second person's **name and relationship** — it never asks whether they consent.

So the service states a documentary requirement conditioned on a fact it doesn't capture. Add the
question — "Has [second parent] agreed to the name change?" — and make the court-order requirement
conditional on the answer, rather than leaving the applicant to self-diagnose from a bullet point.

## 9. What to do next

The subject question is answered, so this is now a work list rather than a research list.

**Immediately, no dependencies:**

1. **Query the s.11(1) rate on historic minor cases.** Any minor record carrying s.11(1) is definitive
   proof the question was answered about the parent (§7). This single query both sizes the defect and
   justifies the fix — do it first because it is cheap and unarguable.
2. **Ship §4.1 and §4.3.** Relabel to the minor, drop the impossible s.11(1) option, simplify the s.1(1)
   hint by removing the always-satisfied date thresholds, replace the broken escape hatch, add the
   citizenship evidence item. Copy-only, no routing changes.

**Commission in parallel:**

3. **Legal review of §3 items 1–4** — precedence between sections, hint accuracy as applied to a child,
   the operative definition of "settled", and the country categorisation with its effective date. This
   gates §4.2 and nothing else.
4. **Ask caseworkers how they read the field today** on minor cases. Now framed differently: not "what
   was intended" (that's settled) but "have you been reading it as the parent's, and have wrong values
   been reaching enrolled deeds?"

**Then:**

5. **Usability-test the relabelled screens with parents.** The key question: after relabelling to "the
   minor", do parents *still* answer about themselves? Relabelling is necessary but may not be sufficient
   — six preceding screens about the minor followed by a legal question creates a strong pull toward
   "this one must be about me". If testing shows the pull persists, that is the argument for going
   straight to §4.2 rather than treating §4.1 as the fix.
6. **Country register decisions** for the place-of-birth field: source register, historic-name synonyms,
   accessible autocomplete with a `<select>` fallback.
7. **Decide the position on already-enrolled deeds** carrying a wrong section (§7 item 4).

### Success measures

| Measure | Now | Target |
|---|---|---|
| Whose citizenship the screens name | nobody ("Applicant") | the minor, explicitly |
| Whose citizenship the data records | not stored | `nationalitySubject: 'minor'` |
| Act options shown that can apply to a minor | 2 of 4 | 3 of 3 (s.11(1) removed) |
| Words in the hardest hint | 57, one sentence | ~40, no date thresholds |
| Citizenship evidence requested for the minor | none | requested |
| Minor records with no section recorded | possible, silently | impossible |
| Historic records with a known-impossible section | unknown | measured, then corrected |

## 9a. Acceptance criteria

Machine-readable summary. IDs are **stable and consumed by the conformance harness**
([conformance-harness-plan.md](conformance-harness-plan.md)) —
`test/conformance/improvements/redesign.test.js` asserts each. Do not renumber; append as MIN-9 onward.

MIN-1 to MIN-5 are the copy-only fixes from §4.1 and §4.3, shippable now. MIN-6 to MIN-8 depend on the
legal review (§3) and on derivation being built (§4.2).

| ID | Acceptance criterion | Source |
|---|---|---|
| MIN-1 | On the minor path, nationality screens name the **minor** as subject; the word "applicant" does not appear | §4.1 |
| MIN-2 | Section 11(1) is **absent** from the minor path — unreachable for anyone aged 17 or under | §4.1 |
| MIN-3 | The s.1(1) hint on the minor path does not state the 1 Jan 1983 / 21 May 2002 date thresholds | §4.1 |
| MIN-4 | The escape hatch cannot produce a submitted record with no section — no optional free-text fallback | §4.1 |
| MIN-5 | The minor supporting-documents page requests citizenship evidence for the minor | §4.3 |
| MIN-6 | `nationalitySubject` is stored and equals `'minor'` on the minor path | §7 |
| MIN-7 | The minor's place of birth is collected | §4.2 |
| MIN-8 | The parental-status question is asked only of s.1(1) candidates, not all applicants | §4.2 |
| MIN-9 | An out-of-scope place of birth reaches an explicit "may not be able to use this service" outcome, not a dead end | §4.4 |

## 10. Summary

The minor journey reuses two adult-journey screens whose every hint is phrased about "the applicant" — a
term the minor journey never defines, in a journey with two people in it and a parent doing the answering.
The word appears nowhere else across the minor path.

**The subject is confirmed as the minor** (§3), which turns a suspected ambiguity into a confirmed
mislabelling defect, and makes two things unambiguous that were previously only suspicious: the screens
say the wrong thing, and the missing citizenship evidence is a gap rather than a hint that the field is
surplus.

Four signals indicate parents have been answering about **themselves**: the screens follow six screens of
the minor's details; two of the four Act options cannot apply to a child at all (s.11(1) requires birth on
or before 31 December 1982, and the service caps the minor's age at 17); the minor supporting-documents
page requests **no** citizenship evidence for anyone — zero mentions of "citizen", "naturalisation" or
"passport", against three each on the adult page; and the captured minor CYA stores a bare section number
with nothing to indicate whose it is.

**Do now, unblocked:** relabel and fork the two screens to name the minor, delete the impossible s.11(1)
option, cut the always-satisfied date thresholds from the s.1(1) hint, replace the escape hatch that
currently lets a record submit with no section at all (§4.1), and add the missing citizenship evidence
requirement (§4.3). All copy-only.

**Do next, once the legal mapping is validated:** collect the minor's place of birth and derive the
section rather than asking a parent to classify their child under the Act (§4.2). For a minor this is
markedly simpler than for an adult — s.11(1) is unreachable and the s.1(1) date thresholds are always
satisfied — so it reduces to two questions, and the hard one is asked of the parent about their own status
at their child's birth.

**And measure the damage:** any historic minor record carrying s.11(1) proves the question was answered
about the parent. That query is the fastest way to size a defect that has been running on every minor
application (§7).
