# Handover — the CCD decision and what it does to Fees & Pay

Written **2026-09-22**, from a session that started as "finish Task 5" and ended in an architecture
decision. **Read this before touching `docs/plans/fees-and-pay-2-web-cutover.md`.**

Everything below was measured in cloned source unless it says otherwise. Where something is *not* verified
it says so — those are the claims to check rather than repeat.

## 1. The decision: CCD is no longer expected of this service

**Steve withdrew the expectation on 2026-09-22.** That matters more than it sounds, because the expectation
was the *only* thing holding CCD in the design.

`deed-poll-admin/.business_context/DEED_POLL_API_PLAN.md` question 3 had closed this on 2026-09-04 with "CCD
is expected of this service", recording that **no technical purpose for CCD beyond documents was ever
identified** and that "had documents been the sole driver, Azure Blob would have been days of work with no
external critical path and no second language". That entry now carries a dated **REOPENED 2026-09-22** note
pointing here and at the ADR.

**Write-up:** `deed-poll-documentation/decisions/0005-whether-to-drop-ccd-and-store-documents-in-azure-blob.md`
— still `status: proposed`, because it was written before the answer came. **First job next session: update it
to a decision and rework the running order**, which currently assumes a four-link chain that no longer exists:

> ~~case type and jurisdiction onboarded → api plan 02 (CCD) → api plan 01 (Fees & Pay) → web Phases B and C~~

Dropping CCD removes the Java/`ccd-config-generator` SDK requirement, the five hand-built
`/ccd-persistence/*` endpoints, Elasticsearch indexing, Work Allocation publishing, a retain-and-dispose
reaper, plans 02 and 03, and the unraised case-type onboarding request.

## 2. Fees & Pay never needed CCD — three findings that each correct a natural assumption

Measured in `apps/payment/ccpay-payment-app`:

- **Nothing on the card path dereferences the case number.** `ServiceRequestDto` validates
  `ccd_case_number` with `@Pattern(regexp = "^[0-9]{16}")` and `@NotNull`, and that is the whole check.
  `CcdDataStoreClientService.getCase()` exists in `model/` and **has no callers anywhere in the repo**.
- **Case Payment Orders are not on the card path.** `ServiceRequestController` contains no CPO reference;
  `CpoServiceClient` is reached only from `CasePaymentOrdersController`, a separate surface. An earlier
  worry about `CasePaymentOrder.caseId` being a `Long` was a false alarm.
- **No payment data is ever in CCD.** It is all in ccpay's own 19-entity schema (`Payment`, `PaymentFee`,
  `PaymentFeeLink`, `FeePayApportion`, `Remission`, `StatusHistory`, …).

The card journey is three endpoints — `POST /service-request`,
`POST /service-request/{ref}/card-payments`, `GET /card-payments/{ref}/status` — and the whole mandatory
contract is six fields: `ccdCaseNumber` (16-digit regex), `caseReference` (`@NotBlank`, **the service's own
reference, a first-class column**), `callBackUrl`, `hmctsOrgId`, `casePaymentRequest` (`action` and
`responsibleParty`, both free text) and `fees`.

**The XUI payment screens are not a cost of dropping CCD.** `ccpay-bubble` routes on
`payment-history/:ccdCaseNumber`, takes the number as a *string in a URL*, and reads ccpay's own APIs —
never CCD. What prevents deed poll using it is that **deed-poll appears nowhere in XUI** (grepped) and the
programme built a bespoke caseworker app instead. Those screens were already unavailable.
*Unverified:* whether bubble strictly requires XUI hosting/auth or could be linked standalone.

## 3. The synthetic 16-digit `ccd_case_number` — yes, derivable from our reference

`deed-poll-api`'s `ReferenceNumbers.java`: `{prefix}{year}-{serial}` — prefix `KBDP`/`KBDR`, 4-digit year,
5-digit zero-padded serial, **from a counter shared per-year across DP and DR**.

That shared counter is what makes the derivation clean: **year + serial is already uniquely identifying**
and the prefix carries no identity. It is also stable in exactly the way Fees & Pay demands — a DP↔DR type
flip re-prefixes *without renumbering*, and a Date Received edit does not renumber. So nine digits of the
existing reference are a stable per-application key, satisfying stop gate 2's "stable per application, not
per payment attempt".

Proposed shape: **7-digit reserved prefix + 4-digit year + 5-digit serial = 16.**

**Fees & Pay already use reserved-prefix synthetic numbers.** Their own functional-test generator
(`ServiceRequestFixture.generateUniqueCCDCaseReferenceNumber`) is `"111122%04d%04d%02d"` — a constant
6-digit prefix plus 10 random digits. So this is their convention, not our invention.

### The prefix must be agreed by Fees & Pay, and here is why

`ccd_case_number` is **indexed but not unique** — `CREATE INDEX`, not `CREATE UNIQUE INDEX`, on
`payment_fee_link` and `fee`, plus non-unique `@Index` on `Payment` and `Remission`. And **every lookup is
`findByCcdCaseNumber(String)` with no scoping by `service_type` or `s2s_service_name`** — on
`Payment2Repository`, `PaymentFeeRepository`, `PaymentFeeLinkRepository` and `ServiceRequestDomainService`
— in a database shared by every CFT service.

