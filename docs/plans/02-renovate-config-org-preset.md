# Plan: Extend the mandatory HMCTS renovate preset

## Overview

This repo's **first master build has never succeeded**, and this is the only thing stopping it. Build #1
(2026-09-14 18:12) failed inside `checkoutScm`, before any application code ran:

```
+ grep -iq 'local>hmcts/.github:renovate-config' .github/renovate.json
+ echo 'Renovate config should extend local>hmcts/.github:renovate-config'
+ exit 1

Please note Renovate config is now mandatory in every repo extending default org level config without using
enabledManagers. This change is enforced from 23/09/2023
```

The check is a literal `grep` for the string `local>hmcts/.github:renovate-config` in
`.github/renovate.json` or `renovate.json`. Our file extends `config:recommended` instead, so it fails.

**The fix is one array entry.** It is written down as a plan rather than done ad hoc because adopting the
org preset **changes Renovate's behaviour**, and that consequence deserves to be recorded rather than
discovered next Monday morning.

**Why this matters now.** `hmcts/deed-poll-infra` applied for the first time on 2026-09-15, so the AAT Key
Vault, Postgres and Redis exist. The remaining gate on a first deployment is that no component has ever
published an image or Helm chart — and a component's **first master build** is what publishes them.

### Source material — read these, do not re-derive them

| What | Where |
|---|---|
| The failing check itself | `warnAboutRenovateConfig.groovy` and `renovate-config-check.sh` in `hmcts/cnp-jenkins-library` |
| **What the preset actually does** | `hmcts/.github`, `renovate-config.json` — read it, do not assume |
| A repo of ours that already passes | `../deed-poll-infra/renovate.json` |
| The sibling repo with the same failure and a drifted config | `../deed-poll-admin/.github/renovate.json` — see Task 3 |
| CNP's own guidance | <https://hmcts.github.io/cloud-native-platform/guides/automated-dependency-updates.html> |

### Decisions already taken — implement these, do not revisit

1. **Add the preset; do not replace this file.** `deed-poll-infra`'s `renovate.json` is four lines because
   Terraform needs nothing else. This repo's config carries deliberate, commented rules — the Node grouping,
   the `@types/node` ceiling, never-automerge-a-major — and every one has a stated reason. **Keep them all.**
2. **The preset goes first in `extends`.** Renovate merges in order and later entries win, so listing it
   first keeps our own overrides authoritative. That is the intent: adopt the org baseline, keep our rules.
3. **Keep `config:recommended` as well.** The preset extends `config:base`, which is the older name for
   broadly the same thing; dropping `config:recommended` is a behaviour change this plan is not making.
   Two overlapping presets are harmless — the check cares only that the org one is present.
4. **Do not "fix" the `regexManagers` spelling in this task.** It is deprecated in favour of
   `customManagers`, and `deed-poll-admin` already uses the newer form — but that is a separate concern with
   its own risk, and Task 3 records it rather than doing it.

### Two consequences of adopting the preset — expected, not defects

Read `hmcts/.github`'s `renovate-config.json` before starting. Adopting it brings:

- **A schedule.** `"schedule": "after 7am and before 11am every weekday"`. Renovate currently opens PRs
  whenever it likes; afterwards it will only do so on weekday mornings. Also `"timezone": "Europe/London"`
  and a `dependencies` label on every PR.
- **A dependency dashboard issue** (`:dependencyDashboard`), which Renovate will open in this repo. That is
  a new GitHub issue appearing by itself — expected.

Neither is a reason not to do this: the preset is mandatory and the build cannot pass without it. They are
written here so nobody treats them as a regression.

### Constraints

- **No application code, no test changes, no dependency upgrades.** This plan edits exactly one file.
- **Valid JSON matters more than tidiness.** A malformed `renovate.json` fails the same build differently.
- The check accepts `.github/renovate.json` **or** `renovate.json`. Ours is at `.github/renovate.json`;
  leave it there and do not add a second one.

## Validation Commands

- `yarn lint`
- `yarn build`
- `yarn test`

> Every task. **None of them reads `renovate.json`**, so this plan must not change their result — they are
> the guard against a task straying beyond its scope, not proof the fix works. Take the baseline counts from
> `master` before Task 1 and compare, rather than assuming a number.
>
> Proof the fix works is Task 2's `grep`, which is exactly what the pipeline runs.

## Tasks

### Task 1: Extend the org preset

