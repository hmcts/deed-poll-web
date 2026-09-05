# Fixes that belong upstream in `hmcts/expressjs-monorepo-template`

This repo was scaffolded from
[`hmcts/expressjs-monorepo-template`](https://github.com/hmcts/expressjs-monorepo-template) and carries
its `libs/@hmcts-cft/*` packages as workspace copies. **Those copies are replaced when the repo is
re-scaffolded**, so a fix applied only here is lost without warning — the symptom returns and the commit
that fixed it is still in the history, which is the worst way to lose a fix.

Every change made to a `@hmcts-cft/*` lib is therefore recorded here, with enough detail to raise the
upstream PR from this file alone. Delete a row once it is merged upstream and the version carried here
includes it.

## `@hmcts-cft/express-govuk-starter`

### `configureHelmet` had no way to allow a cross-origin `form-action`

**Raised by:** plan 01 task 10 — the end-to-end journey test, which is what found it. Every unit and
HTTP-level test of the payment hand-over passed; only a real browser refuses the redirect.

**The defect.** `configureHelmet` set no `formAction` directive, so helmet's default of `form-action
'self'` applied. Chrome enforces `form-action` against **every hop of a form navigation's redirect
chain**, including a `303` chosen by the server and including same-origin intermediate hops. A service
that hands the browser to a payment provider or an identity provider from a POST is therefore blocked,
and blocked invisibly: there is no server-side trace at all, the console message names the form's own
action URL rather than the redirect that was refused, and the page simply re-renders as though the button
did nothing. A template whose only documented journey is an internal form cannot notice this.

**The change.** `SecurityOptions` gains `formActionSources?: string[]`, and the directives gain
`formAction: ["'self'", ...formActionSources]`. `'self'` is always first, so naming a third party can
never stop the app's own forms working, and the directive is now set explicitly rather than inherited —
the inherited default is right for a service that never posts off-site and silently wrong for one that
does.

**Files:** `libs/express-govuk-starter/src/helmet/helmet-middleware.ts`, and two cases in
`helmet-middleware.test.ts`.

**Consumed by:** `apps/web/src/app.ts`, from `apps/web/src/payment/payment-origins.ts`.

**Worth suggesting alongside the PR:** the template's own e2e suite would not have caught this, because
the onboarding example never leaves the app. A note in the template's security docs — that a service
posting off-site must set `formActionSources` — is the cheaper half of the fix.
