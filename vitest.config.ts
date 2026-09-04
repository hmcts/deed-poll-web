import tsconfigPaths from "vite-tsconfig-paths";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    passWithNoTests: true,
    // The conformance harness is node:test-based and driven by its own scripts
    // (yarn test:conformance*). Its a11y spec matches vitest's default spec glob, so
    // exclude it here — a stray root `vitest` must not try to run it.
    exclude: [...configDefaults.exclude, "test/conformance/**"],
    coverage: {
      reporter: ["lcov", "text"],
      reportsDirectory: "coverage",
    },
  },
});