- [x] In `.github/renovate.json`, change `"extends": ["config:recommended"]` to:

      ```json
      "extends": [
        "local>hmcts/.github:renovate-config",
        "config:recommended"
      ]
      ```

      Preset first, per decision 2. **Change nothing else in the file** — not `automerge`, not `node`, not
      `regexManagers`, not `packageRules`, not `constraints`

      Done as a single-line array (`["local>hmcts/.github:renovate-config", "config:recommended"]`) because
      Biome formats it that way; the entries and their order are as specified. `git diff --stat` is
      `1 file changed, 1 insertion(+), 1 deletion(-)` — nothing else moved
- [x] Confirm the file is still valid JSON:
      `node -e "JSON.parse(require('fs').readFileSync('.github/renovate.json','utf8')); console.log('valid')"`
      — printed `valid`
- [x] Confirm nothing else was lost:
      `node -e "const c=require('./.github/renovate.json'); console.log(c.regexManagers.length, c.packageRules.length)"`
      must print `2 5`, the counts on `master` before this change — printed `2 5`, and the same command run
      against `git show master:.github/renovate.json` also printed `2 5`
- [x] Run the validation commands — `yarn lint` 8/8 tasks, no fixes applied; `yarn build` 8/8 tasks;
      `yarn test` 14/14 tasks, 458 web tests and 124 cloud-native-platform tests passing, 0 failures
- [x] Mark completed

### Task 2: Prove it passes the check the pipeline actually runs

- [x] Run the pipeline's own test verbatim — this is the whole point of the plan:

      ```bash
      grep -iq 'local>hmcts/.github:renovate-config' .github/renovate.json && echo PASS || echo FAIL
      ```

      It must print `PASS` — printed `PASS`
- [x] Run the other branch of the same script, which decides *whether* the check applies:
      `grep -iq enabledManagers .github/renovate.json && echo "skipped" || echo "check applies"`.
      Expect **`check applies`** — we are passing the check, not opting out of it. If a task ever makes this
      print `skipped`, it has taken the wrong route: `enabledManagers` narrows Renovate to named managers and
      would silently stop most updates — printed `check applies`
- [x] Record in this plan that the fix is **unverified against a real build**, and that this is expected:
      `build.hmcts.net` is behind Azure AD App Proxy and unreachable from the devcontainer, so triggering and
      reading the master build is Steve's. **Do not attempt it** — recorded below, and not attempted
- [x] Mark completed

#### Verification status

The fix is **verified against the check, unverified against a real build**, and that is the intended end
state of this plan.

- **Verified here.** Both branches of `renovate-config-check.sh` were run verbatim against
  `.github/renovate.json` on this branch: the preset grep prints `PASS`, and the `enabledManagers` grep
  prints `check applies` — so the check runs and we satisfy it rather than opting out. That grep pair *is*
  the gate that failed build #1 inside `checkoutScm`; nothing else in that step reads this file.
- **Not verified here.** No master build has run with this change. `build.hmcts.net` sits behind Azure AD
  App Proxy and is unreachable from the devcontainer, so triggering the build and reading its log is Steve's
  — deliberately **not attempted** from here. Until that build runs, "the first master build now gets past
  `checkoutScm`" is an inference from the check's source, not an observation.
- **The validation commands prove nothing about this fix.** `yarn lint` (8/8, no fixes applied),
  `yarn build` (8/8) and `yarn test` (14/14 — 458 web, 124 cloud-native-platform, 0 failures) all pass and
  none of them reads `renovate.json`. They are the guard against scope creep, as the Validation Commands
  section says.

### Task 3: Record what was deliberately not changed

No code changes. This task exists because the next reader of these two files will notice the difference and
should not have to work out whether it is significant.

- [x] Append a short note to this plan comparing this file with
      `../deed-poll-admin/.github/renovate.json`. Both have the same intent and the same two custom
      managers, but they use **different Renovate API vintages**:

      | | this repo | `deed-poll-admin` |
      |---|---|---|
      | managers key | `regexManagers` | `customManagers` (with `"customType": "regex"`) |
      | file matching | `fileMatch` | `managerFilePatterns` |

      `regexManagers`/`fileMatch` are the **deprecated** spellings. They still work, which is why this is a
      note and not a task — done below, with one correction to this task's own premise: the two files do
      **not** carry the same two managers. `deed-poll-admin` has three
