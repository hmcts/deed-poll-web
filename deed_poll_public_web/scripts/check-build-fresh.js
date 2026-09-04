#!/usr/bin/env node
/**
 * Fail if dist/ is older than src/.
 *
 * `nest build` runs with `deleteOutDir: true`, so building while the app still holds dist/ can
 * leave a STALE build being served — compiled code or templates silently lagging the sources.
 * This caused four separate false diagnoses across Phases 1 and 2: the conformance harness
 * reported routing, composition and validation failures that were really an old form-page.njk
 * or an un-recompiled page definition. Each cost real time to trace back to the build.
 *
 * Wired into `start:prod` so serving a stale build is impossible by accident, rather than a
 * rule someone has to remember.
 *
 * KNOWN LIMITATIONS — this is a convenience guard, not a correctness proof:
 *
 *  1. It compares mtimes, so an edit that PRESERVES mtime slips through (`utime`, and some
 *     restore or checkout operations). Verified in adversarial review of Phase 2. No ordinary
 *     edit does this, and content hashing is not worth the complexity for the accidental case
 *     this exists to prevent.
 *  2. It cannot see an ORPHANED PROCESS. If `pkill` fails to stop the old server, the new one
 *     dies with EADDRINUSE and the OLD build keeps serving — the same stale-build failure mode
 *     wearing a different hat, and one that produced a false test result during review. Confirm
 *     the port is actually free before starting, not just that the build is fresh.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

function newestMtime(dir) {
  if (!fs.existsSync(dir)) return null;
  let newest = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  };
  walk(dir);
  return newest;
}

const srcTime = newestMtime(path.join(root, 'src'));
const distTime = newestMtime(path.join(root, 'dist'));

if (distTime === null) {
  console.error('\n✗ dist/ does not exist. Run: npm run build\n');
  process.exit(1);
}
if (srcTime !== null && srcTime > distTime) {
  console.error(
    `\n✗ dist/ is ${Math.round((srcTime - distTime) / 1000)}s older than src/ — ` +
      'you would be serving a STALE build.\n  Run: npm run build\n',
  );
  process.exit(1);
}
