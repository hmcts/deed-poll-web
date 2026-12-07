import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    passWithNoTests: true,
    // Page tests drive a handler with a bare fake session; the draft round trip is tested where it lives.
    setupFiles: [fileURLToPath(new URL("src/journey/draft-session.test-setup.ts", import.meta.url))],
    // `src/` is the application, and it is now at the repo root. Scope the include to it: each package
    // under `libs/` runs its own `vitest run` through turbo, and a repo-root default glob would run every
    // one of them a second time here — inflating the count the cutover plan measures.
    // This is also what keeps the node:test-based conformance harness out: `test/conformance/a11y/*.spec.ts`
    // matches vitest's default glob, and a stray root `vitest` must not try to run it. It cannot match the
    // include above, so it needs no exclude entry of its own.
    include: ["src/**/*.test.ts"],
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
