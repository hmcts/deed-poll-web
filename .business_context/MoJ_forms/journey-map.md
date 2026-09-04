# Change your name by deed poll — journey map

Reverse-engineered from 57 saved HTML captures of the live MoJ Forms service at
`change-your-name-by-deed-poll.form.service.justice.gov.uk`.

> ✅ **The captures have been scrubbed** (2026-08-04). They were taken by manually completing the
> live form, so 17 of the 57 files carried the author's own real name, email address, phone number
> and home address in `value=""` attributes. All 87 occurrences have been replaced with safe
> placeholders (`applicant@example.com`, `01632960001`, `AA1 1AA`, `1 Example Street, Exampleton`)
> and per-session CSRF tokens replaced with fixed fixture values.
>
> The scrub was a **one-off**; the tool that performed it has been removed (its own pattern list was
> itself the personal data). §7 "Capture hygiene" records exactly what was replaced.

## 1. Overview

The service is built on the **MoJ Forms runner** (Ruby on Rails), not a bespoke app. Every captured
page carries machine-readable metadata that made this map derivable rather than guessed:

| Attribute | Meaning |
|---|---|
| `<input name="page_slug" value="/x">` | This page's own slug |
| `<form action="x">` | The slug POSTed to — normally the page's own slug; the runner decides the next page server-side |
| `<a class="govuk-back-link" href="/y">` | The **previous** page — the most reliable routing evidence |
| `data-fb-pagetype` | `page.singlequestion`, `page.multiplequestions`, `page.content`, `page.checkanswers` |
| `data-fb-content-data` | JSON blob per component: `_id`, `name`, `_type`, `label`/`legend`, `hint`, `validation`, `items` |

**57 captures resolve to 25 unique pages.** The three adult branches and the minor journey converge
on a large shared tail, so most pages are captured 3–4 times. Section 6 specs each unique page once.

Routing was reconstructed from two independent sources that agree throughout:
- **Back-link chains** — each page names its predecessor.
- **Check-your-answers change links** — each CYA page emits `/reserved/change-answer?url=<slug>` for
  every answered page **in journey order**, giving a definitive per-branch sequence.

### Global page furniture

Present on every page, so worth building once as a layout:

