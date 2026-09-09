# Testing Strategy

- **Unit/Integration Tests**: Vitest, co-located with source (`*.test.ts`)
- **E2E Tests**: Playwright in `e2e-tests/`
- **Accessibility Tests**: Axe-core with Playwright
- **Test Scripts**: All packages must use `"test": "vitest run"`
- **Coverage**: Aim for >80% on business logic

## Arrange-Act-Assert Pattern

All tests must follow the AAA pattern for clarity and consistency:

1. **Arrange**: Set up test data, mocks, and preconditions
2. **Act**: Execute the code under test
3. **Assert**: Verify the expected outcome

## Unit Test File Pattern

There is no database to mock in this repo. The boundary a unit test almost always mocks instead is
`@hmcts/deed-poll-api-client` — the one adapter — and the thing to remember about it is that **it never
throws**: it returns `ApiResult<T>`, a discriminated union, so a rejected or unreachable API is a value
your code has to handle, not an exception. Test both arms.

```typescript
// submit.test.ts (co-located with submit.ts)
import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitApplication } from "@hmcts/deed-poll-api-client";
import { submit } from "./submit";

// Mock the bare specifier, and import it the same way in the module under test. `vitest.config.ts`
// deliberately carries no `vite-tsconfig-paths`: rewriting the specifier to `libs/…/src` would stop it
// matching this registration, the real adapter would run, and the test would hit a live timeout.
vi.mock("@hmcts/deed-poll-api-client");

describe("submit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return the reference when the API accepts the application", async () => {
    vi.mocked(submitApplication).mockResolvedValue({
      ok: true,
      data: { id: "a-1", reference: "KBDP2026-000123", status: "submitted", submittedAt: "2026-09-09T09:00:00Z" }
    });

    const result = await submit("a-1");

    expect(result).toEqual({ outcome: "submitted", reference: "KBDP2026-000123" });
  });

  it("should report unavailable rather than throw when the API cannot be reached", async () => {
    vi.mocked(submitApplication).mockResolvedValue({
      ok: false,
      error: { kind: "unavailable", message: "connect ECONNREFUSED" }
    });

    const result = await submit("a-1");

    expect(result).toEqual({ outcome: "unavailable" });
  });
});
```

Note the failure shape: `{ ok: false, error: { kind, message } }`, where `kind` is one of `validation`,
`not-found`, `conflict`, `unavailable`, `timeout`, `invalid-response` or `unknown`. `message` is for logs
and is **never rendered** — pages carry their own `en` and `cy` copy for each outcome.

Two other things worth testing that this repo has learned the hard way, both because they fail silently in
a deployed environment rather than locally — see `src/deployment-chart.test.ts` and `src/pipeline.test.ts`:

- **Configuration the app reads from the chart.** `getPropertiesVolumeSecrets` swallows a chart it cannot
  find and returns an empty alias map, so every secret arrives under the wrong name and nothing crashes.
- **Scripts a pipeline stage invokes.** A missing `test:a11y` fails the Jenkins test stage; yarn exits
  non-zero on `Couldn't find a script named …` and the library turns that into an error.

## Test Naming Conventions

- Use descriptive names that explain the behavior being tested
- Format: `should [expected behavior] when [condition]`
- Group related tests with nested `describe` blocks

## E2E Testing

E2E tests live in `e2e-tests/` and use Playwright.

Write E2E tests when adding a new page or user journey. Test the happy path only.

`yarn test:e2e` runs in **no pipeline stage**, and that is a limitation rather than an oversight: every
journey spec drives the in-memory `deed-poll-api` mock through its control endpoint on `:3200`, and that API
is not deployed. The subset that *can* run after a deploy is tagged **`@smoke`**
(`e2e-tests/tests/smoke.spec.ts`) and is what `yarn test:smoke` runs — so if you add something whose
absence would make a deployed pod unusable rather than merely wrong, tag it. `docs/PIPELINES.md` has the
detail.

For detailed E2E testing patterns and guidelines, see `.claude/rules/e2e-testing.md`.

## Conformance

`test/conformance/` is separate from all of the above and is **not** part of `yarn test`. It measures the
rebuild against the captured spec in `.business_context/MoJ_forms/`, most suites start red by design, and a
blended score is meaningless — a build can be 100% parity and 0% improvements, meaning it faithfully cloned
every known defect. Do not move either directory: the harness resolves the spec relative to the repo root.
See `docs/conformance.md`.
