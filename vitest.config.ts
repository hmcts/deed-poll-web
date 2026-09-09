import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    passWithNoTests: true,
    // `src/` is the application, and it is now at the repo root. Scope the include to it: each package
    // under `libs/` runs its own `vitest run` through turbo, and a repo-root default glob would run every
    // one of them a second time here — inflating the count the cutover plan measures.
    include: ["src/**/*.test.ts"],
    // The conformance harness is node:test-based and driven by its own scripts
    // (yarn test:conformance*). Its a11y spec matches vitest's default spec glob, so
    // exclude it here — a stray root `vitest` must not try to run it.
    exclude: [...configDefaults.exclude, "test/conformance/**"],
    coverage: {
      reporter: ["lcov", "text"],
      reportsDirectory: "coverage"
    }
  }
});

// Deliberately no `vite-tsconfig-paths`: the `paths` mappings in tsconfig.json point at each package's
// `src/`, and applying them here rewrites a bare `@hmcts/deed-poll-api-client` import inside the module
// under test while `vi.mock("@hmcts/deed-poll-api-client")` stays registered against the bare specifier.
// The two stop matching and the real client runs. Let Node resolve the workspace symlinks instead, which
// is what this suite did before the app moved to the repo root.
