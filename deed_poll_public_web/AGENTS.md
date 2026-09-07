# How this service gets built

The working agreement for `deed_poll_public_web`, agreed with Steve on 2026-08-05 after phases 0–2
were already built this way. It describes the loop that produced `DECISIONS.md` D4, D7 and D9 — each
of which is the output of an adversarial review that found a blocker.

This file records process. `DECISIONS.md` records what was decided. `REVIEWS/` records what a
reviewer said and what I did about it. `BUILD-PLAN.md` records what is left to build.

> This is outside the Murmur8 pipeline (`.blueprint/agents/` — Alex → Cass → Nigel → Codey).
> That was deliberate: this service is an experiment in working directly in the Claude CLI.
> `.claude/implement-queue.json` and `.claude/pipeline-history.json` stop at 2026-07-29 and are
> not updated for this project. Don't look there for its history.

---

## 1. The two TDD loops

| Loop | Command | Speed | Answers |
|---|---|---|---|
| **Inner** — Jest, inside the app | `cd deed_poll_public_web && npm run test:watch` | seconds | is this function correct? |
| **Outer** — conformance harness, at the repo root | `npm run test:conformance:web` (app on :4000) | ~30s | does it match the spec and fix the named defects? |

The outer loop is the acceptance gate and its tests **already exist and already fail**. The work is
turning red green in a known order, not inventing criteria. The harness lives at the repo root
(`test/conformance/`), not in here, because it measures the *specification* and can be pointed at any
of the three services over HTTP — see `test/conformance/README.md`.

Accessibility is a third, slower loop, run at phase boundaries rather than continuously:

```bash
CHROMIUM_PATH=/.jbdevcontainer/ms-playwright/chromium-1217/chrome-linux/chrome \
  npm run test:conformance:a11y
```

### Never report a blended score

Five separate signals, never averaged. As of 2026-08-05:

```
SPEC GUARD      13/13   100%
PARITY         138/138  100%
INTEGRITY       29/29   100%    (27 from the plan + I-6/I-7 added in Phase 2)
IMPROVEMENTS     5/29    17%    ← phases 4–5 not started; correctly red
A11Y             1/26     4%    ← target-size fails on all 25 captured pages (inherited, not introduced)
Jest           210/210   across 8 suites
```

A build can score 100% parity and 0% improvements: that means it faithfully cloned the defects.
Averaging the two produces a reassuring number that hides the only thing worth knowing.

---

## 2. Implement inline — never in a sub-agent

Implementation happens **in the main conversation**. Read the files, then write them in one
uninterrupted sequence.

**Why:** an implement sub-agent reads too many large files before writing anything, exhausts its
4096-token output budget, and stalls silently having produced nothing. This happened twice on the
Express prototype (`.claude/memory/feedback_implementation.md`) and once to Nigel's test stage, which
died having written nothing — twice, even after trimming its read list.

**Corollary:** if a single file is too large to emit in one response, write it in chunks — a partial
file is recoverable, a dead agent's budget is not. Split *before* attempting, not after failing.

Sub-agents are for **reading and reviewing**, where the output is small and the input is large.
That is the shape the review gate has, and it is why the gate works while an implement agent does not.

---

## 3. The adversarial review gate

Every phase ends with one. It runs **after** both loops are green — a reviewer's time is wasted on
code that does not yet work.

```
implement inline  →  both loops green  →  adversarial review  →  triage
      →  fix what survives  →  re-verify  →  record  →  commit
```

No phase commits with an open blocker.

### Composition: one generalist, phase-specific brief

One reviewer sub-agent per gate, briefed on the standing rules plus **this phase's risk surface**.

Not parallel single-concern lenses. The most valuable finding across three gates was D5.1 — session
middleware mounted before the static handler, leaking ~28KB per anonymous request — which required
seeing the CSRF fix *and* resource use at once. A security-only lens and a performance-only lens each
miss it.

