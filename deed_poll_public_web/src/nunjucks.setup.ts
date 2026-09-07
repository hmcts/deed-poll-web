import { NestExpressApplication } from '@nestjs/platform-express';
import * as nunjucks from 'nunjucks';
import { existsSync } from 'fs';
import { join } from 'path';

// Compiled, __dirname is <root>/dist/src, so the project root is two levels up.
// Under ts-jest the same file runs from <root>/src, one level up.
//
// Probe for nest-cli.json, which exists only at THIS project's root. Probing for
// package.json instead would match the parent prototype repo one level further up and
// silently resolve views to its directory — a trap already hit in power_app_nest, whose
// setup carries the same comment.
const PROJECT_ROOT =
  [join(__dirname, '..', '..'), join(__dirname, '..')].find((dir) =>
    existsSync(join(dir, 'nest-cli.json')),
  ) ?? join(__dirname, '..', '..');

/** Absolute path to govuk-frontend's dist/govuk directory. */
const GOVUK_DIR = join(
  PROJECT_ROOT,
  'node_modules',
  'govuk-frontend',
  'dist',
  'govuk',
);

/** Format an ISO date (or Date) as GOV.UK style "1 January 2026", else "". */
export function formatGovDate(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Mount the GOV.UK static assets.
 *
 * Kept SEPARATE from setupNunjucks() and mounted BEFORE session middleware on purpose.
 *
 * With session mounted first, every asset request created a session record: a request for
 * govuk-frontend.min.css returned a Set-Cookie, and express-session's default MemoryStore
 * has no reaper, so those records are never pruned. 5000 uncookied asset requests retained
 * ~138MB — an unauthenticated memory-exhaustion vector, found in adversarial review of
 * Phase 0. Serving assets before the session runs removes the amplification entirely.
 */
export function setupStaticAssets(app: NestExpressApplication): void {
  // Images and fonts under /assets, matching the captured service's asset paths.
  app.useStaticAssets(join(GOVUK_DIR, 'assets'), { prefix: '/assets' });
  // The compiled CSS/JS bundles sit at the root of GOVUK_DIR. index:false so the directory
  // itself is never listed.
  app.useStaticAssets(GOVUK_DIR, { index: false });
}

/**
 * Configure Nunjucks as the view engine, mirroring power_app_nest/src/nunjucks.setup.ts so the
 * two Nest apps resolve views identically: govuk-frontend on the search path, autoescape on,
 * watch off in production and under Jest.
 *
 * Static assets are NOT mounted here — see setupStaticAssets().
 */
export function setupNunjucks(app: NestExpressApplication): void {
  // Compiled views land in dist/views; the sources are the fallback.
  //
  // Under ts-jest ALWAYS use the sources. Preferring dist meant tests rendered whatever was
  // last built: an edit to a template appeared to do nothing, and a suite could pass or fail
  // on a stale copy. Cost an hour chasing a "template not iterating" bug that was really a
  // dist/views file from an earlier build. JEST_WORKER_ID is the same signal used for the
  // watch guard below.
  const underTest = process.env.JEST_WORKER_ID !== undefined;
  const compiledViews = join(PROJECT_ROOT, 'dist', 'views');
  const sourceViews = join(PROJECT_ROOT, 'src', 'views');
  const viewsDir =
    !underTest && existsSync(compiledViews) ? compiledViews : sourceViews;

  // Watch reloads templates in development. It must stay off under Jest: the chokidar
  // watcher keeps the event loop alive, so a test run hangs after the tests pass rather
  // than exiting.
  const watch =
    process.env.NODE_ENV !== 'production' &&
    process.env.JEST_WORKER_ID === undefined;

  const env = nunjucks.configure([viewsDir, GOVUK_DIR], {
    autoescape: true,
    express: app.getHttpAdapter().getInstance() as never,
    watch,
  });

  env.addFilter('govdate', formatGovDate);
  // File sizes in the units an applicant recognises, so "7MB" on the page and the size shown
  // against an uploaded file are directly comparable.
  env.addFilter('filesize', (bytes: number) => {
    if (!bytes || bytes < 1024) return `${bytes ?? 0} bytes`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  });

  app.setBaseViewsDir(viewsDir);
  app.setViewEngine('njk');

  // Static assets are NOT mounted here — see setupStaticAssets(), which must run before the
  // session middleware so asset requests never create session records.
}
