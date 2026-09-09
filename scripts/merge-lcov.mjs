#!/usr/bin/env node
/**
 * Merge the application's and every library's `coverage/lcov.info` into one report at the repository root,
 * with source paths rewritten to be root-relative.
 *
 * `sonar-project.properties` points at a root `lcov.info`, and nothing produced one: `yarn test:coverage`
 * is `turbo test test:web -- --coverage`, which writes one report per workspace. Sonar therefore found no
 * report at all and scored 0% coverage on new code, which is the condition the CNP quality gate fails on —
 * a stage that fails on a real pipeline run rather than locally. See docs/PIPELINES.md.
 *
 * The rewrite is the whole reason this is not a plain `cat` of the per-package files. Vitest writes `SF:`
 * paths relative to the package it ran in (`SF:src/route-discovery.ts`), and Sonar resolves them from the
 * project root — so concatenating as-is would name files that do not exist, and every library's
 * `src/index.ts` would collide on one entry. Each record is prefixed with its package directory instead.
 * The root report is already root-relative (`SF:src/app.ts`) and so is copied through unprefixed.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// `libs/*` is the only workspace glob that produces coverage — `e2e-tests` is Playwright. The application
// itself is at the repository root after the flatten, so it is read separately and needs no prefix.
const WORKSPACE_DIRS = ["libs"];
const OUTPUT = path.join(ROOT, "lcov.info");

function main() {
  const reports = [{ packageDir: "", file: path.join(ROOT, "coverage", "lcov.info") }, ...WORKSPACE_DIRS.flatMap(findReports)].filter(({ file }) =>
    existsAndNotEmpty(file)
  );

  // Removed before anything else, because Jenkins reuses a workspace: a run that merges nothing would
  // otherwise leave the previous build's report in place, and Sonar would attribute the earlier commit's
  // coverage to this one and pass the gate on it. Reporting 0% is wrong and visible; reporting a stale
  // number is wrong and invisible.
  rmSync(OUTPUT, { force: true });

  if (reports.length === 0) {
    // Not a failure: `yarn test` without `--coverage` legitimately produces none, and exiting non-zero here
    // would fail the pipeline's test stage over a missing side effect rather than over a failing test.
    console.warn("merge-lcov: no coverage/lcov.info found at the root or under libs/ — nothing to merge.");
    return;
  }

  const merged = reports.map(({ packageDir, file }) => dropBuildOutputRecords(prefixSourcePaths(readFileSync(file, "utf8"), packageDir)));
  writeFileSync(OUTPUT, merged.join(""));
  console.log(`merge-lcov: wrote ${path.relative(ROOT, OUTPUT)} from ${reports.length} report(s).`);
}

function findReports(workspaceDir) {
  const parent = path.join(ROOT, workspaceDir);
  let entries;

  try {
    entries = readdirSync(parent, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ packageDir: `${workspaceDir}/${entry.name}`, file: path.join(parent, entry.name, "coverage", "lcov.info") }));
}

function existsAndNotEmpty(file) {
  try {
    return readFileSync(file, "utf8").trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Absolute `SF:` paths are left alone — Sonar resolves those itself, and rewriting them would be guesswork
 * about which prefix to strip. An empty `packageDir` means the record is already root-relative.
 */
function prefixSourcePaths(report, packageDir) {
  const prefixed =
    packageDir === "" ? report : report.replace(/^SF:(.+)$/gm, (line, sourcePath) => (path.isAbsolute(sourcePath) ? line : `SF:${packageDir}/${sourcePath}`));

  return prefixed.endsWith("\n") ? prefixed : `${prefixed}\n`;
}

/**
 * `sonar-project.properties` excludes every `dist` directory, so a record naming build output is not
 * analysed and its hits are discarded with an unresolved-path warning. The root suite produces them:
 * `vitest.config.ts`
 * deliberately carries no `vite-tsconfig-paths`, so `src/**` tests resolve `@hmcts/deed-poll-journey`
 * through the workspace symlink to `dist` and v8 attributes the coverage to the compiled file. Each
 * library's own report already covers the same code as `libs/<pkg>/src/**`, which Sonar does analyse, so
 * dropping these loses no coverage and keeps the merged report free of paths Sonar cannot resolve.
 */
function dropBuildOutputRecords(report) {
  return report
    .split(/(?<=^end_of_record$\n)/m)
    .filter((record) => !/^SF:.*\/dist\//m.test(record))
    .join("");
}

main();