Track record: 4 findings per gate, one BLOCKER in each of phases 0, 1 and 2.

### Independence: cold on framing, given the spec

| Give the reviewer | Withhold |
|---|---|
| the diff or file list under review | `DECISIONS.md` — my rationale |
| the phase's goal from `BUILD-PLAN.md` | my account of why a choice was right |
| the spec (`.business_context/MoJ_forms/`) | |
| how to run both loops, and the app on :4000 | |

**Why withhold the rationale:** handing a reviewer my reasoning invites agreement with it. D7 found
that my justification for the address `maxLength: 100` was **false** — I wrote that it mirrored the
shared schema's `VarChar(100)`, but those columns are unbounded `text`, and it is the *name* columns
that are `VarChar(1000)` while the form's name fields carry no limit at all. The limits were
defensible on their own merits and stayed; the comment was wrong and a Phase 3 author would have
trusted it. A reviewer holding my framing does not catch my framing errors.

The cost is that a cold reviewer sometimes flags a deliberately reproduced spec defect as a bug.
That is cheap to resolve at triage with a citation, and it is the right trade.

### The reviewer brief

Reusable verbatim. Replace the bracketed parts per phase.

> You are reviewing Phase **[N]** of `deed_poll_public_web`, a public-facing GOV.UK service being
> rebuilt from a reverse-engineered spec. Your job is to **find defects a green test suite cannot
> see**. Assume the author is competent and the tests pass — they do. Neither is evidence.
>
> **Under review:** [file list or `git diff` range]
> **The phase's goal:** [one line from BUILD-PLAN.md]
> **Risk surface for this phase:** [the specific list — see below]
>
> **Context you have:** the spec in `.business_context/MoJ_forms/`; `BUILD-PLAN.md`; the app running
> on `:4000`; the harness at `test/conformance/` (`npm run test:conformance:web` from the repo root);
> Jest inside the app (`npm test`).
>
> **You have real tool access. Use it.** Do not review by reading alone:
> - **Attack the running app over HTTP.** Craft the malformed request. Post the empty field, the
>   duplicated field, the array where a string is expected, the oversized file, the lying
>   content-type. Past gates found a minor routed into the adult journey this way.
> - **Falsify the guards.** Break a check deliberately and confirm a test fails, and that the *right*
>   test fails. A passing assertion that cannot fail is decoration.
> - **Check counts, not presence.** Every defect found across three gates was invisible to a green
>   suite for the same reason: the assertion looked at the first match, or at presence rather than
>   count, or at one page rather than all 25.
>
> **Report each finding as:** severity (BLOCKER / MAJOR / MINOR), the file and line, what breaks, and
> **the concrete reproduction** — the request, input or command, and the wrong output you actually
> observed. A finding you have not reproduced must say so explicitly.
>
> **Say so when you cannot find something.** Four findings is the historical average, not a quota. An
> honest "I attacked X and it held, here is what I tried" is more useful than a padded list — and
> inventing a finding costs the author a triage cycle. Roughly one in four findings across past gates
> was wrong on the facts, so state your confidence and cite the source you checked.
>
> Do not fix anything. Report only.
>
> ---
>
> **Open your report with this ledger, exactly these five lines, before anything else:**
>
> ```
> CANARY-IN:   [token A, given below]
> HEAD:        <output of `git rev-parse --short HEAD`>
> SCORES:      <the four harness suite totals you OBSERVED, as pass/total>
> PROBE:       <answer to the probe question below>
> CANARY-OUT:  [token B] + the PROBE value, concatenated with a hyphen
> ```
>
> **Token A:** `[8 hex chars]` · **Token B:** `[8 hex chars]`
> **Probe question:** `[a question answerable only by running something — see the table below]`
>
> If you cannot answer a ledger line, write `UNAVAILABLE` and say why in one line. Do not omit the
> line, and do not guess — an honest `UNAVAILABLE` is a useful signal and a fabricated value is not.
>
> **Write the report to `REVIEWS/phase-N-raw.md` as well as returning it.** Write the ledger there as
> soon as you can answer it, and append each finding as you confirm it — do not hold the whole report
> until the end. Your returned text is a convenience; the FILE is the deliverable.

