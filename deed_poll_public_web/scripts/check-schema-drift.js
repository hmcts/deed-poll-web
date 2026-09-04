#!/usr/bin/env node
/**
 * Fail if this app's schema COPY has drifted from power_app_nest's original.
 *
 * D1's interim mitigation. Under shared-database integration the two apps generate two Prisma
 * clients from two files, and nothing makes them agree. If the copy lags, this app writes against
 * columns that no longer mean what it thinks: a renamed column becomes a silently-null field, and
 * a dropped one becomes a 500 at submission — after the applicant has finished 15 pages. If the
 * copy LEADS (someone edited it here), `prisma generate` succeeds and the write fails at runtime
 * against a database that has no such column.
 *
 * Text comparison, not `prisma migrate diff`. The plan named migrate diff, but that answers a
 * different question — whether the OWNER's schema matches the database, which is power_app_nest's
 * business and needs a reachable database. The drift D1 is about is between two files, and
 * comparing them needs no database, so this gate runs in CI unconditionally. Checking the owner's
 * schema against the database belongs in power_app_nest, where the migrations live.
 *
 * The copy is the original with a banner prepended, so the banner is stripped before comparing:
 * requiring byte-identical files would mean deleting the warning that explains the rule.
 */
const fs = require('fs');
const path = require('path');

const HERE = path.resolve(__dirname, '..');
const COPY = path.join(HERE, 'prisma', 'schema.prisma');
const ORIGINAL = path.resolve(HERE, '..', 'power_app_nest', 'prisma', 'schema.prisma');

/** First line of the owner's file, used to find where the banner ends. */
const ANCHOR = '// DeedPoll — Prisma schema';

function fail(lines) {
  console.error('\n  ✗ SCHEMA DRIFT\n');
  for (const line of lines) console.error(`    ${line}`);
  console.error(
    [
      '',
      '  power_app_nest owns the schema (DECISIONS.md D1). To resolve:',
      '',
      '    1. make the change in power_app_nest/prisma/schema.prisma',
      '    2. migrate there:  cd power_app_nest && npm run prisma:migrate',
      '    3. copy the file here, keeping the banner at the top',
      '    4. cd deed_poll_public_web && npm run prisma:generate',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

for (const file of [COPY, ORIGINAL]) {
  if (!fs.existsSync(file)) {
    fail([`Cannot find ${file}.`, 'Both schemas must be present to compare them.']);
  }
}

const copyRaw = fs.readFileSync(COPY, 'utf8');
const original = fs.readFileSync(ORIGINAL, 'utf8');

// Strip the banner: everything before the owner's own first line.
const anchorAt = copyRaw.indexOf(ANCHOR);
if (anchorAt === -1) {
  fail([
    `The copy does not contain the expected first line of the original ("${ANCHOR}…").`,
    'Either the original was renamed or the copy was rewritten by hand.',
  ]);
}
const copy = copyRaw.slice(anchorAt);

if (copy === original) {
  console.log('  ✓ schema copy matches power_app_nest (no drift)');
  process.exit(0);
}

// Report WHICH lines differ. "The files differ" sends someone to diff by hand; naming the lines
// usually identifies the cause on sight.
const a = copy.split('\n');
const b = original.split('\n');
const differing = [];
for (let i = 0; i < Math.max(a.length, b.length) && differing.length < 10; i++) {
  if (a[i] !== b[i]) {
    differing.push(`line ${i + 1}:`);
    differing.push(`  copy     : ${a[i] === undefined ? '(absent)' : a[i]}`);
    differing.push(`  original : ${b[i] === undefined ? '(absent)' : b[i]}`);
  }
}

fail([
  'deed_poll_public_web/prisma/schema.prisma differs from',
  'power_app_nest/prisma/schema.prisma (banner excluded).',
  '',
  ...differing,
]);