- GOV.UK header, service name links to `https://www.gov.uk/change-name-deed-poll/enrol-a-deed-poll-with-the-courts`
- `govuk-back-link` labelled "Back"
- **Session timeout warning** — a `govuk-warning-text` fallback banner stating an absolute
  wall-clock time ("We will reset your form and delete your information if you do not complete the
  page and press continue by 11:09 AM"), plus a `govuk-timeout-warning` modal dialogue:
  `data-minutes-idle-timeout="24"`, `data-minutes-modal-visible="5"`, `data-url-redirect="/session/reset"`
- Button group: **Continue** (primary, `formnovalidate`, `data-prevent-double-click="true"`) and
  **Save for later** (secondary, `name="save_for_later" value="true"`)
- CSRF `authenticity_token` hidden field, twice per form
- Footer: Cookies / Privacy / Accessibility, OGL v3.0, Crown copyright
- `<meta name="robots" content="noindex">`
- Google Analytics 4 (`G-H2X4P7GXNR`) + GTM (`GTM-KSF2XVHC`)
- No step indicator, no progress bar, no task list anywhere in the service

## 2. Master flow diagram

```mermaid
flowchart TD
    START([GOV.UK guidance page]) --> JT["/journeytype<br/>Are you changing the name of<br/>an adult or a minor?"]

    JT -->|Adult| AJY["/ajyourself<br/>Are you applying to<br/>change your own name?"]
    JT -->|Minor| PD["/parentsdetails<br/>Name of person with<br/>parental responsibility"]

    %% ---------- ADULT ----------
    AJY -->|"Yes, my own name"| ANN["/ajnewname"]
    AJY -->|"No, legal representative"| LR["/legalrepresentative<br/>Your details"]
    AJY -->|"No, on behalf of someone<br/>unable to complete the form"| CL["/consentlettertolodgeonbehalfofanadult<br/>Consent letter upload"]
    CL --> LR
    LR --> ANN

    ANN["/ajnewname<br/>Applicant's new name"] --> AON["/ajoldname<br/>Applicant's old name"]
    AON --> AAD["/applicantsaddress"]
    AAD --> ACS["/ajcurrentstatus<br/>Legal marital status"]
    ACS --> ANAT

    %% ---------- MINOR ----------
    PD -->|"More than one person<br/>with parental resp: Yes"| APD["/additionalparentdetails<br/>Additional parent or guardian"]
    PD -->|No| MNN
    APD --> MNN

    MNN["/minorsnewname"] --> MON["/minorsoldname"]
    MON --> MMS["/minorsmaritalstatus<br/>Minor married or in a<br/>civil partnership?"]
    MMS -->|"Yes → directed to<br/>complete an ADULT application"| AJY
    MMS -->|No| MDOB["/minorsdateofbirthandstatus<br/>Age, DOB, aged 16 or 17?"]
    MDOB -->|"Aged 16 or 17: Yes"| MCL["/minorsconsentletter<br/>Minor's letter of consent"]
    MDOB -->|No| ANAT
    MCL --> ANAT

    %% ---------- SHARED TAIL ----------
    ANAT["/ajnationality<br/>Applicant's nationality"] --> ANA["/ajnationalityact<br/>British Nationality Act section"]

    ANA -->|Adult branches| SDA["/ajuploadsupportinginfo<br/>Supporting documents for an adult<br/>(content page)"]
    ANA -->|Minor journey| OBMD["/onbehalfofminordeclaration<br/>Declaration on behalf<br/>of the minor"]
    OBMD --> SDM["/supporting-documents-if-applying-to-change-the-name-of-a-minor<br/>Supporting documents for a minor<br/>(content page)"]

    SDA --> UP["/ajuploadsupporting<br/>Upload your supporting documents"]
    SDM --> UP
    UP --> DEC["/ajconsent<br/>Declaration"]
    DEC --> EM["/submittersemailaddress<br/>Email address"]
    EM --> TEL["/contacttelephonenumber<br/>Contact number"]
    TEL --> CYA["/check-answers<br/>Check your answers"]
    CYA -->|"POST /reserved/submissions"| SUB([Submit])

    classDef shared fill:#e8f4ea,stroke:#00703c,stroke-width:2px
    classDef branch fill:#fff7bf,stroke:#946c00,stroke-width:2px
    classDef gap fill:#f8e8e8,stroke:#d4351c,stroke-width:2px,stroke-dasharray: 4 3
    class ANAT,ANA,UP,DEC,EM,TEL,CYA shared
    class JT,AJY,MMS,MDOB,PD branch
    class SUB gap
```

Green = shared by every branch. Yellow = decision point. Dashed red = not captured (see §7).

## 3. Page inventory

25 unique pages. "Captures" counts how many saved files contain this page.

| # | Slug | Title | Page type | Captures | Used by |
|---|---|---|---|---|---|
| 1 | `/journeytype` | Are you changing the name of an adult or a minor? | singlequestion | 1 | All |
| 2 | `/ajyourself` | Are you applying to change your own name? | singlequestion | 1 | Adult |
| 3 | `/consentlettertolodgeonbehalfofanadult` | Consent letter | singlequestion | 1 | Adult — on behalf |
| 4 | `/legalrepresentative` | Your details | multiplequestions | 2 | Adult — legal rep, on behalf |
| 5 | `/ajnewname` | Applicant's new name in full | multiplequestions | 3 | Adult ×3 |
| 6 | `/ajoldname` | Applicant's old name in full | multiplequestions | 3 | Adult ×3 |
| 7 | `/applicantsaddress` | Applicant's address | singlequestion | 3 | Adult ×3 |
| 8 | `/ajcurrentstatus` | Applicant's legal marital status | singlequestion | 3 | Adult ×3 |
| 9 | `/parentsdetails` | Name of person with parental responsibility | multiplequestions | 1 | Minor |
| 10 | `/additionalparentdetails` | Additional parent or guardian | multiplequestions | 1 | Minor (conditional) |
| 11 | `/minorsnewname` | Minor's new name in full | multiplequestions | 1 | Minor |
| 12 | `/minorsoldname` | Minor's old name in full | multiplequestions | 1 | Minor |
| 13 | `/minorsmaritalstatus` | Minor's marital status | singlequestion | 1 | Minor |
| 14 | `/minorsdateofbirthandstatus` | Minor's date of birth | multiplequestions | 1 | Minor |
| 15 | `/minorsconsentletter` | Minor's letter of consent | singlequestion | 1 | Minor (conditional) |
| 16 | `/ajnationality` | Applicant's nationality | singlequestion | 4 | **All** |
| 17 | `/ajnationalityact` | Applicant's nationality | multiplequestions | 4 | **All** |
| 18 | `/onbehalfofminordeclaration` | Make a declaration on behalf of the minor | multiplequestions | 1 | Minor |
| 19 | `/ajuploadsupportinginfo` | Supporting documents for an adult | content | 3 | Adult ×3 |
| 20 | `/supporting-documents-if-applying-to-change-the-name-of-a-minor` | Supporting documents for a minor | content | 1 | Minor |
| 21 | `/ajuploadsupporting` | Upload your supporting documents | singlequestion | 4 | **All** |
| 22 | `/ajconsent` | Declaration | singlequestion | 4 | **All** |
| 23 | `/submittersemailaddress` | Email address | singlequestion | 4 | **All** |
| 24 | `/contacttelephonenumber` | Contact number | singlequestion | 4 | **All** |
| 25 | `/check-answers` | Check your answers | checkanswers | 4 | **All** |

**Shared tail**: from `/ajnationality` (#16) onward every branch is identical apart from which
supporting-documents content page it passes through (#19 adult vs #20 minor) and the minor's extra
declaration (#18).

## 4. Journey A — Adult

Entry: `/journeytype` → **Adult**, then `/ajyourself` splits into three sub-branches. All three
converge at `/ajnewname` and share everything from there on.

```mermaid
flowchart TD
    JT["/journeytype"] -->|Adult| AJY["/ajyourself"]
    AJY -->|"Yes, changing my own name"| ANN
    AJY -->|"No, legal representative"| LR["/legalrepresentative"]
    AJY -->|"No, on behalf of someone"| CL["/consentlettertolodgeonbehalfofanadult"] --> LR2["/legalrepresentative"]
    LR --> ANN
    LR2 --> ANN
    ANN["/ajnewname"] --> AON["/ajoldname"] --> AAD["/applicantsaddress"] --> ACS["/ajcurrentstatus"] --> TAIL["shared tail → §6"]
```

### 4.1 Sub-branch: changing my own name

`/journeytype` → `/ajyourself` → `/ajnewname` → `/ajoldname` → `/applicantsaddress` →
`/ajcurrentstatus` → `/ajnationality` → `/ajnationalityact` → `/ajuploadsupportinginfo` →
`/ajuploadsupporting` → `/ajconsent` → `/submittersemailaddress` → `/contacttelephonenumber` →
`/check-answers`

13 form pages + CYA. **No representative-details page** — the applicant is the submitter, so
`/legalrepresentative` is skipped and the CYA has no "Your details" section.

### 4.2 Sub-branch: legal representative

Identical to 4.1 but with `/legalrepresentative` inserted after `/ajyourself`:

`… → /ajyourself` → **`/legalrepresentative`** → `/ajnewname` → …

14 form pages + CYA.

### 4.3 Sub-branch: on behalf of someone else

Identical to 4.2 but with a consent-letter upload inserted **before** the details page:

`… → /ajyourself` → **`/consentlettertolodgeonbehalfofanadult`** → `/legalrepresentative` → `/ajnewname` → …

15 form pages + CYA. The radio option that selects this branch carries the hint "You will be asked
to upload a consent letter on the next page to confirm you have the applicant's consent to make the
application", so the insertion point is confirmed by the option hint as well as the back-link.

### Adult branch comparison

| Page | Own name | Legal rep | On behalf |
|---|---|---|---|
| `/journeytype` | ✓ | ✓ | ✓ |
| `/ajyourself` | ✓ | ✓ | ✓ |
| `/consentlettertolodgeonbehalfofanadult` | — | — | ✓ |
| `/legalrepresentative` | — | ✓ | ✓ |
| `/ajnewname` … `/check-answers` | ✓ | ✓ | ✓ |
| **CYA rows** | 17 | 20 | 21 |

### 4.4 Adult page specs

#### `/journeytype` — Are you changing the name of an adult or a minor?
`page.singlequestion` · shared by all journeys · back-link → GOV.UK guidance page

| Field | Type | Label / legend | Required |
|---|---|---|---|
| `journeytype_radios_1` | radios | Are you changing the name of an adult or a minor? | yes |

Options:

| Value | Hint |
|---|---|
| Adult | An adult is someone 18 years of age or older |
| Minor | A minor is someone 17 years of age or younger |

The `<legend>` wraps an `<h1 class="govuk-heading-xl">` — the question is the page heading.
An empty `govuk-caption-l` section-heading paragraph is rendered above it on every page.

#### `/ajyourself` — Are you applying to change your own name?
`page.singlequestion` · back-link → `/journeytype`

| Field | Type | Label / legend | Required |
|---|---|---|---|
| `ajyourself_radios_1` | radios | Are you applying to change your own name? | yes |

Options:

| Value | Hint | Routes to |
|---|---|---|
| Yes, I am changing my own name | — | `/ajnewname` |
| No, I am a legal representative changing a client's name | — | `/legalrepresentative` |
| No, I am completing this form on behalf of someone else, who is unable to complete the form | You will be asked to upload a consent letter on the next page to confirm you have the applicant's consent to make the application | `/consentlettertolodgeonbehalfofanadult` |

#### `/consentlettertolodgeonbehalfofanadult` — Consent letter
`page.singlequestion` · on-behalf branch only · back-link → `/ajyourself`

| Field | Type | Label | Required |
|---|---|---|---|
| `consentlettertolodgeonbehalfofanadult_multiupload_1` | multiupload | Consent letter | yes |

Upload validation: see **Standard multiupload validation** in §6. This one additionally accepts
`text/rtf`.

Body copy:
- If you are applying on behalf of someone who is unable to complete the form, you must upload a copy of a consent letter signed by the applicant.
- You must upload a scan or good quality photograph of the whole consent letter. If the letter is more than one page, you must upload every page.
- We will only accept clear images of full pages. If you take a photograph, please make sure all four corners of each page are visible
- Include 'Consent letter' in the name of the documents.
- Accepted formats: pdf (.pdf), images (.jpg, .jpeg, .png), MS Word (.doc, .docx)
- A **remaining** file count, not the static cap: "You can add 9 more files (maximum 7MB per file)".
  The number decrements as files are attached. (Corrected 2026-08-04: earlier drafts recorded this as
  "You can add up to 10 files"; the conformance harness caught the discrepancy. The 10-file cap is
  real — it is in `max_files` — but the page never states it as such.)

#### `/legalrepresentative` — Your details
`page.multiplequestions` · legal-rep and on-behalf branches · back-link → `/ajyourself` (legal rep) or `/consentlettertolodgeonbehalfofanadult` (on behalf)

| Field | Type | Label / legend | Hint | Required |
|---|---|---|---|---|
| `legalrepresentative_text_1` | text | Full name | — | yes |
| `legalrepresentative_email_1` | email | Email address | We will use this email address to contact you if there are any queries with the application | yes, max 256 |
| `legalrepresentative_address_1` | address | Address | — | yes, postcode validated |

Note the page is reused verbatim for both a solicitor and a lay helper — the heading is the generic
"Your details" and no relationship-to-applicant question is asked.

#### `/ajnewname` — Applicant's new name in full
`page.multiplequestions` · all adult branches · back-link → `/ajyourself` (own name) or `/legalrepresentative`

| Field | Type | Label | Hint | Required |
|---|---|---|---|---|
| `ajnewname_text_1` | text | Applicant's new forenames | Titles such as Mr, Mrs, Lady or Sir will not be accepted | yes |
| `ajnewname_text_2` | text | Applicant's new middle names (optional) | If applicable, state any middle name or names in full or leave blank if a middle name is not wanted | no |
| `ajnewname_text_3` | text | Applicant's new surname | — | yes |

#### `/ajoldname` — Applicant's old name in full
`page.multiplequestions` · all adult branches · back-link → `/ajnewname`

| Field | Type | Label | Hint | Required |
|---|---|---|---|---|
| `ajoldname_text_1` | text | Applicant's old forenames | — | yes |
| `ajoldname_text_2` | text | Applicant's old middle names (optional) | You must state any middle names shown on the applicant's birth certificate or leave blank if the applicant does not have a middle name. | no |
| `ajoldname_text_3` | text | Applicant's old surname | — | yes |

New name is captured **before** old name in every branch.

#### `/applicantsaddress` — Applicant's address
`page.singlequestion` · all adult branches · back-link → `/ajoldname`

| Field | Type | Legend | Hint | Required |
|---|---|---|---|---|
| `applicantsaddress_address_1` | address | Applicant's address | This must be the applicant's permanent address. This address will be used to send your documents to. | yes, postcode validated |

#### `/ajcurrentstatus` — Applicant's legal marital status
`page.singlequestion` · all adult branches · back-link → `/applicantsaddress`

| Field | Type | Legend | Hint | Required |
|---|---|---|---|---|
| `ajcurrentstatus_radios_1` | radios | Applicant's legal marital status | Select the applicant's current legal marital status | yes |

Options (no hints, no routing effect — but they drive which supporting documents are needed):
- Single, never married and never registered in a civil partnership
- Married/civil partnership
- Widowed
- Divorced/civil partnership dissolved

## 5. Journey B — Minor

Entry: `/journeytype` → **Minor**. There is **no equivalent of `/ajyourself`** — the minor journey
assumes the submitter is a person with parental responsibility and goes straight to their details.

```mermaid
flowchart TD
    JT["/journeytype"] -->|Minor| PD["/parentsdetails<br/>Name of person with<br/>parental responsibility"]
    PD -->|"More than one person: Yes"| APD["/additionalparentdetails"]
    PD -->|No| MNN
    APD --> MNN
    MNN["/minorsnewname"] --> MON["/minorsoldname"] --> MMS["/minorsmaritalstatus"]
    MMS -->|Yes| ADULT["Directed to complete<br/>an ADULT application"]
    MMS -->|No| MDOB["/minorsdateofbirthandstatus"]
    MDOB -->|"16 or 17: Yes"| MCL["/minorsconsentletter"] --> ANAT
    MDOB -->|No| ANAT["/ajnationality"]
    ANAT --> ANA["/ajnationalityact"] --> OBMD["/onbehalfofminordeclaration"]
    OBMD --> SDM["/supporting-documents-...-minor"] --> TAIL["shared tail → §6"]
```

Base path: `/journeytype` → `/parentsdetails` → `/minorsnewname` → `/minorsoldname` →
`/minorsmaritalstatus` → `/minorsdateofbirthandstatus` → `/ajnationality` → `/ajnationalityact` →
`/onbehalfofminordeclaration` → `/supporting-documents-if-applying-to-change-the-name-of-a-minor` →
`/ajuploadsupporting` → `/ajconsent` → `/submittersemailaddress` → `/contacttelephonenumber` →
`/check-answers`

14 form pages + CYA at minimum; up to 16 form pages + CYA with both conditional pages.

### Two conditional inserts and one exit

| Trigger | Effect |
|---|---|
| `/parentsdetails` → "Is there more than one person with parental responsibility?" = **Yes** | Inserts `/additionalparentdetails` |
| `/minorsdateofbirthandstatus` → "Is the minor aged 16 or 17?" = **Yes** | Inserts `/minorsconsentletter` |
| `/minorsmaritalstatus` = **Yes** (minor is or has been married / in a civil partnership) | Option hint: "You will be directed to complete an adult application" — journey leaves the minor path |

Both conditional pages are confirmed by back-links: `/additionalparentdetails` has back-link
`/parentsdetails`, and `/minorsconsentletter` has back-link `/minorsdateofbirthandstatus` — the same
back-link as `/ajnationality`, which is exactly what a conditional insert looks like (two pages
claiming the same predecessor, one taken depending on the answer).

Note the ordering difference from the adult journey: the minor's declaration
(`/onbehalfofminordeclaration`) comes **after** the nationality pages and **before** the supporting
documents content page, whereas the adult branches have no equivalent page at all.

### 5.1 Minor page specs

#### `/parentsdetails` — Name of person with parental responsibility
`page.multiplequestions` · back-link → `/journeytype`

Intro copy: "Enter the name of the person submitting the application."

| Field | Type | Label / legend | Hint | Required |
|---|---|---|---|---|
| `parentsdetails_text_5` | text | Forenames | — | yes |
| `parentsdetails_text_6` | text | Middle names (optional) | You must state any middle name or names you have or leave blank if you do not have a middle name | no |
| `parentsdetails_text_4` | text | Surname | — | yes |
| `parentsdetails_text_2` | text | What is your relationship to the minor? | Specify if you are the minor's mother, father, guardian, or state your legal responsibility | yes |
| `parentsdetails_address_1` | address | Address | — | yes, postcode validated |
| `parentsdetails_radios_1` | radios | Is there more than one person with parental responsibility? | — | yes |

Radio options: **Yes** → inserts `/additionalparentdetails`; **No** → straight to `/minorsnewname`.

The non-sequential field IDs (`text_5`, `text_6`, `text_4`, `text_2`) are worth preserving if you
mirror the data model — they reflect the page having been edited in the MoJ Forms editor, and the
rendered order is not the ID order.

#### `/additionalparentdetails` — Additional parent or guardian
`page.multiplequestions` · **conditional** · back-link → `/parentsdetails`

| Field | Type | Label | Hint | Required |
|---|---|---|---|---|
| `additionalparentdetails_text_1` | text | Additional  parent or guardian's forenames | — | yes |
| `additionalparentdetails_text_2` | text | Additional  parent or guardian's middle names (optional) | You must state any middle name or names they have or leave blank if they do not have a middle name | no |
| `additionalparentdetails_text_3` | text | Additional  parent or guardian's surname | — | yes |
| `additionalparentdetails_text_4` | text | What is their relationship to the minor? | Are they the minor's mother, father or guardian | yes |

Labels contain a **double space** after "Additional" — reproduce or clean up as you prefer, but it is
in the source. No address is collected for the additional parent, and only **one** additional parent
can be added (no add-another loop).

#### `/minorsnewname` — Minor's new name in full
`page.multiplequestions` · back-link → `/parentsdetails`

| Field | Type | Label | Hint | Required |
|---|---|---|---|---|
| `minorsnewname_text_1` | text | Minor's new forenames | Titles such as Mr, Mrs, Lady or Sir will not be accepted | yes |
| `minorsnewname_text_2` | text | Minor's new middle names (optional) | If applicable, state any middle name or names in full or leave blank if the minor does not want a middle name. | no |
| `minorsnewname_text_3` | text | Minor's new surname | — | yes |

#### `/minorsoldname` — Minor's old name in full
`page.multiplequestions` · back-link → `/minorsnewname`

| Field | Type | Label | Hint | Required |
|---|---|---|---|---|
| `minorsoldname_text_1` | text | Minor's old forenames | — | yes |
| `minorsoldname_text_2` | text | Minor's old middle names (optional) | You must state any middle names shown on the minor's birth certificate or leave blank if the minor does not have a middle name. | no |
| `minorsoldname_text_3` | text | Minor's old surname | — | yes |

#### `/minorsmaritalstatus` — Minor's marital status
`page.singlequestion` · back-link → `/minorsoldname`

| Field | Type | Legend | Hint | Required |
|---|---|---|---|---|
| `minorsmaritalstatus_radios_1` | radios | Minor's marital status | Is the minor currently married or in a civil partnership, or have they ever been married or in a civil partnership? | yes |

| Option | Hint |
|---|---|
| Yes | You will be directed to complete an adult application |
| No | — |

This is an eligibility gate, not a data question: a married minor must use the adult journey.

#### `/minorsdateofbirthandstatus` — Minor's date of birth
`page.multiplequestions` · back-link → `/minorsmaritalstatus`

Page `<h1>` is "Minor's date of birth"; the `<title>` is "Minor's&nbsp; age" (with a stray
non-breaking space) — the two disagree in the source.

| Field | Type | Label / legend | Hint | Validation |
|---|---|---|---|---|
| `minorsdateofbirthandstatus_number_1` | number | Minor's  age | Enter the minor's current age in years | required, **maximum 17** |
| `minorsdateofbirthandstatus_date_1` | date | Minor's date of birth | — | required, date |
| `minorsdateofbirthandstatus_radios_1` | radios | Is the minor aged 16 or 17? | If the minor is 16 or 17 you will need to upload a letter on the next page showing the minor has consented to the change of name | required |

Radio options: **Yes** → inserts `/minorsconsentletter`; **No** → `/ajnationality`.

Three overlapping age questions on one page (age in years, date of birth, and a 16-or-17 flag) — the
`maximum: 17` on the age field is the only enforced eligibility rule, and the 16-or-17 answer is
self-declared rather than derived from the date of birth.

#### `/minorsconsentletter` — Minor's letter of consent
`page.singlequestion` · **conditional** · back-link → `/minorsdateofbirthandstatus`

| Field | Type | Label | Required |
|---|---|---|---|
| `minorsconsentletter_multiupload_1` | multiupload | Minor's letter of consent | yes |

Accepts `text/rtf` in addition to the standard list. Body copy:
- If you are applying on behalf of a minor who is aged 16 or 17, you must upload a copy of a letter written by the minor declaring they agree to the change of name. The minor should sign the letter in both their old and new names.
- This letter should be witnessed by an adult over the age of 18 who is not a relative of the minor. The witness's name, signature, address and occupation should be included in the letter.
- You must upload a scan or good quality photograph of the whole consent letter. If the letter is more than one page, you must upload every page.
- Include 'Minor consent letter' in the name of the documents.

#### `/onbehalfofminordeclaration` — Make a declaration on behalf of the minor
`page.multiplequestions` · back-link → `/ajnationalityact`

| Field | Type | Legend | Required |
|---|---|---|---|
| `onbehalfofminordeclaration_checkboxes_1` | checkboxes | Declaration | yes |

Single checkbox: "By ticking this box I/we hereby declare on behalf of the minor that I/we agree to
the above statements."

The statements above the checkbox — this is the legal substance of the deed and should be reproduced
verbatim:
- I/we entirely renounce, relinquish and abandon the use of their old name and on their behalf assume, adopt and determine to take and use from the date of this form the new name of the minor in substitution for their old name.
- the new name will at all times, in all records, deeds, documents and other writings and in all actions and proceedings as well as in all dealings and transactions and on all occasions use and subscribe the minor's new name as their name in substitution for their old name
- it is authorised and required that all persons at all times to designate and address the minor by the adopted new name and not by their old name
- and further, determine to change the minor's name notwithstanding the decision of Mr. Justice Vaisey in Re: Parrott, Cox v. Parrott 1946 [Ch]. (Only applies if changing the minor's forename)

## 6. Shared pages

Reached by every branch. `/ajnationality` onward is a single common tail — the only divergence is
which supporting-documents content page precedes the upload, and the minor's extra declaration.

Note the `aj` ("adult journey") prefix is retained on pages the **minor** journey also uses
(`/ajnationality`, `/ajnationalityact`, `/ajuploadsupporting`, `/ajconsent`) — the slugs are legacy,
not a signal of scope.

### `/ajnationality` — Applicant's nationality
`page.singlequestion` · 4 captures · back-link → `/ajcurrentstatus` (adult) or `/minorsdateofbirthandstatus` (minor)

| Field | Type | Legend | Required |
|---|---|---|---|
| `ajnationality_radios_1` | radios | Applicant's nationality | yes |

Options (no hints): British citizen · British dependent territories citizen · Commonwealth citizen

There is no "none of these" option, so ineligible applicants cannot proceed past this page.

### `/ajnationalityact` — Applicant's nationality (British Nationality Act section)
`page.multiplequestions` · 4 captures · back-link → `/ajnationality`

`<h1>` is again "Applicant's nationality"; the radio legend is "Please choose a section".

| Field | Type | Legend / label | Required |
|---|---|---|---|
| `ajnationalityact_radios_1` | radios | Please choose a section | yes |
| `ajnationalityact_text_1` | text | If none of the above apply (optional) — hint: "Input the relevant section below" | no |

| Option | Hint (truncated in capture where noted) |
|---|---|
| Section 1 (1) | Applicant was born in the UK on or after 1 January 1983, or in a British dependent territory or a Commonwealth country on or after 21 May 2002, and at the time of their birth, their mother or father… |
| Section 11 (1) | Applicant was born on or before 31 December 1982 in the UK, a British Dependent Territory or a Commonwealth Country, and is either: a British Citizen; or a citizen with the right to remain in the UK u… |
| Section 37 (1) | Applicant is a citizen of a British dependent territory or a Commonwealth Country. |
| Section 6 (1) | Applicant has a naturalisation certificate. When prompted to upload supporting documents a copy of the naturalisation certificate must be included. |
| None of the above apply | Enter below which section of the British Nationality Act 1981 applies. |

Options are ordered 1(1), 11(1), 37(1), 6(1) — **not** numerically. Preserve that order; it is how
the live service presents them.

Asking a member of the public to self-classify under the British Nationality Act 1981 is the
highest-risk comprehension point in the whole service. Flagging it as a redesign candidate rather
than something to reproduce uncritically.

### `/ajuploadsupportinginfo` — Supporting documents for an adult
`page.content` · 3 captures (adult only) · back-link → `/ajnationalityact` · no form fields

"Upload the applicant's supporting documents on the next page. Ensure the following documents are
uploaded (if applicable):"

- evidence that the applicant is a British, Commonwealth or British dependent territories citizen. This could be a copy of your birth certificate, an in date and valid passport or your certificate of naturalisation (driving licences will not be accepted)
- signed consent letter from the applicant's spouse/partner (if married or in a civil partnership)
- a copy of the applicant's marriage or civil partnership certificate (if married or in a civil partnership)
- adoption documents (if adopted)
- a copy of divorce papers (decree absolute or final order) (if divorced)
- a copy of a certified death certificate (if widowed)
- if you think publishing your name change in The Gazette will put you in danger you should include a request for your details not to be published, explaining why this will put you in danger

**Translations** — "If any of the documents are not in English or Welsh, please ensure you upload a
certified translation of the document as well as a copy of the original document itself. Translations
must be written by a certified translator."

Closing note on both content pages: "We process and protect all documents uploaded in accordance with
our privacy policy." followed by "To open the hyperlink in a new tab, right-click on the link and
select 'open link in new tab'. If left-clicking on links, they will open in the same tab and you
should press the back arrow button to return to the form."

Note the second-person/third-person mixing within one list ("the applicant is…" vs "put you in
danger") — present in the source.

### `/supporting-documents-if-applying-to-change-the-name-of-a-minor` — Supporting documents for a minor
`page.content` · 1 capture · back-link → `/onbehalfofminordeclaration` · no form fields

The only page with a long descriptive slug rather than a camel-run — evidence it was added later.
Has two `<h2>` subsections.

**Supporting documents** — "Ensure the following documents are uploaded (if applicable):"
- birth certificate
- adoption documents (if the child is adopted)
- if one person with parental responsibility has not provided consent, you must include a court order from your local family court
- if you think publishing the minor's name change in The Gazette will put the minor in danger you should include a request for their details not to be published, explaining why this will put them in danger

**Marital or relationship status of parent** — "You may also need other documentation depending on
your marital or relationship status:"
- if you are widowed, include your spouse's death certificate
- if you are divorced, include a copy of the decree absolute or final order
- if your last name on the minor's birth certificate is not the same as your current last name, you must send us a photocopy of your proof of name change
- if you are in a new relationship (married or not married), and are applying to change the minor's name to your new partner's surname, you must send us a letter from your new partner saying that they agree to the minor's name change

Then the same **Translations** and privacy/hyperlink copy as the adult page.

Worth noting: the minor journey never asks the submitter's marital status as a field, yet this page
makes document requirements depend on it. Similarly, the "one person with parental responsibility has
not provided consent" case needs a court order, but `/additionalparentdetails` only captures the
second person's **name and relationship** — it never asks whether they consent.

### `/ajuploadsupporting` — Upload your supporting documents
`page.singlequestion` · 4 captures · back-link → `/ajuploadsupportinginfo` (adult) or `/supporting-documents-…-minor` (minor)

`<form enctype="multipart/form-data" action="ajuploadsupporting">`

| Field | Type | Label | Hint | Required |
|---|---|---|---|---|
| `ajuploadsupporting_multiupload_1` | multiupload | Upload your supporting documents | Please upload a single file. You will be presented with an option to upload additional files | yes |

**Standard multiupload validation** (identical on all four upload pages except where noted):

```json
{
  "required": true,
  "multiupload": true,
  "max_files": "10",
  "max_size": "7340032",
  "virus_scan": true,
  "accept": ["application/pdf", "image/jpeg", "image/png",
             "application/msword",
             "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
             "application/vnd.ms-excel",
             "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
             "application/vnd.oasis.opendocument.text",
             "application/vnd.oasis.opendocument.spreadsheet",
             "application/rtf", "application/csv", "text/csv", "text/plain"]
}
```

`max_size` is 7340032 bytes = **7MB per file**, 10 files max, server-side **virus scanning**. The
`accept` list is considerably wider than the visible copy admits — spreadsheets, ODF and plain text
are all accepted but the page only advertises PDF, JPG/PNG and Word. The consent-letter pages
additionally accept `text/rtf`.

The add-another-file affordance is a server round-trip: markup shows
`<div data-multiupload-element="upload-another-file">` with a visually-hidden `<h2>Add another
file</h2>` and an "Upload a file" summary-list label — files are uploaded one at a time and the page
re-renders with the running list, not a client-side multi-select.

Page body copy:
- We will only accept clear images of full pages. If you take a photograph, please make sure all four corners of each page are visible
- **Document formats** — accepted: pdf (.pdf), images (.jpg, .jpeg, .png), MS Word (.doc, .docx)
- **How to name documents** — "When you save your documents, you must name them clearly, for example 'Marriage certificate' or 'Proof of citizenship'."
- A **remaining** file count, not the static cap: "You can add 9 more files (maximum 7MB per file)".
  The number decrements as files are attached. (Corrected 2026-08-04: earlier drafts recorded this as
  "You can add up to 10 files"; the conformance harness caught the discrepancy. The 10-file cap is
  real — it is in `max_files` — but the page never states it as such.)

### `/ajconsent` — Declaration
`page.singlequestion` · 4 captures · back-link → `/ajuploadsupporting`

| Field | Type | Legend | Required |
|---|---|---|---|
| `ajconsent_checkboxes_1` | checkboxes | Declaration | yes |

Single checkbox: "By ticking this box, I declare that all the information provided is true and
documents provided are genuine"

Confusingly slugged `/ajconsent` but it is a truth declaration, not a consent capture — distinct from
`/consentlettertolodgeonbehalfofanadult` and from `/onbehalfofminordeclaration`. A minor application
passes through **both** `/onbehalfofminordeclaration` and this page, so the minor CYA shows two rows
labelled "Declaration".

### `/submittersemailaddress` — Email address
`page.singlequestion` · 4 captures · back-link → `/ajconsent`

| Field | Type | Label | Hint | Validation |
|---|---|---|---|---|
| `submittersemailaddress_email_1` | email | Email address | Enter the email address you would like all correspondence regarding this application sent to. | required, email, max_length 256 |

In the legal-rep and on-behalf branches this is the **second** email collected — `/legalrepresentative`
already captured one. Both appear on the CYA as separate rows labelled "Email address".

### `/contacttelephonenumber` — Contact number
`page.singlequestion` · 4 captures · back-link → `/submittersemailaddress`

| Field | Type | Label | Hint | Validation |
|---|---|---|---|---|
| `contacttelephonenumber_number_1` | number | Contact number | Enter the contact number of the person submitting this application. We may contact you regarding the application. | required, **number** |

Also carries `width_class_input: "10"`.

The MoJ Forms component type is `number` with `validation: {number: true}`, but the **rendered input
is `type="text"`** with no `inputmode`, `pattern` or `autocomplete` attribute — so the numeric rule is
enforced server-side only. That still rejects the leading `+`, spaces and parentheses people
routinely type into phone fields, and offers no numeric keypad on mobile. GOV.UK guidance for a
telephone field is `type="tel"` with `autocomplete="tel"` and no numeric validation. Worth fixing
rather than cloning.

For comparison, the email field on the previous page *is* properly specified:
`type="email" autocomplete="email" spellcheck="false"`.

### `/check-answers` — Check your answers
`page.checkanswers` · 4 captures · back-link → `/contacttelephonenumber`

`<form id="answers-form" action="/reserved/submissions" method="post">` — the only page that POSTs
somewhere other than its own slug. Buttons: **Submit** and **Save for later** (not "Continue").

Every row's Change link is `/reserved/change-answer?url=<slug>`, which returns the user to that page.
Row counts by branch: own name **17**, legal rep **20**, on behalf **21**, minor **25**.

`<h2>` grouping is inconsistent — some pages get a section heading, most don't, so early rows appear
under no heading at all:

| Branch | `<h2>` sections |
|---|---|
| Own name | Applicant's new name in full · Applicant's old name in full · Applicant's nationality · Now send your application |
| Legal rep / on behalf | Your details · Applicant's new name in full · Applicant's old name in full · Applicant's nationality · Now send your application |
| Minor | Name of person with parental responsibility · Minor's new name in full · Minor's old name in full · Minor's date of birth · Applicant's nationality · Make a declaration on behalf of the minor · Now send your application |

Pages with **no** `<h2>` on the CYA: `/journeytype`, `/ajyourself`,
`/consentlettertolodgeonbehalfofanadult`, `/applicantsaddress`, `/ajcurrentstatus`,
`/minorsmaritalstatus`, `/ajuploadsupporting`, `/ajconsent`, `/submittersemailaddress`,
`/contacttelephonenumber`.

Rows include the routing questions themselves ("Are you changing the name of an adult or a minor?",
"Are you applying to change your own name?", "Is there more than one person with parental
responsibility?") — changing one of those would reshape the journey, and it isn't obvious the runner
handles orphaned answers.

Optional fields are shown as rows with the literal "(optional)" retained in the label, e.g.
"Applicant's new middle names (optional)".

#### Full CYA row order — minor journey (25 rows)

`/journeytype` → `/parentsdetails` (6 rows) → `/minorsnewname` (3) → `/minorsoldname` (3) →
`/minorsmaritalstatus` (1) → `/minorsdateofbirthandstatus` (3) → `/ajnationality` (1) →
`/ajnationalityact` (2) → `/onbehalfofminordeclaration` (1) → `/ajuploadsupporting` (1) →
`/ajconsent` (1) → `/submittersemailaddress` (1) → `/contacttelephonenumber` (1)

The captured minor CYA contains **no `/additionalparentdetails` rows** — the capture was taken from a
session that answered "No" to the more-than-one-person question, so those four rows are unverified but
would presumably slot in after the `/parentsdetails` rows.

## 7. Observations and open questions

### Not captured

| What | Why it matters |
|---|---|
| **Post-submission confirmation page** | The CYA POSTs to `/reserved/submissions`; nothing beyond that was saved. Reference number format, expected wait time, next-steps copy and any confirmation email are all unknown. |
| **Error states** | No page was captured in an error state, so no `govukErrorSummary` wording or field-level messages. `validation` objects tell you *which* rules exist, not the message text. |
| **Save-for-later flow** | Every page has the button; the resume-by-email flow behind it is uncaptured. |
| **`/session/reset`** | The timeout redirect target. |
| **`/cookies`, `/privacy`, `/accessibility`** | Footer pages. |
| **Upload page with files attached** | Only the empty state was saved, so the file-summary-list and remove-file markup are unknown. |
| **`/additionalparentdetails` CYA rows** | See §6 note above. |

### Structural observations

1. **The shared tail is large.** From `/ajnationality` to `/check-answers` is 7 pages identical across
   all four journeys. Build it once.
2. **Only 5 real decision points** in the whole service: `/journeytype`, `/ajyourself`,
   `/parentsdetails` (more than one parent), `/minorsmaritalstatus` (eligibility exit),
   `/minorsdateofbirthandstatus` (16–17 consent letter).
3. **One page per question, mostly.** 15 of 25 pages are `singlequestion`. The `multiplequestions`
   pages group genuinely related fields (name parts, an address) — except
   `/minorsdateofbirthandstatus`, which stacks three overlapping age questions, and `/parentsdetails`,
   which carries six fields including an address and a routing question.
4. **No progress indication anywhere** — no step counter, no task list. Journeys run 13–15 pages.
   This repo's own prototype uses `partials/step-indicator.njk`; the real service has nothing.
5. **New name is always collected before old name** in both journeys.
6. **The minor journey has no submitter-role question.** The adult journey asks `/ajyourself` to
   establish who is applying; the minor journey assumes parental responsibility and only asks the
   relationship as free text.
7. **Slug naming is inconsistent** — `aj`-prefixed legacy slugs used by the minor journey,
   camel-run slugs (`consentlettertolodgeonbehalfofanadult`) alongside one long hyphenated slug,
   and `/legalrepresentative` serving a page titled "Your details" for non-representatives.

### Defects worth not reproducing

IDs are **stable and referenced by the conformance harness**
([conformance-harness-plan.md](conformance-harness-plan.md)) — `test/conformance/improvements/defects.test.js`
asserts each is absent from a rebuild. Do not renumber; append new defects as D11 onward.

- **D1** — `/contacttelephonenumber` renders as `type="text"` with numeric-only server validation and no
  `inputmode`/`autocomplete` — should be `type="tel"`, `autocomplete="tel"`, no numeric rule.
- **D2** — `/minorsdateofbirthandstatus` `<title>` says "Minor's&nbsp; age", `<h1>` says "Minor's date of birth".
- **D3** — `/ajnationalityact` presents Act sections in the order 1(1), 11(1), 37(1), 6(1).
- **D4** — `/additionalparentdetails` labels contain a double space after "Additional".
- **D5** — `/ajnationality` has no "none of these" escape route.
- **D6** — **On the minor path, `/ajnationality` and `/ajnationalityact` are mislabelled.** Both are shared `aj*`
  page objects whose every hint reads "Applicant", but the nationality recorded is confirmed to be the
  **minor's** (service team, 2026-08-04) while the person answering is a parent. Two of the four Act
  options cannot apply to a child at all — s.11(1) requires birth on or before 31 December 1982, and the
  service caps the minor's age at 17 — and the minor supporting-documents page requests no citizenship
  evidence for anyone. See
  [minor-journey-nationality-redesign.md](minor-journey-nationality-redesign.md).
- **D7** — `/ajuploadsupportinginfo` mixes second and third person within a single list.
- **D8** — The minor supporting-documents page conditions requirements on the parent's marital status and on
  whether the second person with parental responsibility consents — neither is ever asked as a field.
- **D9** — `/ajconsent` is named "consent" but is a truth declaration; a minor application shows two rows
  labelled "Declaration" on the CYA.
- **D10** — Legal-rep and on-behalf branches collect **two email addresses**. Each field does carry a
  distinct hint ("…to contact you if there are any queries" vs "…where all correspondence should be
  sent"), so the wording is not the problem — but both appear on check-your-answers as identically
  labelled "Email address" rows, so the *summary* cannot be told apart.
  (Corrected 2026-08-04: the original note claimed there was "no explanation of how they differ";
  the conformance harness proved otherwise. The defect is narrower than first stated.)
- **D11** — `/ajuploadsupporting`: the uploaded-file summary list carries
  `aria-labelled-by="uploaded-file-summary-list-label"`. **That attribute does not exist** — the correct
  name is `aria-labelledby` (no hyphen). The attribute is silently ignored, so the `<dl>` listing the
  applicant's uploaded files has no accessible name. axe rates this **critical** (`aria-valid-attr`).
  Found 2026-08-04 by the conformance harness's accessibility layer, not by manual review.
- **D12** — `target-size` (WCAG 2.2 AA, 2.5.8) fails on **all 25 pages**: the back link, footer links
  (Cookies / Privacy / Accessibility) and the submit and add-another-file buttons are under 24px or too
  closely spaced. 50 occurrences. This is a genuine WCAG 2.2 AA conformance gap in the live service.

### Open questions for the service team

1. What does the confirmation page show — reference number format, expected timescale?
2. Does `/minorsmaritalstatus` = Yes hard-route into the adult journey, or show an interstitial first?
   Diagram assumes a route to `/ajyourself`, inferred from the option hint.
3. Can more than one additional parent or guardian be added? The captured page suggests not.
4. Is the "Is the minor aged 16 or 17?" answer validated against the date of birth on the same page?
5. Is The Gazette non-publication request handled anywhere other than as a line in the
   supporting-documents guidance? This repo's prototype models it as an explicit
   `publicationPreference` step.
6. Is the second email address (submitter vs representative) intentional?

**Answered:** whose nationality the minor journey records — **the minor's** (service team, 2026-08-04).
See [minor-journey-nationality-redesign.md](minor-journey-nationality-redesign.md).

### Method notes

Derived with throwaway scripts over the captures:
- `page_slug`, `<form action>`, `data-fb-pagetype`, `<title>`, `<h1>` per file
- All `data-fb-content-data` JSON parsed for field name, type, label/legend, hint, validation, options
- `govuk-back-link` href → predecessor edges
- `/reserved/change-answer?url=` sequences from each CYA → definitive per-branch page order
- md5 of every file → confirmed 57 captures, no duplicates, 25 unique slugs

Back-link chains and CYA orderings agree on every edge, so routing in §2–§5 is observed rather than
inferred — except the `/minorsmaritalstatus` = Yes exit, which is inferred from the option hint alone.

### Capture hygiene

The captures were made by manually completing the live form in order to reach each screen, so the
saved HTML held the author's own personal data in `value=""` attributes rather than empty fields.
**All of it has been scrubbed** (2026-08-04): 87 occurrences across 17 of the 57 files.

| Field | Was | Now |
|---|---|---|
| `submittersemailaddress_email_1`, `legalrepresentative_email_1` | a real work email address | `applicant@example.com` |
| `contacttelephonenumber_number_1` | a real mobile number | `01632960001` |
| `*_address_1` (`/applicantsaddress`, `/legalrepresentative`, `/parentsdetails`) | a real street, town and **two different postcodes** | `1 Example Street`, `Exampleton`, `AA1 1AA` |
| `ajnewname_*`, `ajoldname_*`, `legalrepresentative_text_1` | the author's real name | `Alex` / `Ada` / `Sample` |
| `minorsnewname_*`, `minorsoldname_*` | a child's name | `Alexis` / `Sample` |
| `parentsdetails_*` | a real name, relationship and address | placeholders as above |
| `csrf-token`, `csp-nonce`, `authenticity_token` | live per-session values | `FIXTURE-CSRF-TOKEN` / `FIXTURE-NONCE` |

Placeholders are chosen to be unmistakably fake and safe to publish: `AA1 1AA` is the GOV.UK
documentation postcode, `01632 960xxx` is the Ofcom range reserved for drama, and `example.com` is
reserved by RFC 2606.

**The scrub was a one-off, and the tool has been removed.** It ran once, replaced all 87 occurrences,
and was then deleted — because its own pattern list ("replace `<real name>` with `<placeholder>`") *was*
the personal data. Keeping it would have meant storing the values it had just removed, so the captures
could be clean while the scrubber leaked. Do not look for it in `test/conformance/fixtures/`.

One lesson worth carrying forward if you ever need to do this again: **use patterns, not a list.** The
first pass enumerated only the literal postcode that had been noticed, and a **second** real postcode
survived in three files — the street and town around it were replaced but the postcode was not. Generic
patterns for postcodes, emails and phone numbers catch what nobody thought to enumerate.

If you re-capture pages from the live service, check them before committing:

```bash
grep -rniE '<your name>|<your email>|<your postcode>' .business_context/MoJ_forms/
```

Two things to keep in mind when reading a capture as a spec:

1. **Prefilled values are session artefacts, not defaults.** The real service renders these fields
   empty. Likewise `/journeytype` carries `checked="checked"` on the **Minor** radio simply because
   that is what the author selected.
2. **Scrubbing preserved structure.** All 57 files, 25 slugs, 341 inputs and the 25-row minor
   check-answers list are intact, and the conformance harness still scores 138/138 parity against
   them — so the captures remain a faithful structural record.