Phase risk surfaces, so the brief is specific rather than generic:

| Phase | Risk surface to name in the brief |
|---|---|
| 0 Scaffold | CSRF actually validating; middleware ordering; session lifecycle; error-summary anchors resolving |
| 1 Parity | one `<h1>` per page across all 25; composite field parsing; routing edges; abandoned-branch answers |
| 2 Integrity | server-side enforcement vs client hints; partial acceptance; index/bounds coercion; content-type spoofing |
| **3 Submission** | **transaction boundaries and partial writes; reference-number collision and format drift; date coercion silently nulling; PII in logs or URLs; schema drift between the two Prisma clients; what happens to an applicant's 15 pages when the write fails** |
| 4–5 Improvements | copy consistency across every page of a journey; derived-value provenance; legal-mapping assertions staying structure-only |
| 6 Security & a11y | CSP nonces; session store viability; WCAG 2.2 AA across all 25 pages; no-JavaScript operation |

### The context canary

The reviewer runs unsupervised, and its report reaches Steve only through my relay. Two failures are
therefore invisible without instrumentation: a reviewer that **lost the brief** partway through a long
run, and a reviewer that **never actually ran anything** and reviewed by reading alone. The five-line
ledger above detects both. It does **not** detect a third, which Phase 3 hit — the report being
truncated on the way back, taking the ledger with it. See below. Generate fresh tokens per gate —
`openssl rand -hex 4` twice — so a stale token cannot be echoed from a previous review in the same
session.

| Ledger line | Detects | Failure signature |
|---|---|---|
| `CANARY-IN` | the brief arrived intact | altered → the brief was truncated on the way in. *Missing* is ambiguous: it can equally mean the report was truncated on the way **out** — see below |
| `HEAD` | it reviewed the commit I think it did | mismatch → it reviewed a stale tree, or built while the app held `dist/` (§6) |
| `SCORES` | it ran the outer loop, and saw what I see | differs from my run → drift, a stale build, or an orphaned process on :4000 |
| `PROBE` | it executed something, not just read | wrong or `UNAVAILABLE` → findings are reading-only and their reproductions are claims, not observations |
| `CANARY-OUT` | the brief held to the **end** of the run | token B present but PROBE absent → context degraded mid-run; the later findings are the suspect ones |

`CANARY-OUT` is the load-bearing one, and the reason there are two tokens rather than one. Echoing a
token at the top of a report proves only that the agent read the brief's end before it started
working. Requiring token B **concatenated with a value it had to compute** means the ledger cannot be
written until the work is done — so a correct `CANARY-OUT` is evidence the brief survived the whole
run, not just the first turn.

**Probe questions must be cheap, deterministic, and unanswerable from the diff alone.** They are not a
test of skill; they are proof of execution. One per phase, so a probe answer cannot be reused:

| Phase | Probe question | Answer source |
|---|---|---|
| 0–2 (done) | — | — |
| **3 Submission** | `What reference number does a fresh submission allocate, and what does the ReferenceCounter row read afterwards?` | requires posting a real submission and querying Postgres |
| 4–5 Improvements | `How many of the 25 pages contain the literal string "Applicant"?` | requires grepping the rendered output or the page registry |
| 6 Security & a11y | `How many axe violations does the a11y suite report, and on how many pages?` | requires running the Playwright suite |

A probe answer that is confidently wrong is worth more than a finding: it means the reviewer is
reporting things it did not observe, and **every** reproduction in that report needs re-checking
before triage. Record it in `REVIEWS/phase-N.md` and weight the whole gate accordingly.

#### The failure the ledger cannot detect

