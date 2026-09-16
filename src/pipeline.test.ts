import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The Jenkins side of the contract `deployment-chart.test.ts` pins the chart side of. Everything asserted
// here fails on a real pipeline run rather than locally — a wrong `component` looks for a chart directory
// that is not there, a missing `test:a11y` fails the test stage, and a `charts/` entry in `.dockerignore`
// would leave the image without the values file the application reads its secret aliases from. None of it
// is reachable from a test that only imports application code, so it is asserted from the files.
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(APP_DIR, "..");

// Pinned to the version `hmcts/deed-poll-infra` and `hmcts/deed-poll-admin` pin, so the product's three
// pipelines move together. Raise all three at once.
const LIBRARY_VERSION = "2.4.4";
const PRODUCT = "deed-poll";
const COMPONENT = "web";

describe("Jenkinsfile_CNP", () => {
  it("should declare the pinned library and the product/component pair the chart directory is named for", () => {
    const jenkinsfile = read("Jenkinsfile_CNP");

    expect(jenkinsfile).toContain(`@Library("Infrastructure@${LIBRARY_VERSION}") _`);
    expect(jenkinsfile).toContain('def type = "nodejs"');
    expect(jenkinsfile).toContain(`def product = "${PRODUCT}"`);
    expect(jenkinsfile).toContain(`def component = "${COMPONENT}"`);
    expect(jenkinsfile).toContain("withPipeline(type, product, component)");
  });

  it("should name a product/component pair helmInstall can resolve a chart for", () => {
    // `Helm.HELM_RESOURCES_DIR` is the literal `charts`, and `helmInstall` requires
    // `charts/${product}-${component}/values.yaml` before it applies any template.
    expect(read(path.join("charts", `${PRODUCT}-${COMPONENT}`, "values.yaml"))).toContain("nodejs:");
  });

  it("should bootstrap the image repository before the shared library queries its tags", () => {
    // Infrastructure 2.4.4 calls `az acr repository show-tags` before the first image build. Its intended
    // catch does not recover when Azure reports that a new repository does not exist, so the first build
    // needs one harmless tag to get as far as the real container build.
    const jenkinsfile = read("Jenkinsfile_CNP");
    const checkoutCallback = jenkinsfile.split("afterSuccess('checkout')")[1]?.split("\n  }")[0] ?? "";

    expect(checkoutCallback).toContain("az acr repository show");
    expect(checkoutCallback).toContain("returnStatus: true");
    expect(checkoutCallback).toContain("az acr import");
    expect(checkoutCallback).toContain("--image deed-poll/web:bootstrap");
  });
});

describe("the image the pipeline builds", () => {
  it("should be the root Dockerfile, and should run yarn build", () => {
    // `az acr build … .` builds the root Dockerfile into one image. `YarnBuilder.build()` is `yarn lint`
    // and nothing else, so this is the only type-check in the pipeline.
    expect(read("Dockerfile")).toContain("RUN yarn build");
  });

  it("should install from the lockfile without rewriting it", () => {
    // Yarn 4 only infers `--immutable` from `CI`, which `az acr build` does not set. Without the flag a
    // lockfile that disagrees with the manifests is silently resolved and the shipped image can hold
    // versions nothing pins — and it fails nowhere, which is why it is asserted here.
    expect(read("Dockerfile")).toContain("RUN yarn install --immutable");
  });

  it("should keep every declared workspace's manifest in the build context", () => {
    // `--immutable` above resolves the whole workspace set. A workspace missing from the context drops its
    // lockfile entry, so the install fails with YN0028 — which is why `e2e-tests` is excluded by contents
    // rather than wholesale. Verified against a scratch install of this lockfile.
    const ignored = read(".dockerignore")
      .split("\n")
      .map((line) => line.trim());
    const workspaces = (JSON.parse(read("package.json")) as { workspaces: string[] }).workspaces;

    // Globs are expanded rather than skipped: `libs/*` is seven of the eight workspaces, so filtering out
    // every entry containing a `*` would leave this asserting about `e2e-tests` alone.
    for (const workspace of workspaces.flatMap(expandWorkspace)) {
      // Every ancestor, not just the directory itself — a `.dockerignore` line of `libs/` excludes
      // `libs/deed-poll-journey` without ever naming it, and that is the YN0028 failure this test exists
      // to catch: it surfaces only inside `az acr build`.
      for (const ancestor of ancestors(workspace)) {
        expect(ignored, `${ancestor}/ excludes the ${workspace} workspace, which breaks the immutable install`).not.toContain(`${ancestor}/`);
      }
      // A workspace may be excluded by contents, as `e2e-tests` is — but then its manifest has to be read
      // back in, or the lockfile entry still disappears.
      if (ignored.includes(`${workspace}/*`)) {
        expect(ignored, `${workspace} is excluded by contents, so its manifest has to be re-included`).toContain(`!${workspace}/package.json`);
      }
    }
  });

  it("should keep the chart and the config in the build context", () => {
    // `src/app.ts` reads `../charts/deed-poll-web/values.yaml` at runtime to resolve the secret aliases,
    // and `getPropertiesVolumeSecrets` returns an empty alias map rather than throwing when it cannot find
    // it. Excluding either directory would deploy an app whose secrets all arrive under the wrong names.
    const ignored = read(".dockerignore")
      .split("\n")
      .map((line) => line.trim().replace(/\/$/, ""));

    expect(ignored).not.toContain("charts");
    expect(ignored).not.toContain("config");
  });

  it("should flatten every statically copied asset into the path the compiled CSS asks for", () => {
    // vite-plugin-static-copy 4 appends the matched file's own source directory to `dest`, so a target
    // without a `rename` puts the GOV.UK webfonts at
    // `dist/assets/fonts/node_modules/govuk-frontend/dist/govuk/assets/fonts/…` while the compiled CSS
    // requests `/assets/fonts/bold-b542beb274-v2.woff2`. `configureAssets` only falls back to
    // `node_modules` while the vite middleware is mounted, so the fonts, the crest and the favicons all
    // 404 in the built image and nowhere else — `yarn dev` never copies at all.
    const targets = read("vite.build.ts").split("targets: [")[1]?.split("\n      ]")[0] ?? "";
    const perTarget = targets.split(/\bsrc:/).slice(1);

    expect(perTarget.length).toBeGreaterThan(0);
    for (const target of perTarget) {
      expect(target, "a static-copy target without a rename keeps its source directory in the output").toContain("rename:");
    }
  });

  it("should keep every workspace's dependencies, build output and tests out of the image", () => {
    // Docker matches `.dockerignore` patterns against the whole context-relative path, and `*` does not
    // cross `/`. So a bare `node_modules/` excludes the root one and leaves every `libs/*/node_modules`
    // in the context — and the runtime stage is `FROM base`, whose `COPY . .` is what puts the context in
    // the shipped image. Only `dist` and `libs` come from the build stage, so everything else in the
    // image is whatever this file let through.
    const ignored = read(".dockerignore")
      .split("\n")
      .map((line) => line.trim());

    for (const directory of ["node_modules", "dist", "build", "coverage", "test-results", "playwright-report", ".turbo"]) {
      expect(ignored, `${directory} must be excluded at the context root`).toContain(directory);
      expect(ignored, `${directory} must also be excluded inside workspaces`).toContain(`**/${directory}`);
    }

    for (const pattern of ["**/*.test.ts", "**/.env"]) {
      expect(ignored, `${pattern} must remain recursive`).toContain(pattern);
    }
  });
});

