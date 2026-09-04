#!/usr/bin/env node
// report.js
// Runs the suites and renders the two-signal scorecard.
//
// The point of separating PARITY from IMPROVEMENTS is that averaging them hides the thing
// you most need to know: a build can reproduce the captured service perfectly (100% parity)
// while fixing none of its defects (0% improvements). Both numbers are shown, never merged.
//
//   node test/conformance/report.js
//   HARNESS_BASE_URL=http://localhost:3100 node test/conformance/report.js
//
// Exit code: non-zero if PARITY or INTEGRITY regress. IMPROVEMENTS starting red is
// expected and does NOT fail the run.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const BASE_URL = process.env.HARNESS_BASE_URL || 'http://localhost:3000';
const ROOT = path.join(__dirname, '..', '..');

const SUITES = [
  { key: 'spec', label: 'SPEC GUARD', dir: 'test/conformance/spec', gating: true },
  { key: 'parity', label: 'PARITY', dir: 'test/conformance/parity', gating: true },
  { key: 'integrity', label: 'INTEGRITY', dir: 'test/conformance/integrity', gating: true },
  {
    key: 'improvements',
    label: 'IMPROVEMENTS',
    dir: 'test/conformance/improvements',
    gating: false,
  },
];

/** Run one suite and parse the TAP-ish summary that node:test prints. */
function run(suite) {
  const files = fs
    .readdirSync(path.join(ROOT, suite.dir))
    .filter(f => f.endsWith('.test.js'))
    .map(f => path.join(suite.dir, f));

  const res = spawnSync(
    process.execPath,
    ['--test', '--test-force-exit', ...files],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, HARNESS_BASE_URL: BASE_URL } },
  );

  const out = `${res.stdout || ''}${res.stderr || ''}`;
  const num = re => {
    const m = out.match(re);
    return m ? Number(m[1]) : 0;
  };

  // node:test prints a ✖ line for each failing TEST *and* for each enclosing SUITE, plus
  // repeats them in a trailing "failing tests:" block. Keep only indented test lines and
  // de-duplicate, or the list double-counts and shows suite names as failures.
  const failures = [
    ...new Set(
      [...out.matchAll(/^ {2,}✖ (.+?) \(\d/gm)]
        .map(m => m[1])
        .filter(name => !name.startsWith('Improvements:') && !name.startsWith('Parity:')
          && !name.startsWith('Integrity:') && !name.startsWith('Spec guard')),
    ),
  ];
  const skips = [...out.matchAll(/^\s*﹣ (.+?) \(\d/gm)].map(m => m[1]);

  return {
    ...suite,
    total: num(/^ℹ tests (\d+)/m),
    pass: num(/^ℹ pass (\d+)/m),
    fail: num(/^ℹ fail (\d+)/m),
    skipped: num(/^ℹ skipped (\d+)/m),
    failures,
    skips,
    raw: out,
  };
}

function bar(pass, total) {
  if (total === 0) return '—';
  const pct = Math.round((pass / total) * 100);
  return `${String(pass).padStart(3)}/${String(total).padEnd(3)} ${String(pct).padStart(3)}%`;
}

async function main() {
  console.log('');
  console.log('═'.repeat(72));
  console.log(`CONFORMANCE — ${BASE_URL}`);
  console.log('═'.repeat(72));

  // Distinguish "target is down" from "target is failing". Without this the report shows
  // 0/138 parity for an absent server, which reads as a catastrophically broken build, and
  // exits 0 so CI would pass. Both are wrong and both are misleading.
  const { probe } = require('./client');
  const reachable = await probe(BASE_URL);
  if (!reachable.up) {
    console.log('');
    console.log(`  TARGET NOT RUNNING at ${BASE_URL}`);
    console.log(`  ${reachable.error}`);
    console.log('');
    console.log('  Nothing was measured. Start a target first:');
    console.log('    npm run fixtures                     # captures on :3100');
    console.log('    (cd deed_poll_public_web && npm run dev)   # new service on :4000');
    console.log('    npm run dev                          # Express prototype on :3000');
    console.log('');
    console.log('  The spec parsers can be checked with no server at all:');
    console.log('    npm run test:conformance:spec');
    console.log('');
    process.exit(2);
  }

  const results = SUITES.map(run);
  let gatingFailed = false;

  for (const r of results) {
    const measured = r.total - r.skipped;
    console.log('');
    console.log(`${r.label.padEnd(14)} ${bar(r.pass, measured)}${r.skipped ? `   (${r.skipped} not measurable)` : ''}`);

    if (r.fail > 0) {
      if (r.gating) gatingFailed = true;
      for (const f of r.failures.slice(0, 12)) console.log(`  ✗ ${f}`);
      if (r.failures.length > 12) {
        console.log(`  … and ${r.failures.length - 12} more`);
      }
    } else if (measured > 0) {
      console.log('  all measured checks pass');
    }
  }

  const improvements = results.find(r => r.key === 'improvements');
  const parity = results.find(r => r.key === 'parity');

  console.log('');
  console.log('─'.repeat(72));
  if (improvements && improvements.pass === 0 && improvements.total > 0) {
    console.log(
      'IMPROVEMENTS at 0 is the expected STARTING point, not a failure. It measures ' +
        'defects fixed\nand redesign criteria met — both begin unmet by definition.',
    );
  }
  if (parity && improvements && parity.fail === 0 && improvements.pass === 0) {
    console.log(
      '\nThis is the fixture-mode signature: the captured service reproduces itself ' +
        'perfectly\nand improves nothing. If a real build shows this, it is a faithful ' +
        'clone of the defects.',
    );
  }

  console.log('');
  console.log('NOT MEASURED (not captured, so not testable):');
  console.log('  · post-submission confirmation page — reference format, timescales');
  console.log('  · error-state copy for every field');
  console.log('  · save-for-later resume flow');
  console.log('  · server-side rejection of a disallowed upload MIME type');
  console.log('  · accessibility — run separately: npm run test:conformance:a11y');
  console.log('─'.repeat(72));

  const summary = {
    baseUrl: BASE_URL,
    suites: results.map(r => ({
      key: r.key,
      total: r.total,
      pass: r.pass,
      fail: r.fail,
      skipped: r.skipped,
      failures: r.failures,
    })),
  };
  const outFile = path.join(__dirname, 'last-run.json');
  fs.writeFileSync(outFile, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\nWritten: ${path.relative(ROOT, outFile)}`);
  console.log('(timestamp intentionally omitted so re-runs diff cleanly)\n');

  process.exit(gatingFailed ? 1 : 0);
}

if (require.main === module) {
  main().catch(err => {
    console.error(`\nHarness error: ${err.message}\n`);
    process.exit(3);
  });
}