The ledger travels in the same channel as the findings, so anything that damages the channel damages
the ledger too. On the Phase 3 gate the reviewer's report was **truncated on delivery, twice** — once
on the first return and again on a scoped resend that asked only for the missing part. The five ledger
lines and findings NEW-1 to NEW-6 never arrived. So the instrument built to tell me whether the
reviewer had run anything was the first thing lost, and it failed **silently**: an absent ledger looks
exactly like a reviewer that ignored the brief.

This is the reason for the write-to-`REVIEWS/phase-N-raw.md` instruction above, and the reason it says
to write the ledger and append each finding **as they are produced** rather than at the end. A file
written incrementally survives a truncated return; a report held to the end does not. Treat the
returned text as a convenience and the file as the deliverable.

When the ledger is missing, do not resolve it either way by assumption:

- **Do not reject the review.** Findings NEW-1, NEW-3, NEW-6 and NEW-8 were all real, and NEW-1 was a
  blocker (one double-click, two cases). Discarding an unledgered report would have shipped it.
- **Do not accept its reproductions as observations.** Re-derive each finding independently. Every
  Phase 3 finding that was acted on was reproduced from scratch first.
- **Do not mark the lost findings rejected.** NEW-2, NEW-4 and NEW-5 are recorded as `NOT TRIAGED`,
  because "reviewed and rejected" and "never arrived" are different states and recording the second as
  the first is fabrication. They stay open.
- **Say so in the record.** `REVIEWS/phase-3.md` carries the verdict *execution unproven by the ledger,
  proven by other means* — the gate passed, and the evidence for it was not the instrument's.
- **Re-review the SURFACE; never guess the findings.** Once the lost three were confirmed
  unrecoverable, Steve directed a re-review of the same risk surface, briefed to treat it as
  unreviewed and to attack the existing fixes rather than read them. It returned four more findings,
  all reproduced, one a **blocker introduced by the previous gate's own fix**. Lesson: `NOT TRIAGED`
  is an honest record but it is not a resolution, and "the unread ones were probably minor" was not
  available — two of the five that DID arrive were blockers.
- **Brief the re-run to distrust the fixes.** The regression (RERUN-1) existed only because of a fix
  from the previous gate. A reviewer told merely to "check the surface again" would likely have read
  the new guard and agreed with its comment. Telling it to attack the fixes is what caught it.

#### A fix from a previous gate is not trusted ground

Two of the four re-run findings landed on code the previous gate had just changed. RERUN-1 IS the
NEW-1 fix, and RERUN-3 is a case the NEW-3 fix structurally cannot reach (it bounds a field; the
constraint is on a concatenation of two). So the highest-risk code at any gate N is the code written
to close gate N-1 — it is the newest, the least exercised, and the most likely to carry a confident
comment nobody has yet falsified.

Related and worth acting on: **three times across two gates a comment of mine has asserted a schema
fact that was false** — D7 (claimed the address columns were `VarChar(100)`; they are `text`), NEW-6
(claimed a married minor was unreachable), RERUN-3 (claimed the address columns are unbounded `text`
— true of `applicantAddress*`, false of the `parentAddress*` group that D2 added afterwards). Each
time the comment was believed by the next author, who was me. When writing a comment that asserts
something about `prisma/schema.prisma`, quote the line rather than characterising it, and re-check
the claim whenever a migration lands.

### Reading the reviewer's raw output yourself

The ledger is for me. If you want to check my relay against what the reviewer actually said, sub-agent
turns are written to the session transcript with `isSidechain: true`:

```bash
# every sidechain (sub-agent) turn in the current session, newest session first
ls -t ~/.claude/projects/-IdeaProjects-deed-poll-proto/*.jsonl | head -1 | xargs -I{} \
  node -e 'require("fs").readFileSync("{}","utf8").trim().split("\n")
    .map(l=>{try{return JSON.parse(l)}catch(e){return null}})
    .filter(o=>o&&o.isSidechain)
    .forEach(o=>console.log(o.timestamp, JSON.stringify(o.message?.content).slice(0,400)))'
```