describe("the scripts the pipeline stages invoke", () => {
  // `runYarn` errors the stage on a non-zero exit, and yarn exits non-zero on a script it cannot find, so
  // none of these is optional once the pipeline runs.
  // `test:functional` is on the list for the same reason `test:a11y` is: `sectionDeployToAKS` runs it on
  // functional-test environments (AAT among them), so its absence fails a deploy that otherwise succeeded.
  it.each(["lint", "test", "test:coverage", "test:a11y", "test:smoke", "test:functional"])("should define %s", (script) => {
    expect(scripts()).toHaveProperty(script);
  });

  it("should produce the coverage report the Sonar stage reads", () => {
    // Vitest writes one report per workspace, so `--coverage` alone leaves no root `lcov.info` and Sonar
    // scores 0% on new code — the condition the quality gate fails on, and invisible until a real run.
    // `scripts/merge-lcov.mjs` is what closes the gap, so the two have to name the same file.
    const reportPaths = read("sonar-project.properties")
      .split("\n")
      .filter((line) => line.startsWith("sonar.javascript.lcov.reportPaths=") || line.startsWith("sonar.typescript.lcov.reportPaths="))
      .map((line) => line.split("=")[1]?.trim());

    expect(reportPaths).toEqual(["lcov.info", "lcov.info"]);
    expect(scripts()["test:coverage"]).toContain("node scripts/merge-lcov.mjs");
  });

  it("should run only the smoke-tagged subset after a deploy", () => {
    // The rest of the end-to-end suite drives the in-memory deed-poll-api mock on :3200, which no
    // deployed environment has — see docs/PIPELINES.md.
    expect(scripts()["test:smoke"]).toContain("test:smoke");
    expect(read(path.join("e2e-tests", "package.json"))).toContain("--grep @smoke");
  });

  it("should write the smoke report where the stage collects it from", () => {
    // `YarnBuilder.smokeTest()` does `junit testResults: 'smoke-output/**/*result.xml'` and
    // `archiveArtifacts artifacts: 'smoke-output/**'`, both relative to the repo root and both with
    // `allowEmpty…: true` — so a report written anywhere else is silently not collected, and the only check
    // a deployed environment gets reports to the console alone. The reporter must also not be gated on
    // `CI`, which a Jenkins agent does not set.
    const config = read(path.join("e2e-tests", "playwright.config.ts"));
    const reporter = config.split("reporter:")[1]?.split("\n")[0] ?? "";

    expect(reporter).toContain("../smoke-output/");
    expect(reporter).toMatch(/result\.xml/);
    expect(config).toContain("outputDir: '../smoke-output/");
  });
});

function read(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8");
}

// `libs/deed-poll-journey` -> ["libs", "libs/deed-poll-journey"]. Docker matches a pattern against the
// whole context-relative path, so excluding any ancestor excludes the workspace.
function ancestors(workspace: string): string[] {
  return workspace.split("/").map((_, index, parts) => parts.slice(0, index + 1).join("/"));
}

// Yarn only supports a trailing `*` in a workspace pattern, so resolving one is a directory listing of its
// parent rather than a glob match.
function expandWorkspace(pattern: string): string[] {
  if (!pattern.endsWith("/*")) return [pattern];

  const parent = pattern.slice(0, -2);

  return readdirSync(path.join(ROOT, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${parent}/${entry.name}`);
}

function scripts(): Record<string, string> {
  return (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
}
