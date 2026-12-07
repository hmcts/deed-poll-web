---
paths: [libs/**/src/**/*.ts, src/api/**/*.ts, src/submission/**/*.ts, src/payment/**/*.ts]
---

# Domain logic and the API boundary

**This repo has no backend.** It used to: the template shipped an `apps/api` Express JSON API and a Prisma
package, and this file was 700 lines of route handlers, ORM queries, transaction patterns and HTTP status
tables for them. All of it was deleted in `docs/plans/jenkins-pipeline-cutover.md` — nothing consumed the
API, and this service has no database. Do not reintroduce either. If you find yourself writing a route that
returns JSON, or reaching for an ORM, you are working in the wrong repo: that is `deed-poll-api`.

What lives here instead is domain logic in `libs/`, and one HTTP adapter.

## Domain logic in `libs/`

Feature libs hold **pure functions** — validation, branching, derivation, formatting. No Express, no
`req`/`res`, no I/O. That is what makes them testable without a server and reusable from more than one
page.

```typescript
// libs/deed-poll-journey/src/journey/citizenship-derivation.ts
export function deriveSection(dateOfBirth: string, placeOfBirth: string): DerivedSection | null {
  // …
}
```

Rules:

- Group by feature (`journey/`, `payment/`), never by type (`models/`, `services/`, `utils/`).
- Keep types in the file that uses them. No `types.ts`.
- Consts at the top, exported functions next, helpers in call order, types at the bottom.
- Immutable by default. No side effects, no mutation of arguments, no hidden global state.
- Co-locate tests (`citizenship-derivation.test.ts` beside `citizenship-derivation.ts`).
- Do not export an internal function only so a test can reach it.

The journey engine has its own rule: **journey pages are data plus copy, not controllers.** See
`.claude/rules/frontend.md`, "Journey Pages", before adding a page.

## The `deed-poll-api` boundary

Every call to `deed-poll-api` goes through **one** adapter,
`libs/deed-poll-api-client/src/api/client.ts`. Nothing above it may know the API exists.

- **`wire.ts` and `src/mock/` are deliberately not exported** from the package index. The snake_case wire
  shape is an implementation detail; re-exporting it would let a page reach past the adapter for a raw
  response.
- **The adapter never throws.** It returns `ApiResult<T>` — `{ ok: true, data }` or
  `{ ok: false, error: { kind, message, fieldErrors? } }`, where `kind` is one of `validation`,
  `not-found`, `conflict`, `unavailable`, `timeout`, `invalid-response`, `unknown`. A rejected or
  unreachable API is an ordinary journey state a page renders as copy — not an exception, and not a 500.
- **`error.message` is for logs and is never rendered.** Pages carry their own `en` and `cy` copy for each
  outcome. Rendering an API message would put untranslated, possibly internal text in front of a citizen.
- **Changing the contract means changing `openapi.yaml` first**, then the adapter, then the in-memory mock.
  `src/api/contract.test.ts` fails if the spec and the adapter drift.
- Every operation requires a `ServiceAuthorization` header and **the adapter does not yet send one** — see
  `docs/external-dependencies.md`. Do not close that with a static token in an environment variable.

## Validation is server-side, or it is not validation

An `accept` attribute, a `required` marker or a `maxlength` is a hint to a cooperative browser. The rule
has to hold against a crafted POST:

- Required fields reject an empty post.
- Upload limits (size, count, type) are enforced when the multipart body is parsed —
  `src/security/parse-multipart.ts`.
- An application cannot submit without the state that makes it valid, e.g. a citizenship section.

`yarn test:conformance:integrity` is the suite that asks exactly this, and it is the conformance score most
worth keeping green.

## Handling applicant data

- It belongs in the `deed-poll-api` draft (the session holds only the draft id). Nowhere else in this repo, and never on disk.
- **Never log it**, and never widen a diagnostic route to include it. `src/pages/__conformance/` returns
  the citizenship record and nothing from `state.answers`, and 404s under `NODE_ENV=production` — copy that
  shape if you ever add another.
- Ids that reach a URL must be unguessable. `GET /applications/{id}` returns personal data, so a sequential
  id would make the store enumerable.

## Anti-patterns

- ❌ A JSON API route, or any `res.json` outside a health/diagnostic path
- ❌ An ORM, a migration, a connection pool, or a database secret in the chart
- ❌ `fetch` to `deed-poll-api` from anywhere but the adapter
- ❌ `try`/`catch` around an adapter call — it does not throw; branch on `result.ok`
- ❌ Rendering `error.message` to the citizen
- ❌ Express types or `req`/`res` inside a `libs/` domain function
- ❌ A class where a function would do. No shared mutable state