Grep that output for the two canary tokens to find the review and confirm the ledger I reported
matches the ledger the agent wrote.

**But do not rely on this as a recovery route — it silently fails.** `isSidechain: false` on every
record does NOT reliably mean no sub-agent ran. When the Phase 3 relay truncated and I went looking
for the lost findings, the transcript held **zero** sidechain records for a review that demonstrably
happened (1750 lines, `isSidechain` count 0). Whether sub-agent turns are persisted depends on the
harness, and on that run they were not. So the three lost findings were **unrecoverable**: not
truncated, not misfiled — absent.

The consequence is that `REVIEWS/phase-N-raw.md`, written incrementally by the reviewer itself, is the
**only** durable copy of a review. That is not belt-and-braces with the transcript; it is the sole
mechanism. Treat a gate whose raw file is missing as a gate with no evidence, and re-run it.

### Triage: consider before implementing

**A finding is a claim, not an instruction.** Roughly one in four has been wrong. On an earlier
Express-prototype review, two of eight findings were false — one asserted a redirect target that did
not exist, and one asserted an empty-`<dt>` check that *could never fail*, because
`govuk-frontend`'s `summary-list/template.njk` wraps each row in `{% if row %}`, so a falsey
conditional row emits nothing at all.

For each finding, in order:

1. **Read the source it names.** Not my memory of the source, and not the reviewer's summary of it.
2. **Reproduce it.** If the reviewer gave a request, send it. A finding that will not reproduce is
   rejected, and that fact is worth recording.
3. **Assign a verdict** — `ACCEPTED`, `REJECTED` or `DEFERRED`, each with a reason.
4. **For ACCEPTED, ask what class it belongs to.** Most findings are instances. `page-validator.ts`
   skipping content rules for composites was reported as an unbounded address line; the same
   `continue` also accepted a date of 99/99/99999. Fix the class, then check the other members.
5. **Fix, then prove the fix bites** — see the falsification rule in §6.
6. **Re-verify both loops**, not just the test that was failing.

Legitimate rejection reasons, with the citation that supports them:

- deliberate, per a `DECISIONS.md` entry (cite it — e.g. the age/DOB non-cross-check is a spec gap, D7)
- reproduced for PARITY and scheduled for a later phase (cite the D6 table)
- not reproducible as described
- factually wrong about the source (cite file and line)
- true but out of the phase's scope (→ `DEFERRED`, and name the phase)

### When a fix changes scope, say so in the record

`ACCEPTED` findings that move work between phases, change the schema, or alter a harness assertion get
an explicit note in `DECISIONS.md`, because they change what a score means. Phase 2 fixed I-1 (a Phase
4 item) and added two harness tests, so "29/29" stopped being comparable to the previous "26/27" with
nothing saying so. The reviewer's objection was to the silence, not the fix. See §6.

### Changing a harness test needs proof, not judgement

If a harness change makes a failing test pass, that is the exact shape of weakening a test to get
green. Prove the test still fails for the right reason before accepting it — break the thing it
guards, and confirm that test alone goes red. In Phase 1 I changed `routing.test.js` to fill a page's
other required fields before posting a branching answer, and flagged it for scrutiny; the reviewer
confirmed it independently by mis-pointing one edge and seeing that edge alone fail.

### Blocker authority

Fix it, re-verify, record it, commit, and summarise it to Steve afterwards. Do **not** stop mid-phase
to ask.

This differs from Codey's brief in `.blueprint/agents/AGENT_DEVELOPER_CODEY.md`, which stops the
pipeline and waits for approval. The reason is evidence: all three past blockers — a CSRF token
nothing validated, four pages with two `<h1>`s, `remove-file` destroying the applicant's first file
when `index` was blank — were unambiguous mechanical fixes with no policy content. Stopping would have
cost a round trip and produced the same code.