So a collision with another service's real CCD reference would **not** be rejected. It would silently
return their payments alongside ours. The reserved prefix is the only thing preventing that, which is why
choosing it ourselves is not safe.

Two more flags to carry into that conversation:

- **It is enumerable.** Prefix + `2026` + `00001…99999` is trivially walkable, and `MIGRATION_PLAN.md`
  already warns the sequential reference "must never become an access credential when the citizen portal
  arrives". Acceptable while it is only a key in ccpay behind caseworker auth; not acceptable if anything
  ever exposes payment data keyed on it.
- **Real CCD references carry a check digit and ours would not.** ccpay only regex-checks, so it will not
  object. *Unverified:* whether any downstream finance consumer validates one.

## 4. Documents on Azure Blob — and the AV assumption that was wrong

The assumption going in was that AV comes with Azure Blob. It does not.

- **Malware scanning is Microsoft Defender for Storage's *Standard* tier** — an opt-in paid extension, not
  a property of Blob Storage, and **asynchronous** on upload, so quarantine handling would be ours.
- **It is enabled nowhere in the estate.** An Azure Resource Graph query over
  `microsoft.security/pricings` returned **35 of 35 subscriptions on `Free`**, no `subPlan`, no extensions
  — including `DCD-CNP-DEV` (`1c4f0704-a29e-403d-b719-b90c34ef14c9`), where deed-poll's AAT resources live.
- **We would not inherit dm-store's protection.** Per
  `cft-workspace/apps/ccd/docs/explanation/document-extension-validation.md`, **Palo Alto AV sits upstream
  of DM Store at infrastructure level** — "in front of the dm-store ingress and configured per environment,
  not in dm-store itself". It is bound to that ingress, not to blob storage. *(That page marks the claim
  `CONFLUENCE-ONLY` — documented, not visible in dm-store source.)*

Three gates would be rebuilt, not avoided: the AV scan; dm-store's **extension allow-list plus Tika MIME
allow-list** (the only application-layer gate — **CDAM validates no file content at all**); and CDAM's
case-scoped permission checks, hash-token tamper detection and TTL/attach lifecycle.

### The pattern to copy exists in the estate

**bulk-scan's `blob-router-service`** does precisely this: detect a new blob in the untrusted storage
account → verify the supplier signature → **run antivirus scanning** → dispatch to a container in the
trusted account, with `ERR_AV_FAILED` as a first-class error code and a notification back to the supplier
(`apps/bulk-scan/docs/explanation/envelope-processing.md`). Untrusted container → scan → clean container,
with an explicit quarantine state rather than a scanned-in-place blob. It needs no paid Defender tier.

**Unverified, and this is the main open item:** that flow is documented `CONFLUENCE-ONLY`, and the doc
itself notes **`blob-router-service` is not cloned locally**, so neither the code path nor which scanner it
uses has been checked. Nothing else in the cloned estate references ClamAV or any antivirus client.
**Suggested first action: add `hmcts/blob-router-service` to `cft-workspace/workspace.yaml`** and read it —
that decides "copy an existing pattern" versus "build one".

## 5. Where this repo actually stands

Unchanged by the above, and all on `master`:

- **Phase A of `fees-and-pay-2-web-cutover.md` is complete** — Task 1 (S2S token provider), Task 3
  (redirect boundary, one Playwright item open), Task 5 (deployment configuration, merged as #58).
- **Task 2 is 4 of 8 items**, merged as #59. The substantive change was making the payment-state mapping
  exhaustive — `unmappedPaymentStatus(status: never)` — so a state the backend adds fails `tsc` instead of
  silently becoming `checking`. Three items were closed by verification with what-was-checked recorded.
  Four remain blocked on a published citizen contract: the api's spec has **26 paths — 20 caseworker, 5
  judicial, 1 root, zero citizen**.
- **Two `[~]` checkboxes** (Task 5's 3 and 5) are deliberately not ticked: `PAYMENT_REDIRECT_ORIGINS`
  cannot be set or made a startup gate while the real GOV.UK Pay origins are owed. Reversing that is
  recorded in the plan and in `src/deployed-configuration.ts`'s docblock.

## 6. Next session — suggested order

1. **Update ADR-0005 to a decision** and rework the running order without the CCD chain.
2. **Clone `blob-router-service`** and establish whether its AV step is reusable.
3. **Take the prefix question to Fees & Pay**, with the non-unique/unscoped collision evidence — that is
   what makes it their decision rather than ours.
4. **Three Fees & Pay onboarding PRs are still unraised** and are independent of all of the above: the
   `ccpay-payment-app` trusted-S2S entry, the per-environment `cnp-flux-config` lists
   (`apps/fees-pay/ccpay-payment-api/{env}.yaml`, a single comma-separated string; AAT has 26 names and
   `deed_poll_api` is not among them), and the key mapping. Note `platops/cnp-flux-config` was **659
   commits behind origin** — pull before editing.
5. **Two Jenkins re-runs still need Steve** — `deed-poll-infra` `27b36ad` first (it creates
   `web-s2s-secret`, confirmed absent from the `deed-poll-aat` vault, and this repo's chart names it), then
   `deed-poll-web` `a63c707`. Both errored first-attempt with "This commit cannot be built"; a log is worth
   more than a re-run.
6. **12 Dependabot alerts on this repo's master** (9 high, 3 moderate), reported on push.