- [x] State the risk of aligning them, so a future decision is informed rather than cosmetic: the newer
      `managerFilePatterns` takes **regex-delimited** strings (`"/^\\.nvmrc$/"`) where `fileMatch` takes bare
      ones (`"^\\.nvmrc$"`). Copying a pattern across without the delimiters silently matches nothing, and a
      manager that matches nothing **fails open** — no error, just no Node updates. That is why it is not
      being done inside a plan whose validation commands cannot detect it — recorded below
- [x] Note that `packageRules` here references `"matchManagers": ["regex", "nvm"]`, so any future move to
      `customManagers` must check whether `regex` is still the right manager name to match on — recorded
      below, and the sibling repo already answers it: it uses `custom.regex`
- [x] Mark completed

#### What differs from `deed-poll-admin`, and why it stays that way

Read against `../deed-poll-admin/.github/renovate.json` on 2026-09-15. Both files now open identically —
same `$schema`, same `"extends": ["local>hmcts/.github:renovate-config", "config:recommended"]`, same
`automerge: true`, same five `packageRules` descriptions, same `constraints.node: ">=22"`. The intent is the
same in both. What differs is the **Renovate API vintage** they are written in, plus one manager this repo
has no use for.

| | this repo | `deed-poll-admin` |
|---|---|---|
| managers key | `regexManagers` (2 entries) | `customManagers` (3 entries), each `"customType": "regex"` |
| file matching | `fileMatch: ["^\\.nvmrc$"]` | `managerFilePatterns: ["/^\\.nvmrc$/"]` |
| grouping rule matches | `"matchManagers": ["regex", "nvm"]` | `"matchManagers": ["custom.regex", "nvm"]` |
| top-level `node` block | `"node": { "enabled": true }` | absent |

`regexManagers` and `fileMatch` are the **deprecated** spellings of `customManagers` and
`managerFilePatterns`. They still work — Renovate has not removed them — so this is a note rather than a
task, per decision 4.

**The third manager's absence here is correct, not drift.** It updates `node-version:` in
`.github/workflows/*.y[a]ml`, and this repo has no `.github/workflows` directory at all — CI is Jenkins
(`Jenkinsfile_CNP`), not GitHub Actions. Adding it here would create a manager that matches nothing. The two
managers this repo does have both have something to match: `.nvmrc` (currently `24.21.0`) and `Dockerfile`.

**The trap, if anyone aligns them later.** These are not interchangeable strings.
`managerFilePatterns` takes **regex-delimited** values (`"/^\\.nvmrc$/"`) where `fileMatch` takes bare ones
(`"^\\.nvmrc$"`). Copying a pattern across without adding the `/…/` delimiters silently matches nothing, and
a custom manager that matches nothing **fails open** — Renovate logs no error and raises no PR; the Node
updates simply stop arriving. Nothing in this repo would notice. `yarn lint`, `yarn build` and `yarn test`
do not read this file, and the pipeline's only check on it is the preset `grep` from Task 2. The failure
surface is "we quietly stopped getting Node updates", discovered whenever someone next looks.

**And a second edit the same migration needs.** The "Group all Node.js version updates" rule matches on
`"matchManagers": ["regex", "nvm"]`. Under `customManagers` the manager is named **`custom.regex`**, not
`regex` — which is exactly what `deed-poll-admin` uses, so the question this task raised is already answered
by the sibling. Renaming the managers key without also changing this rule leaves the grouping rule matching
neither custom manager: the `nvm` half keeps working, the Dockerfile-sourced update stops being grouped
under `Node.js version`, and the rule's `enabled: true` stops applying to it. Again no error — a
second silent, fail-open change from the same edit.

So a future alignment is three coordinated changes, not a rename: the key, the delimiters on every pattern,
and the `matchManagers` value. It wants its own plan and a way to observe the result (a Renovate dry-run
log, or watching for the next Node PR), which is precisely what this plan cannot provide.

## Deliberately not in this plan

- **The ACR registry nagger.** It fails `deed-poll-api`, not this repo — this repo's Dockerfile and chart
  already use `hmctsprod`. It has its own plan there.
- **Migrating `regexManagers` to `customManagers`.** See Task 3 for why, and for the specific trap.
- **Dropping `config:recommended`,** or otherwise tuning what the preset brings in. Decision 3.
- **Reconciling the schedule or the dashboard issue.** Expected consequences, documented above.
- **Triggering or verifying the master build.** Not possible from here.