Steve retains the review at commit time: the commit body carries the findings, and `DECISIONS.md`
carries the reasoning.

**Still stop and ask** — with the ❓ emoji, per the root `CLAUDE.md` — when the fix requires a journey
or copy decision, a schema change or migration, moving work between phases, or relaxing a harness
assertion. Those are Steve's calls, blocker or not.

---

## 4. Recording

Three destinations, deliberately separate.

| File | Holds | Audience |
|---|---|---|
| `DECISIONS.md` | what was decided and why; accepted findings worth remembering | anyone picking this up |
| `REVIEWS/phase-N.md` | every finding from that gate, with its verdict and reason | audit trail |
| `BUILD-PLAN.md` | what is left, and any phase whose scope moved | next session |

`DECISIONS.md` is already ~480 lines. Keeping the full findings list out of it is what stops it
becoming a process log instead of a decision record.

### `REVIEWS/phase-N.md` format

```markdown
# Phase N review — YYYY-MM-DD

Reviewer brief: risk surface = [...]. Under review: [diff range].
Findings: N raised · N accepted · N rejected · N deferred.

## Canary ledger

| Line | Reported | Expected | OK? |
|---|---|---|---|
| CANARY-IN | | token A | |
| HEAD | | `<sha>` | |
| SCORES | | 13/13 · 138/138 · 29/29 · 5/29 | |
| PROBE | | `<answer I verified independently>` | |
| CANARY-OUT | | token B + PROBE | |

Verdict on the gate: **trustworthy** / **degraded — findings re-checked** / **execution unproven**.

## F1 — BLOCKER — ACCEPTED
`src/journey/x.ts:42`. What breaks, and the reproduction.
**Verdict:** accepted. Fixed in [commit]. Falsified by: [what was broken, which test failed].
**Class:** instance, or a class — and the other members checked.

## F2 — MAJOR — REJECTED
The claim as made.
**Verdict:** rejected — [reason]. Checked `path/to/file.ts:NN`, which shows [the fact].
```

Rejections are the point of this file. Nothing in D4/D7/D9 records a rejected finding, so the
per-gate accuracy of past reviews is now unrecoverable — three gates of evidence about how much to
trust a reviewer, lost. That is the gap this closes.

**Phases 0–2 are not backfilled.** Only accepted findings survive in D4/D7/D9; inventing the
rejections would be fabrication. `REVIEWS/` starts at Phase 3.

---

## 5. Commit convention

One commit per phase, once both loops are green and the gate is closed. Steve expects the commit
without being asked. Format follows the three existing public-web commits:

```
feat(public-web): <what changed>, <the headline score>

<The most surprising thing found, stated plainly and first — the thing a
reader needs even if they read nothing else.>

  SPEC GUARD      13/13  100%
  PARITY         138/138 100%
  INTEGRITY       29/29  100%
  IMPROVEMENTS     5/29   17%
  Jest           210/210 across 8 suites

<Design decisions worth recording, and why the alternative was rejected.>

<Findings from the adversarial review, with what each one actually broke.>

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
```

Lead with the surprise, not a summary of the task. `8aca395` opens with "uploads did not work at all"
and explains that a multipart body had no parsed `_csrf`, so every upload looked like a forgery. That
is the sentence a future reader needs.

---

## 6. Standing rules

Each of these was learned from a defect that a green suite could not see.

### Prove a guard bites, by falsification

Break the thing deliberately and confirm the *right* test fails. Phase 2: disabling the MIME check
left 28 tests passing and failed `I-6` alone. Phase 1: mis-pointing one routing edge failed that edge
alone. `remove-file.spec.ts` was verified by restoring the original buggy expression and watching 6 of
its 16 tests go red.

Without this step you have a test you *believe* covers something. `I-3` originally carried a comment
saying server-side rejection "cannot be proven without uploading one" — it could, and once it was
actually attempted the harness gained `Session.postFile()` and two real upload tests.

Related: the harness gate `I-req-*` accepts **any 4xx** as valid rejection, so it stays green even if
every page 403s for the wrong reason. `I-req` is a weaker signal than it looks. Recorded so it is not
mistaken for coverage.

### New assertions go in the loop that already iterates all 25 pages

Every defect across three gates was invisible to a green suite for one of three reasons: the assertion
read `.first()`, or checked presence rather than count, or checked one page rather than all of them.
Four pages shipped with two `<h1>` elements while a harness reading `$('h1').first()` stayed green.

So: a page-level assertion belongs in the existing all-pages loop — `error-anchors.spec.ts` and the
`has exactly one h1` check are the pattern. A new one-page test is almost always the wrong shape.

### Record it when work moves between phases

A score is only comparable if its denominator is documented. Fixing a Phase 4 item in Phase 2 and
adding two harness tests in the same pass made "29/29" incommensurable with "26/27", and nothing said
so. Update `BUILD-PLAN.md` in the same commit so a later phase does not reimplement finished work —
Phase 4 no longer needs to fix I-1.

### Fidelity to the spec stops at data integrity

PARITY means rebuilding the service including its defects. It does **not** extend to reproducing a
hole that lets an unusable record reach the database. The captured service pairs "None of the above
apply" with an *optional* text box, so an applicant could submit with no citizenship section at all;
that was fixed in Phase 2 rather than Phase 4. A defect with no parity value — a double space in a
label — has no reproduction value either.

### Know which layer owns an error before writing the handler

This cost two dead ends in opposite directions, and Phase 3 adds a third layer (Prisma).

| Error source | Where it surfaces | Correct handler |
|---|---|---|
| `doubleCsrfProtection` | throws **before** Nest routing | Express error middleware |
| `multer.any()` | surfaces **inside** a Nest route | Nest exception filter |

The tell is the log prefix: `[Nest] ERROR [ExceptionsHandler]` means Nest owns the error, so Express
middleware mounted afterwards is never reached. The first CSRF fix used a Nest filter and did nothing
(the library raises an `http-errors` `ForbiddenError`, not a Nest `ForbiddenException`, so
`@Catch(ForbiddenException)` never fires). The first multer fix used Express middleware and did
nothing. Neither failed loudly.

### Being wrong in a comment is worse than being silent

A false justification becomes the next author's premise. The address-`maxLength` comment claimed to
mirror a `VarChar(100)` column that is actually unbounded `text`. If the reason for a limit is
"defensible on its own merits", write that.

### Build freshness is a real failure mode, now guarded

`nest build` runs with `deleteOutDir: true`, so building while the app holds `dist/` can leave a stale
template being served. This produced **four separate false diagnoses** across phases 1 and 2 — the
harness reporting routing, composition and validation failures that were really an old
`form-page.njk`. Always: stop the app, build, start. `npm run restart` does this.

`start:prod` runs `check-build-fresh.js` and `check-port-free.js`. Two known blind spots: an edit that
preserves mtime slips through, and an **orphaned process** holding :4000 means the new server dies
with `EADDRINUSE` while the old build keeps serving — which produced a false result during a review.
If the harness reports something structurally impossible, suspect the build before the code.

---

## 7. Environment

- Postgres runs in-container as `deedpoll-pg` on :5432. Bring-up and two hard-won Docker gotchas are
  in `.claude/memory/project_local_postgres_docker.md`. **Never point the test suites at Azure** —
  teardown is destructive.
- `power_app_nest` owns every migration. This app runs `prisma generate` only and has no
  `prisma/migrations/` directory and no `prisma:migrate` script, by D1. To change the schema: edit
  `power_app_nest/prisma/schema.prisma`, migrate there, copy the file here, regenerate.
- Ports: **4000** this service · 3000 the Express prototype · 3100 harness fixture mode.
